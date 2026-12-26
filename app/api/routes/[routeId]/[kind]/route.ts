import { getSql } from '@/lib/db.ts';
import { isCommute, screenQuota } from '@/lib/quota.ts';
import { fetchBusPositions, fetchRouteLine, fetchRouteStops, isSeoulRoute, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { fetchSeoulRouteArrivals, routeArrivalsUrl } from '@/lib/seoul.ts';
import { fetchTagoPositions, parseTagoPositions } from '@/lib/tago.ts';
import { fetchDjPositions } from '@/lib/daejeon.ts';
import { DJ_CITY, isDaejeonId } from '@/lib/region.ts';
import { fetchHedged } from '@/lib/http.ts';
import { memo } from '@/lib/memo.ts';
import { busCdn, busHeaders } from '@/lib/bus-cache.ts';
import { seoulRouteCopy } from '@/lib/bus-live.ts';

// stops/line barely change: one upstream call per route per day at the edge (stops come from bus_route_stops, no call at all).
// positions: Gyeonggi from TAGO (GBIS when it fails, at commute hours only: user, 2026-12-24), Seoul from getBusPosByRtid (the route-wide copy when it fails).
// Daejeon: positions from the city (TAGO when it fails), no seats, and the shape drawn stop to stop (it has no shape API).
// arrivals: every stop of a route in the Seoul list (Gyeonggi routes too), shared by screens and the alert Worker.
// seats: GBIS, for a Gyeonggi bus near my stop. Daily quotas per counter: lib/quota.ts LIMITS ('gbis_route' is shared with the
// Worker's 막차 lookups, which stop later).
// Caching (lib/bus-cache.ts): BUS_CDN off (test deploys) → this server's memory: arrivals 20 s, positions 10 s, seats 60 s.
// On (launch) → the CDN for the same times. Worst case either way: that time + the reader's poll.
const KINDS = ['stops', 'line', 'positions', 'arrivals', 'seats'] as const;
type Kind = (typeof KINDS)[number];
type Loaded = unknown | 'limited' | null; // 'limited' = today's quota refused, null = upstream failed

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

/** One kind for one route, straight from the APIs (and the Seoul route copy: the CDN's over HTTP when on, this server's when off). */
async function load(kind: Kind, routeId: string, origin: string, cdn: boolean): Promise<Loaded> {
  const key = process.env.DATA_GO_KR_SERVICE_KEY!, seoul = isSeoulRoute(routeId);
  let limited = false;
  const spend = async (api: string) => (await screenQuota.spend(api, 'screen')) || ((limited = true), false);
  const upstream = <T,>(api: string, f: () => Promise<T | null>) => async () => ((await spend(api)) ? f() : null);
  const seoulBuses = async (): Promise<BusPos[] | null> => {
    if (!cdn) {
      const c = await seoulRouteCopy(routeId);
      if (c === 'limited') limited = true;
      return c && c !== 'limited' ? c.buses : null;
    }
    const r = await fetchHedged(routeArrivalsUrl(origin, routeId), { hedgeMs: 2500 }).catch(() => null);
    return r?.ok ? ((await r.json()) as { buses: BusPos[] }).buses : null;
  };

  const tagoBuses = async (city: number): Promise<BusPos[] | null> => {
    const json = (await spend('tago_location')) ? await fetchTagoPositions(city, Number(routeId), key) : null;
    return json ? parseTagoPositions(json) : null;
  };
  if (isDaejeonId(routeId)) {
    if (kind === 'seats') return [];
    const stops = kind === 'arrivals' ? null : await dbStops(routeId);
    if (!stops || kind === 'stops') return stops;
    if (kind === 'line') return stops.flatMap(s => [s.x, s.y]);
    return (await upstream('dj_location', () => fetchDjPositions(routeId, stops, key))()) ?? (await tagoBuses(DJ_CITY)) ?? (limited ? 'limited' : null);
  }

  const get: Record<Kind, () => Promise<unknown>> = {
    stops: async () => (await dbStops(routeId)) ?? upstream(seoul ? 'seoul_route' : 'gbis_route', () => fetchRouteStops(routeId, key))(),
    line: upstream(seoul ? 'seoul_route' : 'gbis_route', () => fetchRouteLine(routeId, key)),
    arrivals: upstream('seoul_route_arrival', () => fetchSeoulRouteArrivals(routeId, key)),
    seats: async () => (seoul ? [] : upstream('gbis_location', () => fetchBusPositions(routeId, key))()),
    positions: async () => {
      // Seoul: getBusPosByRtid first (its own 10,000/day, GPS and crowding); the route-wide copy's positions stand in.
      if (seoul) return (await upstream('seoul_location', () => fetchBusPositions(routeId, key))()) ?? seoulBuses();
      const [row] = await getSql()`select city_code from bus_routes where route_id = ${routeId} and city_code is not null`;
      return (row && (await tagoBuses(row.city_code))) ?? (isCommute() ? upstream('gbis_location', () => fetchBusPositions(routeId, key))() : null);
    },
  };
  return (await get[kind]()) ?? (limited ? 'limited' : null);
}

const kept = (v: Loaded) => v != null && v !== 'limited';
// BUS_CDN off: per-instance memory (lib/bus-live.ts holds the Seoul route copy shared with the stop API).
const memoPositions = memo<string, Loaded>(10_000, id => load('positions', id, '', false), kept);
const memoSeats = memo<string, Loaded>(60_000, id => load('seats', id, '', false), kept);

export async function GET(req: Request, { params }: { params: Promise<{ routeId: string; kind: string }> }) {
  const { routeId, kind } = await params;
  if (!(KINDS as readonly string[]).includes(kind) || !/^\d{6,12}$/.test(routeId)) return Response.json({ error: 'bad request' }, { status: 400 });
  const k = kind as Kind, cdn = busCdn();
  const data = cdn || k === 'stops' || k === 'line' ? await load(k, routeId, new URL(req.url).origin, cdn)
    : k === 'arrivals' ? await seoulRouteCopy(routeId)
    : await (k === 'positions' ? memoPositions : memoSeats)(routeId);
  if (data === 'limited') {
    return Response.json({ error: 'quota', message: '오늘 위치 조회 한도를 다 썼어요. 알림은 계속 동작해요.' }, { status: 429, headers: busHeaders('quota', cdn) });
  }
  if (!data) return Response.json({ error: 'upstream', message: '버스 위치를 불러오지 못했어요.' }, { status: 502, headers: busHeaders('failed', cdn) });
  const body = k === 'arrivals' ? { at: Date.now(), ...(data as object) } : { at: Date.now(), data }; // arrivals: { at, data, buses }
  return Response.json(body, { headers: busHeaders(k, cdn) });
}
