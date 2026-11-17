import { screenQuota } from '@/lib/quota.ts';
import { fetchBusPositions, fetchRouteLine, fetchRouteStops, isSeoulRoute } from '@/lib/bus-position.ts';
import { fetchSeoulRouteArrivals } from '@/lib/seoul.ts';

// stops/line barely change: one upstream call per route per day at the edge. positions: shared by everyone watching the route.
// arrivals: every stop of a route in the Seoul list (Gyeonggi routes too), one upstream call per 20 s shared by screens and the
// alert Worker (approved 2026-11-17; worst case 20 s cache + the reader's poll).
// Daily quotas per counter: lib/quota.ts LIMITS ('gbis_route' is shared with the Worker's 막차 lookups, which stop later).
const DAY = 'public, max-age=3600, s-maxage=86400', LIVE = 'public, s-maxage=10, stale-while-revalidate=10';
const QUOTA = { 'Cache-Control': 'public, s-maxage=60' }, FAILED = { 'Cache-Control': 'public, s-maxage=10' };
const KINDS = {
  stops: { fetch: fetchRouteStops, cache: DAY, gg: 'gbis_route', seoul: 'seoul_route' },
  line: { fetch: fetchRouteLine, cache: DAY, gg: 'gbis_route', seoul: 'seoul_route' },
  positions: { fetch: fetchBusPositions, cache: LIVE, gg: 'gbis_location', seoul: 'seoul_location' },
  arrivals: { fetch: fetchSeoulRouteArrivals, cache: 'public, s-maxage=20', gg: 'seoul_route_arrival', seoul: 'seoul_route_arrival' },
} as const;

export async function GET(_req: Request, { params }: { params: Promise<{ routeId: string; kind: string }> }) {
  const { routeId, kind } = await params;
  const k = KINDS[kind as keyof typeof KINDS];
  if (!k || !/^\d{6,12}$/.test(routeId)) return Response.json({ error: 'bad request' }, { status: 400 });
  if (!(await screenQuota.spend(isSeoulRoute(routeId) ? k.seoul : k.gg, 'screen'))) {
    return Response.json({ error: 'quota', message: '오늘 위치 조회 한도를 다 썼어요. 알림은 계속 동작해요.' }, { status: 429, headers: QUOTA });
  }
  const data = await k.fetch(routeId, process.env.DATA_GO_KR_SERVICE_KEY!);
  if (!data) return Response.json({ error: 'upstream', message: '버스 위치를 불러오지 못했어요.' }, { status: 502, headers: FAILED });
  const body = 'buses' in data ? { at: Date.now(), ...data } : { at: Date.now(), data }; // arrivals: { at, data, buses }
  return Response.json(body, { headers: { 'Cache-Control': k.cache } });
}
