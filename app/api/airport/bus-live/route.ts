// Cached real-time Incheon Airport limousine bus position endpoint (20s server cache + CDN s-maxage=20).
// Even with thousands of travelers at the airport simultaneously, upstream ws.bus.go.kr usage stays < 5k/day (vs 100k/day quota).
import type { Arrival } from '@/lib/alert-logic.ts';
import { fetchBusPositions, fetchRouteStops, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { memo } from '@/lib/memo.ts';
import { screenQuota } from '@/lib/quota.ts';
import { fetchSeoulArrivals } from '@/lib/seoul.ts';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import {
  AIRPORT_BUS_META,
  buildOfflineBusLive,
  parseAirportBusRoute,
  summarizeAirportBusLive,
  type AirportBusRouteNo,
} from '@/lib/travel/airport-bus-live.ts';

const safeSpend = async (api: string): Promise<boolean> => {
  try {
    return await screenQuota.spend(api, 'screen');
  } catch {
    // Allow graceful operation if local dev DB is unreachable; cache still bounds traffic strictly to 1 call / 20s per route.
    return true;
  }
};

const routeStopsCache = memo<string, RouteStop[] | null>(
  24 * 3600_000,
  async routeId => {
    const key = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!key) return null;
    if (!(await safeSpend('seoul_route'))) return null;
    return fetchRouteStops(routeId, key);
  },
  v => Array.isArray(v) && v.length > 0,
);

const routePosCache = memo<string, BusPos[] | null>(
  20_000,
  async routeId => {
    const key = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!key) return null;
    if (!(await safeSpend('seoul_location'))) return null;
    return fetchBusPositions(routeId, key);
  },
  v => v !== null,
);

const stationArrCache = memo<string, Arrival[] | null>(
  20_000,
  async arsId => {
    const key = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!key) return null;
    if (!(await safeSpend('seoul_arrival'))) return null;
    return fetchSeoulArrivals(arsId, key, 2500);
  },
  v => v !== null,
);

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const routeNo: AirportBusRouteNo = parseAirportBusRoute(sp.get('route'));
  const terminal: TerminalId = sp.get('terminal')?.toUpperCase() === 'T1' ? 'T1' : 'T2';
  const liveEnabled = process.env.ICN_OPENAPI_LIVE === '1' && !!process.env.DATA_GO_KR_SERVICE_KEY;

  if (!liveEnabled) {
    return Response.json(buildOfflineBusLive(routeNo, terminal), {
      headers: { 'Cache-Control': 'public, max-age=15' },
    });
  }

  const meta = AIRPORT_BUS_META[routeNo];
  const arsId = terminal === 'T1' ? meta.t1ArsId : meta.t2ArsId;

  const [buses, stops, arrivals] = await Promise.all([
    routePosCache(meta.routeId),
    routeStopsCache(meta.routeId),
    terminal === 'T1' ? stationArrCache(arsId) : Promise.resolve<Arrival[] | null>(null),
  ]);

  if (buses === null) {
    return Response.json(buildOfflineBusLive(routeNo, terminal), {
      headers: { 'Cache-Control': 'public, max-age=10' },
    });
  }

  const summary = summarizeAirportBusLive({
    routeNo,
    terminal,
    buses,
    stops: stops ?? [],
    stationArrivals: arrivals ?? [],
  });

  return Response.json(summary, {
    headers: { 'Cache-Control': 'public, s-maxage=20, stale-while-revalidate=40' },
  });
}
