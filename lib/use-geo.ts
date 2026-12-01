'use client';
// Location for "내 주변": reads the permission without prompting; ask() prompts (call it from a tap).
import { useCallback, useEffect, useState } from 'react';
import { devPos, type LatLng } from './geo.ts';
import type { GeoState } from './nearby.ts';

const OPTS: PositionOptions = { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 };

export function useGeo(): { state: GeoState; pos: LatLng | null; ask: () => void } {
  const [state, setState] = useState<GeoState>('unknown');
  const [pos, setPos] = useState<LatLng | null>(null);

  const ask = useCallback(() => {
    const dev = devPos();
    if (dev) { setPos(dev); setState('granted'); return; }
    if (!navigator.geolocation) return setState('unsupported');
    navigator.geolocation.getCurrentPosition(
      p => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setState('granted'); },
      () => setState('denied'), // a timeout lands here too: the screens fall back to search
      OPTS,
    );
  }, []);

  useEffect(() => {
    const dev = devPos();
    if (dev) { setPos(dev); setState('granted'); return; }
    if (!navigator.geolocation) return setState('unsupported');
    let alive = true;
    // iPhone Safari may lack permissions.query: treat it as not asked yet (the screens show an allow button).
    const q = navigator.permissions?.query?.({ name: 'geolocation' as PermissionName });
    if (!q) return setState('prompt');
    q.then(p => {
      if (!alive) return;
      if (p.state === 'granted') ask(); else setState(p.state === 'denied' ? 'denied' : 'prompt');
    }, () => alive && setState('prompt'));
    return () => { alive = false; };
  }, [ask]);

  return { state, pos, ask };
}
