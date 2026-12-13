'use client';
import { startTransition, useEffect, useState } from 'react';
import { pollVisible } from './poll.ts';
import type { CityAnswer } from './city.ts';

const POLL_MS = 5 * 60_000; // Seoul refreshes every 5 min; the CDN shares each stop for 2 min

/** 서울 실시간 도시데이터 for a stop or station: `bus=seoul:<id>` or `subway=<name>` (+ `&route=&seq=` for 홈 "오는 길").
 *  null while loading, or for a stop with nothing (the screens then draw nothing). Spec 2026-11-25-seoul-citydata-design.md §4-3. */
export function useCity(query: string | null): CityAnswer | null {
  const [a, setA] = useState<CityAnswer | null>(null);
  useEffect(() => {
    setA(null);
    if (!query) return;
    let alive = true;
    const stop = pollVisible(async () => {
      const d = await fetch(`/api/city?${query}`).then(r => (r.ok ? r.json() : null), () => null);
      if (alive && d) startTransition(() => setA(d as CityAnswer));
      return POLL_MS;
    });
    return () => { alive = false; stop(); };
  }, [query]);
  return a;
}

/** The query for a bus stop or a subway station screen. */
export const cityQuery = (s: { region: string; id: string } | { name: string } | null | undefined) =>
  !s ? null : 'region' in s ? `bus=${s.region}:${s.id}` : `subway=${encodeURIComponent(s.name)}`;
