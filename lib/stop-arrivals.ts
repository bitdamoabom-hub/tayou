// A stop's arrivals for the screens: Gyeonggi from GBIS while the screens' share of its 10,000/day lasts, then TAGO (~500,000/day,
// one call per city whose routes stop here); Seoul from the stop's own call, its routes' shared route-wide copies standing in.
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
  gbis: () => Promise<Arrival[] | null>; // GBIS arrivals (seats, plates, direction), null = failed or out of quota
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

const GBIS_WAIT_MS = 400; // GBIS answered in 30–180 ms, TAGO in 40–5,300 ms (2026-12-22)
const wait = (ms: number) => new Promise<null>(r => setTimeout(r, ms, null));

/** GBIS rows as TAGO gives them, so a poll that falls back to TAGO keeps the same bus picked: only routes with a bus coming, at our
 *  stop order (GBIS counts a few routes differently; a route listed twice passes twice and keeps its own orders). */
function gbisRows(items: Arrival[], routes: RouteAt[]): Arrival[] {
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const once = (id: number) => items.filter(a => a.routeId === id).length === 1;
  return withDest(items.filter(hasInfo).map(a => ({ ...a, staOrder: (once(a.routeId) && seq.get(a.routeId)) || a.staOrder })), routes);
}

/** GBIS first: it is quicker than TAGO, about 70 s closer to the truth, and has the seats. Out of quota, failed or not back in 0.4 s:
 *  TAGO is asked too, and the first complete answer wins. */
export async function ggStop(stationId: number, deps: StopDeps): Promise<Arrival[] | null> {
  const gbis = deps.gbis();
  const routes = await deps.routesAt(stationId);
  if (!routes.length) { const g = await gbis; return g && gbisRows(g, routes); } // a stop the import doesn't know: only GBIS can tell
  // Seoul and Incheon routes into Gyeonggi have no TAGO city, and GBIS misses some: their route-wide copies cover them.
  const seoul = routes.filter(r => r.cityCode == null && r.inSeoul);
  const quick = await Promise.race([gbis, wait(GBIS_WAIT_MS)]);
  if (quick) {
    const rows = gbisRows(quick, routes);
    const missing = seoul.filter(r => !rows.some(a => a.routeId === r.routeId));
    const copies = missing.length ? await Promise.race([fromCopies(missing, stationId, deps), wait(GBIS_WAIT_MS)]) : null;
    return [...rows, ...withDest((copies ?? []).flatMap(c => c ?? []), routes)];
  }
  const tago = tagoStop(stationId, routes, seoul, deps);
  const orThrow = <T,>(v: T | null) => { if (v === null) throw new Error('no answer'); return v; };
  return Promise.any([gbis.then(g => gbisRows(orThrow(g), routes)), tago.then(t => orThrow(t.whole ? t.rows : null))])
    .catch(async () => (await tago).rows);
}

/** rows: null when no source answered; whole: every one did. */
async function tagoStop(stationId: number, routes: RouteAt[], seoul: RouteAt[], deps: StopDeps): Promise<{ rows: Arrival[] | null; whole: boolean }> {
  const cities = [...new Set(routes.map(r => r.cityCode).filter((c): c is number => c != null))];
  const [jsons, copies] = await Promise.all([Promise.all(cities.map(c => deps.tago(c))), fromCopies(seoul, stationId, deps)]);
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const parts = [...jsons.map(j => (j ? parseTagoArrivals(j, id => seq.get(id) ?? null) : null)), ...copies];
  return { rows: parts.every(p => !p) ? null : withDest(parts.flatMap(p => p ?? []), routes), whole: parts.length > 0 && parts.every(p => p) };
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
  if (own) return withDest(own.filter(hasInfo), routes);
  const seq = new Map(routes.map(r => [r.routeId, r.seq]));
  const json = await deps.tago(DJ_CITY);
  return json ? withDest(parseTagoArrivals(json, id => seq.get(id) ?? null), routes) : null;
}
