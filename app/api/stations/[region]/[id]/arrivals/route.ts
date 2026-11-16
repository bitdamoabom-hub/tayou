import { getSql, countCall, SCREEN_LIMIT } from '@/lib/db.ts';
import { fetchStationArrivals, isRegion, ARRIVAL_API } from '@/lib/arrivals.ts';
import type { Arrival } from '@/lib/alert-logic.ts';

// shortcut: per-instance memory cache; several Vercel instances may each call once per 20s. Fine at this scale.
const cache = new Map<string, { at: number; data: Arrival[] }>();
const TTL = 20_000;
// Vercel CDN keeps a good answer 20s too: everyone watching this stop shares one function run and one API call.
const CDN = { 'Cache-Control': 'public, s-maxage=20, stale-while-revalidate=10' };
const HEDGE_MS = 2500; // a second request when the first is slow (lib/http.ts)

export async function GET(_req: Request, { params }: { params: Promise<{ region: string; id: string }> }) {
  const { region, id } = await params;
  if (!isRegion(region) || !/^\d{6,12}$/.test(id)) return Response.json({ error: 'id' }, { status: 400 });
  const key = `${region}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return Response.json({ arrivals: hit.data }, { headers: CDN });
  const sql = getSql();
  const [st] = await sql`select mobile_no from stations where region = ${region} and id = ${id}`;
  if (!st) return Response.json({ error: 'id' }, { status: 404 });
  if ((await countCall(sql, ARRIVAL_API[region])) > SCREEN_LIMIT) {
    return Response.json({ error: 'quota', message: '오늘 조회 한도에 거의 다 왔어요. 알림은 계속 동작해요.' }, { status: 429 });
  }
  const data = await fetchStationArrivals(region, id, st.mobile_no, process.env.DATA_GO_KR_SERVICE_KEY!, HEDGE_MS);
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502 });
  cache.set(key, { at: Date.now(), data });
  return Response.json({ arrivals: data }, { headers: CDN });
}
