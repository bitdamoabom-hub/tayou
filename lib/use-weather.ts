'use client';
import { startTransition, useEffect, useState } from 'react';
import { toGrid, type Weather } from './weather.ts';

const FRESH_MS = 5 * 60_000; // same as the CDN
const memo = new Map<string, { at: number; w: Weather | null }>();

/** 기상청 초단기실황 for the grid cell around this place (a stop or station, not the user); null while loading or on failure. */
export function useWeather(place: { lat: number; lng: number } | null | undefined): Weather | null {
  const g = place && Number.isFinite(place.lat) && Number.isFinite(place.lng) ? toGrid(place.lat, place.lng) : null;
  const key = g ? `nx=${g.nx}&ny=${g.ny}` : null;
  const [w, setW] = useState<Weather | null>(() => (key ? memo.get(key)?.w ?? null : null));
  useEffect(() => {
    if (!key) return setW(null);
    const m = memo.get(key);
    if (m && Date.now() - m.at < FRESH_MS) return setW(m.w);
    let alive = true;
    fetch(`/api/weather?${key}`).then(r => r.json()).then(d => {
      memo.set(key, { at: Date.now(), w: d.weather ?? null });
      if (alive) startTransition(() => setW(d.weather ?? null));
    }, () => {});
    return () => { alive = false; };
  }, [key]);
  return w;
}
