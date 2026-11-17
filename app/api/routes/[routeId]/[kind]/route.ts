import { getSql } from '@/lib/db.ts';
import { screenQuota } from '@/lib/quota.ts';
import { fetchBusPositions, fetchRouteLine, fetchRouteStops, isSeoulRoute, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { fetchSeoulRouteArrivals, routeArrivalsUrl } from '@/lib/seoul.ts';
import { fetchTagoPositions, parseTagoPositions } from '@/lib/tago.ts';
import { fetchHedged } from '@/lib/http.ts';

// stops/line barely change: one upstream call per route per day at the edge (stops come from bus_route_stops, no call at all).
// positions: Gyeonggi from TAGO, Seoul from the route-wide copy below; today's 10,000/day APIs only when those fail.
// arrivals: every stop of a route in the Seoul list (Gyeonggi routes too), one upstream call per 20 s shared by screens and the
// alert Worker (approved 2026-11-17; worst case 20 s cache + the reader's poll). seats: GBIS, for a Gyeonggi bus near my stop.
// Daily quotas per counter: lib/quota.ts LIMITS ('gbis_route' is shared with the Worker's 막차 lookups, which stop later).
const DAY = 'public, max-age=3600, s-maxage=86400', LIVE = 'public, s-maxage=10, stale-while-revalidate=10';
const CACHE = { stops: DAY, line: DAY, positions: LIVE, arrivals: 'public, s-maxage=20', seats: 'public, s-maxage=60' };
const QUOTA = { 'Cache-Control': 'public, s-maxage=60' }, FAILED = { 'Cache-Control': 'public, s-maxage=10' };

/** Imported route stops with names and coordinates; null when the import lacks the route or one of its stops. */
async function dbStops(routeId: string): Promise<RouteStop[] | null> {
  const rows = await getSql()`
    select s.seq, s.station_id::text as id, st.name, st_x(st.geom::geometry) as x, st_y(st.geom::geometry) as y
    from bus_route_stops s
    left join lateral (select name, geom from stations where id = s.station_id limit 1) st on true
    where s.route_id = ${routeId} order by s.seq`;
  if (!rows.length || rows.some(r => r.name == null)) return null;
  return rows.map(r => ({ seq: Number(r.seq), id: r.id, name: r.name, x: Number(r.x), y: Number(r.y) }));
}

export async function GET(req: Request, { params }: { params: Promise<{ routeId: string; kind: string }> }) {
  const { routeId, kind } = await params;
  if (!(kind in CACHE) || !/^\d{6,12}$/.test(routeId)) return Response.json({ error: 'bad request' }, { status: 400 });
  const key = process.env.DATA_GO_KR_SERVICE_KEY!, seoul = isSeoulRoute(routeId);
  let limited = false;
  const spend = async (api: string) => (await screenQuota.spend(api, 'screen')) || ((limited = true), false);
  const upstream = <T,>(api: string, f: () => Promise<T | null>) => async () => ((await spend(api)) ? f() : null);

  const get: Record<keyof typeof CACHE, () => Promise<unknown>> = {
    stops: async () => (await dbStops(routeId)) ?? upstream(seoul ? 'seoul_route' : 'gbis_route', () => fetchRouteStops(routeId, key))(),
    line: upstream(seoul ? 'seoul_route' : 'gbis_route', () => fetchRouteLine(routeId, key)),
    arrivals: upstream('seoul_route_arrival', () => fetchSeoulRouteArrivals(routeId, key)),
    seats: async () => (seoul ? [] : upstream('gbis_location', () => fetchBusPositions(routeId, key))()),
    positions: async () => {
      let buses: BusPos[] | null = null;
      if (seoul) {
        const r = await fetchHedged(routeArrivalsUrl(new URL(req.url).origin, routeId), { hedgeMs: 2500 }).catch(() => null);
        buses = r?.ok ? ((await r.json()) as { buses: BusPos[] }).buses : null;
      } else {
        const [row] = await getSql()`select city_code from bus_routes where route_id = ${routeId} and city_code is not null`;
        const json = row && (await spend('tago_location')) ? await fetchTagoPositions(row.city_code, Number(routeId), key) : null;
        buses = json ? parseTagoPositions(json) : null;
      }
      return buses ?? upstream(seoul ? 'seoul_location' : 'gbis_location', () => fetchBusPositions(routeId, key))();
    },
  };
  const data = await get[kind as keyof typeof CACHE]();
  if (!data && limited) {
    return Response.json({ error: 'quota', message: '오늘 위치 조회 한도를 다 썼어요. 알림은 계속 동작해요.' }, { status: 429, headers: QUOTA });
  }
  if (!data) return Response.json({ error: 'upstream', message: '버스 위치를 불러오지 못했어요.' }, { status: 502, headers: FAILED });
  const body = kind === 'arrivals' ? { at: Date.now(), ...(data as object) } : { at: Date.now(), data }; // arrivals: { at, data, buses }
  return Response.json(body, { headers: { 'Cache-Control': CACHE[kind as keyof typeof CACHE] } });
}
