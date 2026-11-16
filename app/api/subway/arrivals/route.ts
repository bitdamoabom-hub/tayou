import { getSql, countCall, SUBWAY_SCREEN_LIMIT } from '@/lib/db.ts';
import { fetchSubwayArrivals, mergeLines, type SubwayLine } from '@/lib/subway.ts';
import { API_NAME_SEP } from '@/lib/subway-stations.ts';

// shortcut: per-instance memory cache; several Vercel instances may each call once per 30s. Fine at this scale.
const cache = new Map<string, { at: number; data: SubwayLine[] }>();
const TTL = 30_000;
// Vercel CDN keeps a good answer 30s too: everyone watching this station shares one function run and one API call.
const CDN = { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=10' };

// GET /api/subway/arrivals?name=역삼 — one call per station per 30 s, no hedged second request (1,000 calls/day for now).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL) return Response.json({ lines: hit.data }, { headers: CDN });
  const sql = getSql();
  const [st] = await sql`select api_name, realtime from subway_stations where name = ${name}`;
  if (!st) return Response.json({ error: 'name' }, { status: 404 });
  if (!st.realtime) return Response.json({ lines: [], realtime: false }, { headers: CDN });
  const apiNames: string[] = st.api_name.split(API_NAME_SEP); // a few stations are split by line in the API (lib/subway-stations.ts)
  if ((await countCall(sql, 'seoul_subway_arrival', apiNames.length)) > SUBWAY_SCREEN_LIMIT) {
    return Response.json({ error: 'quota', message: '오늘 지하철 조회 한도에 다 왔어요.' }, { status: 429 });
  }
  const data = mergeLines(await Promise.all(apiNames.map(n => fetchSubwayArrivals(n, process.env.SEOUL_SUBWAY_ARRIVAL_KEY!))));
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502 });
  cache.set(name, { at: Date.now(), data });
  return Response.json({ lines: data }, { headers: CDN });
}
