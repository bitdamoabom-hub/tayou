// A stop's arrivals for the screens: Gyeonggi from TAGO (~500,000/day, one call per city whose routes stop here), Seoul from
// the stop's own call, its routes' shared route-wide copies standing in. GBIS (10,000/day) only adds seats when a seat route is near.
// Daejeon from the city's own API, TAGO standing in.
// Fetchers are injected (app/api/stations/[region]/[id]/arrivals/route.ts wires them with the quota). Spec: 2026-11-17-bus-quota-design.md.
import type { Arrival } from './alert-logic.ts';
import { parseTagoArrivals, type routesAt } from './tago.ts';
import { atStation, routeItemsAt } from './seoul.ts';
import { DJ_CITY } from './region.ts';

export type RouteAt = Awaited<ReturnType<typeof routesAt>>[number];
export type StopDeps = {
  routesAt: (stationId: number) => Promise<RouteAt[]>;
  tago: (cityCode: number) => Promise<unknown>; // TAGO arrivals JSON for that city's routes, null = failed
  gbis: () => Promise<Arrival[] | null>; // GBIS arrivals (seats, plates, direction)
  route: (routeId: number) => Promise<Arrival[] | null>; // a route's arrivals at every stop (shared 20 s copy)
  station: () => Promise<Arrival[] | null>; // getStationByUid, the Seoul fallback
  fresh?: (routeId: number) => boolean; // that route's copy is already held here, so route() costs no call (BUS_CDN off only)
};

/** TAGO routetp of routes with seats (GBIS gives remaining seats only for these). */
export const SEAT_TP = new Set(['좌석버스', '직행좌석버스', '광역급행버스', '농어촌(좌석)버스']); // imported route_tp values, 2026-11-17
const NEAR = 3; // TAGO stops (runs about one stop behind GBIS): within this, fetch GBIS for the seat count

export function needsGbis(arr: Arrival[], routeTp: Map<number, string>): boolean {
  return arr.some(a => SEAT_TP.has(routeTp.get(a.routeId) ?? '') && a.locationNo1 != null && a.locationNo1 <= NEAR);
}

/** GBIS seats, plates, direction and turn point onto TAGO rows, when both see the first bus within a stop of each other. */
export function overlay(tago: Arrival[], gbis: Arrival[] | null): Arrival[] {
  return tago.map(t => {
    const g = gbis?.find(x => x.routeId === t.routeId);
    if (!g || t.locationNo1 == null || g.locationNo1 == null || Math.abs(t.locationNo1 - g.locationNo1) > 1) return t;
    return { ...t, remainSeatCnt1: g.remainSeatCnt1, plateNo1: g.plateNo1, remainSeatCnt2: g.remainSeatCnt2, plateNo2: g.plateNo2,
      routeDestName: g.routeDestName || t.routeDestName, turnSeq: g.turnSeq };
  });
}

const withDest = (arr: Arrival[], routes: RouteAt[]) =>
  arr.map(a => (a.routeDestName ? a : { ...a, routeDestName: routes.find(r => r.routeId === a.routeId)?.toward ?? '' }));

/** Each route's items at this stop from its shared route-wide copy (null = that copy failed). */
const fromCopies = (routes: RouteAt[], stationId: number, deps: StopDeps) => Promise.all(routes.map(async r => {
  const items = await deps.route(r.routeId);
  return items && routeItemsAt(items, String(stationId), r.seq);
}));

export async function ggStop(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
  const routes = await deps.routesAt(stationId);
  const cities = [...new Set(routes.map(r => r.cityCode).filter((c): c is number => c != null))];
  // Seoul and Incheon routes into Gyeonggi have no TAGO city: their route-wide copies cover them.
  const [jsons, copies] = await Promise.all([Promise.all(cities.map(c => deps.tago(c))), fromCopies(routes.filter(r => r.cityCode == null && r.inSeoul), stationId, deps)]);
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const got = withDest([...jsons.flatMap(j => (j ? parseTagoArrivals(j, id => seq.get(id) ?? null) : [])), ...copies.flatMap(p => p ?? [])], routes);
  // A stop the import doesn't know, or a source that didn't answer: GBIS has every route (partial rows if GBIS fails too).
  if (!routes.length || jsons.some(j => !j) || copies.some(p => !p)) {
    return (await deps.gbis()) ?? (jsons.some(j => j) || copies.some(p => p) ? got : null);
  }
  const tp = new Map(routes.map(r => [r.routeId, r.routeTp ?? '']));
  return needsGbis(got, tp) ? overlay(got, await deps.gbis()) : got;
}

/** Seoul: the stop's own call first (getStationByUid, every route in one call); when it fails or is out of quota, each route's
 *  shared route-wide copy (spec 2026-11-24-seoul-bus-api-split). Before that, free (spec 2026-11-25-seoul-bus-50k): every route
 *  here a Seoul route whose 20 s copy is already held, at most one missing — that copy costs the same one call as the stop's
 *  and fills the route's other stops too. A Gyeonggi route here has no copy: the stop's call. */
export async function seoulStop(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
  if (deps.fresh) {
    const routes = await deps.routesAt(stationId);
    if (routes.length && routes.every(r => r.inSeoul) && routes.filter(r => !deps.fresh!(r.routeId)).length <= 1) {
      const parts = await fromCopies(routes, stationId, deps);
      if (parts.every(p => p)) return withDest(parts.flatMap(p => p!), routes);
    }
  }
  const own = await deps.station();
  if (own) return atStation(own, stationId);
  const routes = (await deps.routesAt(stationId)).filter(r => r.inSeoul);
  const parts = await fromCopies(routes, stationId, deps);
  return parts.some(p => p) ? withDest(parts.flatMap(p => p ?? []), routes) : null;
}

/** Daejeon: the city's own call (TAGO missed a quarter of its buses, 2026-12-04); TAGO when it fails or rests. */
export async function djStop(stationId: number, deps: Pick<StopDeps, 'routesAt' | 'tago'> & { city: () => Promise<Arrival[] | null> }): Promise<Arrival[] | null> {
  const [routes, own] = await Promise.all([deps.routesAt(stationId), deps.city()]);
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  if (own) return withDest(own.map(a => ({ ...a, staOrder: seq.get(a.routeId) ?? 0 })), routes);
  const json = await deps.tago(DJ_CITY);
  return json ? withDest(parseTagoArrivals(json, id => seq.get(id) ?? null), routes) : null;
}
