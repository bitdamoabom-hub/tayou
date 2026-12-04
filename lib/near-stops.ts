// 외출 홈 "가까운 정류장" (docs/superpowers/specs/2026-12-04-outing-home-design.md): the stops within 400 m with every bus that stops
// there. Pure; /api/places/stops feeds it. Distances, order and sides are worked out on the phone: the API's near is snapped to ~100 m.
import { distM, type LatLng } from './geo.ts';
import type { Region } from './region.ts';
import { MIN_HUB_M, type Reach } from './directions.ts';

/** toward: the next stop's name; hubs: the subway stations its buses go to ("과천·사당·양재 쪽"). */
export type NearStop = LatLng & { id: string; name: string; region: Region; mobile_no: string | null; toward: string | null;
  routes: { id: string; no: string }[]; hubs: string[] };
/** d: metres from me; across: the same-name stop on my side is nearer (null = alone, or too close to tell). */
export type StopCard = NearStop & { d: number; across: boolean | null; fav: boolean };

const MAX_HUBS = 3, PAIR_M = 150;
const SIDE_MIN_M = 15; // a phone's position is no surer than this
type Named = LatLng & { id: string; name: string };
const facing = (a: Named, b: Named) => a.id !== b.id && a.name === b.name && distM(a, b) < PAIR_M;

/** Stop id → up to 3 stations most of its buses go to, soonest first. One the stop across the road reaches sooner is that stop's. */
export function stopHubs(me: LatLng, reach: Reach[]): Map<string, string[]> {
  const stops = new Map<string, { at: Named; hubs: Map<string, { routes: Set<string>; hops: number; lines: number }> }>();
  for (const r of reach) {
    if (distM(me, r.hubAt) < MIN_HUB_M) continue;
    const s = stops.get(r.stop.id) ?? stops.set(r.stop.id, { at: r.stop, hubs: new Map() }).get(r.stop.id)!;
    const h = s.hubs.get(r.hub) ?? s.hubs.set(r.hub, { routes: new Set(), hops: Infinity, lines: r.hubLines ?? 1 }).get(r.hub)!;
    h.routes.add(r.routeId);
    h.hops = Math.min(h.hops, r.hops);
  }
  const all = [...stops.values()];
  // Lines count up to 2: one bus to 서울역 (6 lines) must not name a stop eight buses leave for 사당.
  const score = (h: { routes: Set<string>; lines: number }) => h.routes.size * Math.min(h.lines, 2);
  return new Map(all.map(s => [s.at.id, [...s.hubs]
    .filter(([name, h]) => !all.some(o => facing(o.at, s.at) && (o.hubs.get(name)?.hops ?? Infinity) < h.hops))
    .sort((a, b) => score(b[1]) - score(a[1]) || a[1].hops - b[1].hops).slice(0, MAX_HUBS)
    .sort((a, b) => a[1].hops - b[1].hops).map(([name]) => name)]));
}

/** The stops with buses, favorites first, then nearest. favIds: stop ids only (one shared by 서울 and 경기 is the same stop). */
export function stopCards(me: LatLng, stops: NearStop[], favIds: Set<string>): StopCard[] {
  return stops.filter(s => s.routes.length).map(s => {
    const d = distM(me, s), gaps = stops.filter(o => facing(o, s)).map(o => d - distM(me, o));
    return { ...s, d, across: gaps.some(g => g >= SIDE_MIN_M) ? true : gaps.length && gaps.every(g => g <= -SIDE_MIN_M) ? false : null, fav: favIds.has(s.id) };
  }).sort((a, b) => Number(b.fav) - Number(a.fav) || a.d - b.d);
}
