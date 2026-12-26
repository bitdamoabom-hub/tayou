'use client';
// Location for "내 주변": reads the permission without prompting; ask() prompts (call it from a tap).
import { useCallback, useEffect, useRef, useState } from 'react';
import { devPos, distM, hasMoved, type LatLng } from './geo.ts';
import type { GeoState } from './nearby.ts';

const OPTS: PositionOptions = { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 };
const FOLLOW: PositionOptions = { enableHighAccuracy: true, maximumAge: 5000 };
const LIST_M = 50, LIST_MS = 20_000; // pos follows dot in steps this long, and on a bus or train no more often than this

let last: { pos: LatLng; at: number } | null = null; // this visit's last fix: coming back to a screen starts from it, not from a skeleton
const recent = () => (last && Date.now() - last.at < OPTS.maximumAge! ? last.pos : null);

/** follow: keep up as I move, while the screen is mounted. dot: where I am now; pos: the same in bigger steps, for what is loaded around me.
 *  Without it both stay at the one fix. */
export function useGeo(follow = false): { state: GeoState; pos: LatLng | null; dot: LatLng | null; ask: () => void } {
  const [state, setState] = useState<GeoState>(() => (recent() ? 'granted' : 'unknown'));
  const [pos, setPos] = useState<LatLng | null>(recent);
  const [dot, setDot] = useState<LatLng | null>(pos);
  const steppedAt = useRef(0); // the last step of pos; the first fix is none, so a better one right after it counts at once

  const ask = useCallback(() => {
    const dev = devPos();
    if (dev) { setPos(dev); setDot(dev); setState('granted'); return; }
    if (!navigator.geolocation) return setState('unsupported');
    navigator.geolocation.getCurrentPosition(
      p => {
        const q = { lat: p.coords.latitude, lng: p.coords.longitude };
        last = { pos: q, at: p.timestamp };
        setPos(o => (o?.lat === q.lat && o.lng === q.lng ? o : q)); // the same fix: nothing to load again
        setDot(q);
        setState('granted');
      },
      () => setState(s => (s === 'granted' ? s : 'denied')), // a timeout lands here too: the screens fall back to search, or keep the place they have
      OPTS,
    );
  }, []);

  useEffect(() => {
    const dev = devPos();
    if (dev) { setPos(dev); setDot(dev); setState('granted'); return; }
    if (!navigator.geolocation) return setState('unsupported');
    let alive = true;
    // iPhone Safari may lack permissions.query: treat it as not asked yet (the screens show an allow button).
    const q = navigator.permissions?.query?.({ name: 'geolocation' as PermissionName });
    if (!q) return last ? ask() : setState('prompt'); // last: allowed on this visit already, though Safari still answers 'prompt'
    q.then(p => {
      if (!alive) return;
      if (p.state === 'granted' || last) ask(); else setState(p.state === 'denied' ? 'denied' : 'prompt');
    }, () => alive && setState('prompt'));
    return () => { alive = false; };
  }, [ask]);

  useEffect(() => {
    if (!follow || state !== 'granted' || devPos()) return;
    const id = navigator.geolocation.watchPosition(p => {
      const q = { lat: p.coords.latitude, lng: p.coords.longitude };
      last = { pos: !last || hasMoved(last.pos, q, p.coords.accuracy) ? q : last.pos, at: p.timestamp };
      setDot(last.pos);
    }, () => {}, FOLLOW); // no signal for now: the last place stays
    return () => navigator.geolocation.clearWatch(id);
  }, [follow, state]);
  useEffect(() => {
    if (!follow || !dot || !pos || distM(pos, dot) < LIST_M) return;
    const id = setTimeout(() => { steppedAt.current = Date.now(); setPos(dot); }, Math.max(0, steppedAt.current + LIST_MS - Date.now())); // a big negative wait wraps round to days
    return () => clearTimeout(id);
  }, [follow, dot, pos]);

  return { state, pos, dot, ask };
}
