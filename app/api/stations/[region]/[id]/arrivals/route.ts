import { getSql } from '@/lib/db.ts';
import { screenQuota } from '@/lib/quota.ts';
import { isRegion } from '@/lib/arrivals.ts';
import { fetchArrivals } from '@/lib/gbis.ts';
import { fetchSeoulArrivals, routeArrivalsUrl } from '@/lib/seoul.ts';
import { fetchTagoArrivals, routesAt } from '@/lib/tago.ts';
import { ggStop, seoulStop, type RouteAt } from '@/lib/stop-arrivals.ts';
import { fetchHedged } from '@/lib/http.ts';
import type { Arrival } from '@/lib/alert-logic.ts';

// The CDN keeps each stop 20 s for everyone (approved 2026-11-17: same lag as the old per-instance 20 s cache, without one
// upstream call per Vercel instance). Worst case: 20 s cache + 30 s client poll (+ the route copy's 20 s for Seoul stops).
const FRESH = { 'Cache-Control': 'public, s-maxage=20' };
const QUOTA = { 'Cache-Control': 'public, s-maxage=60' };
const FAILED = { 'Cache-Control': 'public, s-maxage=10' };
const HEDGE_MS = 2500; // a second request when the first is slow (lib/http.ts)

/** Per-instance memo: the same key within ms shares one promise (failures are dropped so the next request retries). */
function memo<T>(ms: number, fn: (key: number) => Promise<T>) {
  const m = new Map<number, { at: number; p: Promise<T> }>();
  return (key: number) => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    if (m.size > 5000) m.clear(); // shortcut: crude bound on memory, fine for one instance's working set
    const p = fn(key);
    m.set(key, { at: Date.now(), p });
    p.then(v => { if (v == null) m.delete(key); }, () => m.delete(key));
    return p;
  };
}
const routesOf = memo<RouteAt[]>(3600_000, id => routesAt(getSql(), id)); // route stops change monthly at most
// GBIS (10,000/day, screens 3,000): one call per stop per minute per instance, and only when a seat route is near.
const gbisOf = memo<Arrival[] | null>(60_000, async id =>
  (await screenQuota.spend('gbis_arrival', 'screen')) ? fetchArrivals(id, process.env.DATA_GO_KR_SERVICE_KEY!, HEDGE_MS) : null);

async function routeCopy(origin: string, routeId: number): Promise<Arrival[] | null> {
  try {
    const r = await fetchHedged(routeArrivalsUrl(origin, String(routeId)), { hedgeMs: HEDGE_MS });
    return r.ok ? ((await r.json()) as { data: Arrival[] }).data : null;
  } catch { return null; }
}

export async function GET(req: Request, { params }: { params: Promise<{ region: string; id: string }> }) {
  const { region, id } = await params;
  if (!isRegion(region) || !/^\d{6,12}$/.test(id)) return Response.json({ error: 'id' }, { status: 400 });
  const [st] = await getSql()`select mobile_no from stations where region = ${region} and id = ${id}`;
  if (!st) return Response.json({ error: 'id' }, { status: 404 });
  const key = process.env.DATA_GO_KR_SERVICE_KEY!;
  let limited = false;
  const spend = async (api: string) => (await screenQuota.spend(api, 'screen')) || ((limited = true), false);
  const deps = {
    routesAt: routesOf,
    tago: async (city: number) => ((await spend('tago_arrival')) ? fetchTagoArrivals(city, Number(id), key) : null),
    gbis: () => gbisOf(Number(id)),
    route: (routeId: number) => routeCopy(new URL(req.url).origin, routeId),
    station: async () => (st.mobile_no && (await spend('seoul_arrival')) ? fetchSeoulArrivals(st.mobile_no.trim(), key, HEDGE_MS) : null),
  };
  const data = await (region === 'gg' ? ggStop : seoulStop)(Number(id), deps);
  if (!data && limited) {
    return Response.json({ error: 'quota', message: '오늘 조회 한도에 거의 다 왔어요. 알림은 계속 동작해요.' }, { status: 429, headers: QUOTA });
  }
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502, headers: FAILED });
  return Response.json({ arrivals: data }, { headers: FRESH });
}
