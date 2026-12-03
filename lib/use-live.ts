'use client';
import { useEffect, useRef, useState } from 'react';
import { pollVisible } from './poll.ts';
import { KEEP_STALE_MS } from './stale.ts';

export const REFRESH_MS = 30_000;

/** Polls a JSON url while the page is visible; null url = nothing to show. undefined = loading, null = couldn't load (still trying). */
export function useLive<T>(url: string | null, pick: (d: any) => T | null, every: (d: any) => number = () => REFRESH_MS): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  const okAt = useRef(0);
  useEffect(() => {
    setV(undefined);
    if (!url) return;
    return pollVisible(async () => {
      const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (d) okAt.current = Date.now();
      setV(p => (d ? pick(d) : p != null && Date.now() - okAt.current < KEEP_STALE_MS ? p : null)); // a failed refresh keeps the last value a while
      return d ? every(d) : REFRESH_MS;
    });
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- pick is a pure mapper
  return v;
}
