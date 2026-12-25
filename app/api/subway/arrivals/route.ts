import { getSql, countCall, SUBWAY_SCREEN_LIMIT, TAGO_SUBWAY_TT_LIMIT } from '@/lib/db.ts';
import { ttLinesAt } from '@/lib/subway-tago.ts';
import { fetchSubwayArrivals, mergeLines, GONE_MS, type SubwayLine } from '@/lib/subway.ts';
import { API_NAME_SEP } from '@/lib/subway-stations.ts';
import { dropPassingExpress } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import { withSchedule } from '@/lib/subway-eta.ts';
import { g, times, trainsOf } from '@/lib/subway-line-source.ts';
import { stationIds } from '@/lib/subway-graph.ts';
import type { LiveTrain } from '@/lib/subway-live.ts';
import { keepAll } from '@/lib/subway-ride.ts';
import expressServices from '@/lib/subway-express-services.json';

const POS_WAIT_MS = 1_000;

// shortcut: per-instance memory cache; several Vercel instances may each call once per 10s. Fine at this scale.
const cache = new Map<string, { at: number; data: SubwayLine[] }>();
const TTL = 10_000; // the screen asks every 15 s
// shortcut: trains seen leaving, per instance; another instance may still show one as 도착 for a poll. Move to the DB if that shows.
const gone = new Map<string, number>();
// shortcut: each train's first stamp (keepAll), per instance; the first look on a new one counts from the newest stamp (신분당선 can say 1~4 min late then).
const steps = new Map<string, LiveTrain>();

// GET /api/subway/arrivals?name=역삼 — one call per station per 10 s, no hedged second request. Lines without real-time arrivals
// (인천1·2 …) come from their timetable, after the real-time ones.
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL) return Response.json({ lines: hit.data });
  const sql = getSql();
  const [st] = await sql`select api_name, realtime, lines from subway_stations where name = ${name}`;
  if (!st) return Response.json({ error: 'name' }, { status: 404 });
  const tt = await ttLinesAt(sql, process.env.DATA_GO_KR_SERVICE_KEY!, name, st.lines, new Date(),
    async () => (await countCall(sql, 'tago_subway_tt', 2)) <= TAGO_SUBWAY_TT_LIMIT).catch(() => []);
  if (!st.realtime) {
    if (!tt.length) return Response.json({ lines: [], realtime: false });
    cache.set(name, { at: Date.now(), data: tt });
    return Response.json({ lines: tt });
  }
  const apiNames: string[] = st.api_name.split(API_NAME_SEP); // a few stations are split by line in the API (lib/subway-stations.ts)
  if ((await countCall(sql, 'seoul_subway_arrival', apiNames.length)) > SUBWAY_SCREEN_LIMIT) {
    return Response.json({ error: 'quota', message: '오늘 지하철 조회 한도에 다 왔어요.' }, { status: 429 });
  }
  for (const [k, t] of gone) if (Date.now() - t > GONE_MS) gone.delete(k);
  // Positions of this station's lines (the same 5 s memory the card tracks poll), asked alongside the arrivals.
  const posLines = [...new Set(stationIds(g, name).map(id => g.stations[id].line))];
  const posP = Promise.all(posLines.map(l => trainsOf(l).catch(() => null))).then(xs => xs.flatMap(x => x ?? []));
  const merged = mergeLines(await Promise.all(apiNames.map(n => fetchSubwayArrivals(n, process.env.SEOUL_SUBWAY_ARRIVAL_KEY!, fetch, gone))));
  // Never hold the arrivals more than 1 s for positions: without them "약 N분" counts from the arrival feed's station.
  const pos = merged && await Promise.race([posP, new Promise<null>(r => setTimeout(r, POS_WAIT_MS, null))]);
  // Express trains passing a station they skip go; the minutes count from where each train is, not from the API's seconds.
  // 3 rows a direction: 2 to show, and room for a 도착 row that outlived its train (the screen hides it).
  const data = merged && withSchedule(dropPassingExpress(merged, name, expressJson, expressServices), name, g, times, expressJson, { svc: expressServices, pos: pos && keepAll(steps, pos, times), fill: 3 });
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502 });
  const all = [...data, ...tt];
  cache.set(name, { at: Date.now(), data: all });
  return Response.json({ lines: all });
}
