import { getSql, countCall } from '@/lib/db.ts';
import { fetchBusPositions, fetchRouteLine, fetchRouteStops, isSeoulRoute } from '@/lib/bus-position.ts';

// stops/line barely change: one upstream call per route per day at the edge. positions: shared by everyone watching the route.
// Daily quota per API (api_usage counter, stop at). 'gbis_route' is shared with the Worker's 막차 lookups (it stops at 980).
// Production accounts (10,000/day) except gbis_route. shortcut: gbis_route is still a dev account (1,000/day); raise it once that is approved.
const DAY = 'public, max-age=3600, s-maxage=86400', LIVE = 'public, s-maxage=10, stale-while-revalidate=10';
const KINDS = {
  stops: { fetch: fetchRouteStops, cache: DAY, gg: ['gbis_route', 900], seoul: ['seoul_route', 9500] },
  line: { fetch: fetchRouteLine, cache: DAY, gg: ['gbis_route', 900], seoul: ['seoul_route', 9500] },
  positions: { fetch: fetchBusPositions, cache: LIVE, gg: ['gbis_location', 9500], seoul: ['seoul_location', 9500] },
} as const;

export async function GET(_req: Request, { params }: { params: Promise<{ routeId: string; kind: string }> }) {
  const { routeId, kind } = await params;
  const k = KINDS[kind as keyof typeof KINDS];
  if (!k || !/^\d{6,12}$/.test(routeId)) return Response.json({ error: 'bad request' }, { status: 400 });
  const [api, limit] = isSeoulRoute(routeId) ? k.seoul : k.gg;
  if ((await countCall(getSql(), api)) > limit) {
    return Response.json({ error: 'quota', message: '오늘 위치 조회 한도를 다 썼어요. 알림은 계속 동작해요.' }, { status: 429 });
  }
  const data = await k.fetch(routeId, process.env.DATA_GO_KR_SERVICE_KEY!);
  if (!data) return Response.json({ error: 'upstream', message: '버스 위치를 불러오지 못했어요.' }, { status: 502 });
  return Response.json({ at: Date.now(), data }, { headers: { 'Cache-Control': k.cache } });
}
