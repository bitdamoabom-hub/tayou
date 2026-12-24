'use client';
// The picked bus on its line: the route's stops (once) and its buses' positions, every 30 s while visible (60 s while the bus is 5+ min
// away). Any failure (429 quota, 502) stops it: the road then goes by the arrival's own "N정거장 전".
import { useEffect, useRef, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import { approaching, findMySeq, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { follow, pace, type Track } from '@/lib/bus-sign.ts';
import { heroBus } from '@/lib/my-bus.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { getJson, once } from './BusView.tsx';

const MAX_STOPS = 15; // farther than this: no position polling (daily quota)

export function useBusLine(stationId: string | null, a: Arrival | null) {
  const base = a ? `/api/routes/${a.routeId}` : null;
  const [got, setGot] = useState<{ base: string | null; stops: RouteStop[] | null; buses: { at: number; data: BusPos[] } | null }>({ base: null, stops: null, buses: null });
  const near = !!a && a.locationNo1 !== null && a.locationNo1 <= MAX_STOPS;
  const pollMs = useRef(0);
  pollMs.current = a ? arrivalPollMs([a]) : 0;
  useEffect(() => {
    if (!base || !near) return;
    let alive = true;
    const put = (p: { stops: RouteStop[] } | { buses: { at: number; data: BusPos[] } | null }) => alive && setGot(g => ({ ...(g.base === base ? g : { base, stops: null, buses: null }), ...p }));
    once<RouteStop[]>(`${base}/stops`).then(stops => put({ stops }), () => {});
    const stop = pollVisible(async () => {
      try { const d = await getJson<BusPos[]>(`${base}/positions`); put({ buses: { at: Date.now(), data: d.data } }); return pollMs.current; }
      catch { put({ buses: null }); return null; }
    });
    return () => { alive = false; stop(); };
  }, [base, near]);

  const { stops, buses } = near && got.base === base ? got : { stops: null, buses: null };
  const mine = a && stationId && stops?.length ? findMySeq(stops, stationId, a.staOrder) : null;
  const perStop = pace(a?.predictTimeSec1 ?? null, a?.locationNo1 ?? null);
  const kept = useRef<{ key: string; at: number; tracks: Track[] }>({ key: '', at: 0, tracks: [] });
  const key = `${base}:${mine}`;
  if (buses && mine !== null && (kept.current.key !== key || kept.current.at !== buses.at)) {
    kept.current = { key, at: buses.at, tracks: follow(kept.current.key === key ? kept.current.tracks : [], buses.data, buses.at, perStop, mine) };
  }
  const coming = buses && mine !== null ? approaching(buses.data, mine) : [];
  const bus = a ? heroBus(coming, a.plateNo1, a.locationNo1) : null;
  return { stops, mine, perStop, bus, second: bus ? coming[coming.indexOf(bus) + 1] : undefined,
    tracks: buses && mine !== null ? kept.current.tracks : [], here: !!bus && bus.at && bus.left === 0 };
}
export type BusLine = ReturnType<typeof useBusLine>;
