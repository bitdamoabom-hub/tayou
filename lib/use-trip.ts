'use client';
// 길찾기 (2026-11-27, user): ways from my location to a place — straight (/api/route/direct) and with changes (/api/route/transfer),
// each boarding stop's live arrivals every 30 s while visible, ranked soonest there first (lib/trip-options.ts). Moved out of
// components/RoutePlanner.tsx (gone) for the 지도 tab's sheet, components/TripSheet.tsx.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNow } from './use-now.ts';
import { pollVisible } from './poll.ts';
import { dataTime, secLeft } from './eta.ts';
import { snapNear, type LatLng } from './geo.ts';
import { nextUrl } from './routine-transfer.ts';
import { optionSecs, type DirectOption } from './direct-route.ts';
import { rankOptions, tripPhase, tripPollUrls, worthRiding, type TripOption } from './trip-options.ts';
import type { Trip } from './transit-trips.ts';
import { useT } from './i18n/client.tsx';

type Live = Record<string, { data: Parameters<typeof optionSecs>[1]; at: number }>; // by arrivals URL
const POLL_MS = 30_000;
const ll = (p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

/** secsAt: a ride's live arrival seconds at its boarding stop (the cards' numbers), null = none yet. */
export type TripState = { state: 'idle' | 'finding' | 'done'; walk: number | null; err: string | null; options: TripOption[]; estimated: boolean;
  secsAt: (x: Pick<DirectOption, 'board' | 'routes'>) => number[] | null };

/** from is snapped to ~100 m inside (one CDN copy for the people around). focusKey narrows polling to the opened way.
 *  at ('HH:MM'): planned departure time — queries transfer routes for that KST minute and skips live arrival polling. */
export function useTrip(from: LatLng | null, to: LatLng | null, focusKey: string | null = null, at: string | null = null): TripState {
  const t = useT();
  const now = useNow(15_000);
  const [res, setRes] = useState<{ options: DirectOption[]; walk: number | null } | null>(null);
  const [found, setFound] = useState<Trip[]>([]);
  const [tripsDone, setTripsDone] = useState(false); // answered or failed
  const [err, setErr] = useState<string | null>(null);
  const [live, setLive] = useState<Live>({});
  const fromKey = from ? ll(snapNear(from)) : null, toKey = to ? ll(to) : null;

  // Straight and with changes side by side: one failing still shows the other. A newer destination aborts the older answers.
  useEffect(() => {
    setRes(null); setFound([]); setTripsDone(false); setErr(null); setLive({});
    if (!fromKey || !toKey) return;
    const c = new AbortController();
    const get = (path: string, extra = '') => fetch(`${path}?from=${fromKey}&to=${toKey}${extra}`, { signal: c.signal })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.message ?? t('err.routeFail')); return d; });
    get('/api/route/direct').then(d => setRes({ ...d, options: worthRiding(d.options, d.walk) }), (e: Error) => { if (!c.signal.aborted) { setRes({ options: [], walk: null }); setErr(e.message); } });
    get('/api/route/transfer', at ? `&at=${encodeURIComponent(at)}` : '').then(d => { setFound(d.trips ?? []); setTripsDone(true); }, () => { if (!c.signal.aborted) setTripsDone(true); });
    return () => c.abort();
  }, [fromKey, toKey, at, t]);

  const trips = useMemo(() => (res ? worthRiding(found, res.walk) : []), [res, found]); // the walk comes with the direct answer

  // Live arrivals: one request per boarding stop (cards and legs share them; narrowed to the opened way in Steps/Guide), every 30 s while visible.
  // Skipped when planning a future/custom departure time (`at`).
  const urls = useMemo(() => (at ? [] : tripPollUrls(res?.options ?? [], trips, focusKey)), [res, trips, focusKey, at]);
  const urlsKey = urls.join('\n');
  useEffect(() => {
    if (!urls.length) return;
    return pollVisible(async () => {
      const got = await Promise.all(urls.map(u => fetch(u).then(r => (r.ok ? r.json() : null), () => null)));
      const at = Date.now();
      const fresh = Object.fromEntries(urls.flatMap((u, i) => (got[i] ? [[u, { data: got[i], at: dataTime(at, got[i].age) }]] : [])));
      setLive(prev => (Object.keys(fresh).length ? { ...prev, ...fresh } : prev));
      return POLL_MS;
    });
  }, [urlsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- urlsKey names the exact URL list

  const secsAt = useCallback((x: Pick<DirectOption, 'board' | 'routes'>) => {
    // Bus seconds were true when fetched: count them down. Subway trains carry their own times (secondsLeft inside).
    const l = live[nextUrl('', x.board)];
    return l ? optionSecs(x, l.data, now).map(s => (x.board.kind === 'bus' ? secLeft(s, l.at, now) : s)) : null;
  }, [live, now]);
  const options = useMemo(() => rankOptions(res?.options ?? [], trips, secsAt), [res, trips, secsAt]);

  return { state: tripPhase(!!fromKey && !!toKey, res && (res.walk === null ? res.options : [res.walk, ...res.options]), tripsDone), walk: res?.walk ?? null, err, options, estimated: trips.length > 0, secsAt };
}
