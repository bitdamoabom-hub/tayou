'use client';
// Location for home routing & "내 주변": reads permission without prompting; ask() prompts (from a tap).
// Includes 2-stage GPS (high-accuracy -> Wi-Fi/network fallback), secure-context check, null-island guard,
// and in-flight request deduplication so screens never flicker or falsely report 'denied' on indoor/PC timeouts.
import { useCallback, useEffect, useState } from 'react';
import { classifyGeoError, devPos, isValidLatLng, type GeoError, type LatLng } from './geo.ts';
import type { GeoState } from './nearby.ts';

export type { GeoError };
export { classifyGeoError };

const HIGH_OPTS: PositionOptions = { enableHighAccuracy: true, timeout: 6000, maximumAge: 60_000 };
const LOW_OPTS: PositionOptions = { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 };
const MAX_ACCEPTABLE_ACC_M = 50_000;

type GeoFix = { pos: LatLng; accuracy: number | null; at: number };
type GeoUpdate = { fix: GeoFix | null; state?: GeoState; error: GeoError | null; loading: boolean };

let last: GeoFix | null = null;
let lastError: GeoError | null = null;
let inFlight: Promise<GeoResult> | null = null;
const listeners = new Set<(u: GeoUpdate) => void>();

export type GeoResult =
  | { ok: true; pos: LatLng; accuracy: number | null }
  | { ok: false; state: GeoState; error: GeoError };

const recent = () => (last && Date.now() - last.at < LOW_OPTS.maximumAge! ? last : null);

function emit(u: GeoUpdate): void {
  listeners.forEach(fn => fn(u));
}

/** Share a freshly obtained GPS fix (e.g. from Onboarding or geolocation) with every active useGeo() subscriber. */
export function publishGeoFix(pos: LatLng, accuracy: number | null, at = Date.now()): void {
  if (!isValidLatLng(pos)) return;
  const acc = accuracy != null && Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null;
  // Don't clobber a recent high-accuracy fix with a wildly inaccurate (>50km) coarse IP bounce.
  const prev = recent();
  if (prev && prev.accuracy !== null && acc !== null && acc > MAX_ACCEPTABLE_ACC_M && prev.accuracy < acc) return;
  last = { pos, accuracy: acc, at };
  lastError = null;
  emit({ fix: last, state: 'granted', error: null, loading: false });
}

function getPosOnce(opts: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, opts);
  });
}

/** Resilient single-flight geolocation lookup (high-accuracy -> network fallback on timeout/unavailable). */
export function requestCurrentPosition(): Promise<GeoResult> {
  const dev = devPos();
  if (dev) {
    publishGeoFix(dev, 15);
    return Promise.resolve({ ok: true, pos: dev, accuracy: 15 });
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    lastError = 'insecure';
    emit({ fix: last, state: 'unsupported', error: 'insecure', loading: false });
    return Promise.resolve({ ok: false, state: 'unsupported', error: 'insecure' });
  }
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    lastError = 'unsupported';
    emit({ fix: last, state: 'unsupported', error: 'unsupported', loading: false });
    return Promise.resolve({ ok: false, state: 'unsupported', error: 'unsupported' });
  }
  if (inFlight) return inFlight;

  emit({ fix: last, error: null, loading: true });

  inFlight = (async (): Promise<GeoResult> => {
    try {
      let p: GeolocationPosition;
      try {
        p = await getPosOnce(HIGH_OPTS);
      } catch (e) {
        const code = (e as GeolocationPositionError | null)?.code;
        // Permission denied: never retry; report immediately.
        if (code === 1) throw e;
        // Indoor / PC Wi-Fi fallback: retry once with enableHighAccuracy: false.
        p = await getPosOnce(LOW_OPTS);
      }
      const q: LatLng = { lat: p.coords.latitude, lng: p.coords.longitude };
      if (!isValidLatLng(q)) {
        lastError = 'unavailable';
        emit({ fix: last, state: last ? 'granted' : 'prompt', error: 'unavailable', loading: false });
        return { ok: false, state: last ? 'granted' : 'prompt', error: 'unavailable' };
      }
      const acc = Number.isFinite(p.coords.accuracy) && p.coords.accuracy >= 0 ? Math.round(p.coords.accuracy) : null;
      publishGeoFix(q, acc, p.timestamp || Date.now());
      return { ok: true, pos: q, accuracy: acc };
    } catch (e) {
      const code = (e as GeolocationPositionError | null)?.code;
      const secure = typeof window === 'undefined' ? true : window.isSecureContext;
      const classified = classifyGeoError(code, secure);
      lastError = classified.error;
      // Preserve an existing good fix on transient timeout/unavailable, only flip to denied on explicit denial.
      const nextState: GeoState = classified.state === 'denied' || !last ? classified.state : 'granted';
      emit({ fix: classified.state === 'denied' ? null : last, state: nextState, error: classified.error, loading: false });
      return { ok: false, state: nextState, error: classified.error };
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

export function useGeo(): {
  state: GeoState;
  pos: LatLng | null;
  accuracy: number | null;
  error: GeoError | null;
  loading: boolean;
  ask: () => void;
} {
  const [state, setState] = useState<GeoState>(() => (recent() ? 'granted' : 'unknown'));
  const [pos, setPos] = useState<LatLng | null>(() => recent()?.pos ?? null);
  const [accuracy, setAccuracy] = useState<number | null>(() => recent()?.accuracy ?? null);
  const [error, setError] = useState<GeoError | null>(() => lastError);
  const [loading, setLoading] = useState<boolean>(() => !!inFlight);

  useEffect(() => {
    const onUpdate = (u: GeoUpdate) => {
      setLoading(u.loading);
      setError(u.error);
      if (u.state) setState(u.state);
      if (u.fix) {
        setPos(o => (o?.lat === u.fix!.pos.lat && o.lng === u.fix!.pos.lng ? o : u.fix!.pos));
        setAccuracy(u.fix.accuracy);
      } else if (u.state === 'denied') {
        setPos(null);
        setAccuracy(null);
      }
    };
    listeners.add(onUpdate);
    return () => { listeners.delete(onUpdate); };
  }, []);

  const ask = useCallback(() => {
    void requestCurrentPosition();
  }, []);

  useEffect(() => {
    const dev = devPos();
    if (dev) { publishGeoFix(dev, 15); return; }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setState('unsupported');
      setError('insecure');
      return;
    }
    if (!navigator.geolocation) {
      setState('unsupported');
      setError('unsupported');
      return;
    }
    let alive = true;
    let status: PermissionStatus | null = null;
    const onChange = () => {
      if (!alive || !status) return;
      if (status.state === 'granted') {
        void requestCurrentPosition();
      } else if (status.state === 'denied') {
        setState('denied');
        setError('denied');
      } else {
        setState('prompt');
      }
    };
    // iPhone Safari may lack permissions.query: treat it as prompt (the screens show an allow button).
    const q = navigator.permissions?.query?.({ name: 'geolocation' as PermissionName });
    if (!q) {
      setState('prompt');
      return;
    }
    q.then(p => {
      if (!alive) return;
      status = p;
      onChange();
      p.addEventListener?.('change', onChange);
    }, () => {
      if (alive) setState('prompt');
    });
    return () => {
      alive = false;
      status?.removeEventListener?.('change', onChange);
    };
  }, []);

  return { state, pos, accuracy, error, loading, ask };
}
