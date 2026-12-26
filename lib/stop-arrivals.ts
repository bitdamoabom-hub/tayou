// A stop's arrivals for the screens: Gyeonggi from TAGO (~500,000/day, one call per city whose routes stop here), GBIS
// (10,000/day) adding seats and, at commute hours, asked first; Seoul from the stop's own call, its routes' shared route-wide copies standing in.
// Daejeon from the city's own API, TAGO standing in.
// Fetchers are injected (app/api/stations/[region]/[id]/arrivals/route.ts wires them with the quota). Spec: 2026-11-17-bus-quota-design.md.
import type { Arrival } from './alert-logic.ts';
import { parseTagoArrivals, type routesAt } from './tago.ts';
import { atStation, routeItemsAt } from './seoul.ts';
import { hasInfo } from './my-bus.ts';
import { DJ_CITY } from './region.ts';

export type RouteAt = Awaited<ReturnType<typeof routesAt>>[number];
export type StopDeps = {
  routesAt: (stationId: number) => Promise<RouteAt[]>;
  tago: (cityCode: number) => Promise<unknown>; // TAGO arrivals JSON for that city's routes, null = failed
  gbis: (anyHour?: boolean) => Promise<Arrival[] | null>; // GBIS arrivals; null = failed, out of quota or (unless anyHour) not commute hours
  seats: () => Promise<Arrival[] | null>; // GBIS arrivals up to a minute old, only for seats and plates; null = failed or out of quota
  route: (routeId: number) => Promise<Arrival[] | null>; // a route's arrivals at every stop (shared 20 s copy)
  station: () => Promise<Arrival[] | null>; // getStationByUid, the Seoul fallback
  fresh?: (routeId: number) => boolean; // that route's copy is already held here, so route() costs no call (BUS_CDN off only)
};

const withDest = (arr: Arrival[], routes: RouteAt[]) => arr.map(a => {
  const r = a.routeDestName ? undefined : routes.find(r => r.routeId === a.routeId);
  return r ? { ...a, routeDestName: Math.abs(a.staOrder - r.last) < Math.abs(a.staOrder - r.seq) ? r.back : r.toward } : a; // its last pass here: on the way back
});

/** Each route's items at this stop from its shared route-wide copy (null = that copy failed). */
const fromCopies = (routes: RouteAt[], stationId: number, deps: StopDeps) => Promise.all(routes.map(async r => {
  const items = await deps.route(r.routeId);
  return items && routeItemsAt(items, stationId);
}));

const GBIS_WAIT_MS = 400; // GBIS answered in 30–180 ms (2026-12-22): slower, and TAGO is asked too; slow extras (seats, route copies) are left out
const wait = (ms: number) => new Promise<null>(r => setTimeout(r, ms, null));

/** GBIS rows as TAGO gives them, so a poll that falls back to GBIS keeps the same bus picked: only routes with a bus coming, at our
 *  stop order (GBIS counts a few routes differently; a route listed twice passes twice and keeps its own orders). */
function gbisRows(items: Arrival[], routes: RouteAt[]): Arrival[] {
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const once = (id: number) => items.filter(a => a.routeId === id).length === 1;
  return withDest(items.filter(hasInfo).map(a => ({ ...a, staOrder: (once(a.routeId) && seq.get(a.routeId)) || a.staOrder })), routes);
}

/** TAGO routetp of routes with seats (GBIS gives remaining seats only for these). */
const SEAT_TP = new Set(['좌석버스', '직행좌석버스', '광역급행버스', '농어촌(좌석)버스']); // imported route_tp values, 2026-11-17

/** Whether a route with seats has a bus coming: only then is GBIS worth a call for them. */
const seatBusComing = (rows: Arrival[], routes: RouteAt[]) => {
  const seated = new Set(routes.filter(r => SEAT_TP.has(r.routeTp ?? '')).map(r => r.routeId));
  return rows.some(a => seated.has(a.routeId) && a.locationNo1 != null);
};

/** GBIS seats onto another source's rows, when both see the first bus within a stop of each other: TAGO's (with the plates of the buses they
 *  belong to), or Seoul's, which keep their own plates and count one stop less than GBIS to the same bus (119 of 126, 2026-12-26). */
function withSeats(rows: Arrival[], gbis: Arrival[] | null, seoul = false): Arrival[] {
  return rows.map(t => {
    const g = gbis?.find(x => x.routeId === t.routeId);
    if (!g || t.locationNo1 == null || g.locationNo1 == null || Math.abs(t.locationNo1 + (seoul ? 1 : 0) - g.locationNo1) > 1) return t;
    return { ...t, remainSeatCnt1: g.remainSeatCnt1, remainSeatCnt2: g.remainSeatCnt2, ...(!seoul && { plateNo1: g.plateNo1, plateNo2: g.plateNo2 }) };
  });
}

/** At commute hours, when the times matter most, GBIS first (user, 2026-12-26): it has every route, in 0.1 s against TAGO's 2–5 s. Slow: TAGO too, and the
 *  first whole answer wins. Any other hour, or its share spent: TAGO however slow, a city that didn't answer leaves its routes out; null = nothing to
 *  show because a source failed. GBIS then adds the seats, when a seat bus is coming, and the rows of a route that passes here twice: TAGO doesn't say
 *  which way a bus goes, so an alert set on its one row could watch the wrong one (1 stop in 19, 2026-12-25). */
export async function ggStop(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
  const first = deps.gbis(); // null at once outside commute hours
  const routes = await deps.routesAt(stationId);
  // Seoul and Incheon routes into Gyeonggi have no TAGO city, and GBIS misses some: their route-wide copies cover them.
  const seoul = routes.filter(r => r.cityCode == null && r.inSeoul);
  const fromGbis = async (g: Arrival[]) => {
    const rows = gbisRows(g, routes), missing = seoul.filter(r => !rows.some(a => a.routeId === r.routeId));
    const copies = missing.length ? await Promise.race([fromCopies(missing, stationId, deps), wait(GBIS_WAIT_MS)]) : null;
    return [...rows, ...withDest((copies ?? []).flatMap(c => c ?? []), routes)];
  };
  const quick = await Promise.race([first, wait(GBIS_WAIT_MS)]);
  if (quick) return fromGbis(quick);
  const cities = [...new Set(routes.map(r => r.cityCode).filter((c): c is number => c != null))];
  const answers = Promise.all([Promise.all(cities.map(c => deps.tago(c))), fromCopies(seoul, stationId, deps)]);
  const slow = await Promise.race([first, answers.then(([jsons]) => (jsons.length && jsons.every(j => j) ? null : first))]);
  if (slow) return fromGbis(slow);
  const [jsons, copies] = await answers;
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const parts = [...jsons.map(j => (j ? parseTagoArrivals(j, id => seq.get(id) ?? null) : null)), ...copies];
  const rows = withDest(parts.flatMap(p => p ?? []), routes);
  if (!parts.length || (!rows.length && parts.some(p => !p))) return null;
  const twice = new Set(routes.filter(r => r.cityCode != null && r.last !== r.seq).map(r => r.routeId));
  let late: Promise<null> | undefined;
  const inTime = <T,>(p: Promise<T>) => Promise.race([p, (late ??= wait(GBIS_WAIT_MS))]); // one wait for both extras
  const both = rows.some(a => twice.has(a.routeId)) ? await inTime(deps.gbis(true)) : null;
  const rest = both ? rows.filter(a => !twice.has(a.routeId)) : rows, own = both ? gbisRows(both, routes).filter(a => twice.has(a.routeId)) : [];
  if (!seatBusComing(rest, routes)) return [...rest, ...own];
  return [...withSeats(rest, await inTime(deps.seats())), ...own];
}

/** Seoul: its rows, and the seats of the Gyeonggi buses that stop here from GBIS (it knows Seoul's stops by the same id; Seoul's API has no
 *  seats). Slow, out of quota or not the same bus: no seats. */
export async function seoulStop(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
  const rows = await seoulRows(stationId, deps);
  if (!rows?.length || !seatBusComing(rows, await deps.routesAt(stationId).catch(() => []))) return rows;
  return withSeats(rows, await Promise.race([deps.seats(), wait(GBIS_WAIT_MS)]), true);
}

/** Seoul: the stop's own call first (getStationByUid, every route in one call); when it fails or is out of quota, each route's
 *  shared route-wide copy (spec 2026-11-24-seoul-bus-api-split). Before that, free (spec 2026-11-25-seoul-bus-50k): every route
 *  here a Seoul route whose 20 s copy is already held, at most one missing — that copy costs the same one call as the stop's
 *  and fills the route's other stops too. A Gyeonggi route here has no copy: the stop's call. */
async function seoulRows(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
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
  if (own) return withDest(own.filter(hasInfo), routes);
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const json = await deps.tago(DJ_CITY);
  return json ? withDest(parseTagoArrivals(json, id => seq.get(id) ?? null), routes) : null;
}
