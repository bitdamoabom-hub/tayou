import { countCall, getSql, SUBWAY_POSITION_LIMIT } from '@/lib/db.ts';
import { memo } from '@/lib/memo.ts';
import { POSITION_LINES, positionUrl } from '@/lib/subway-live.ts';
import { stationIds, type Graph } from '@/lib/subway-graph.ts';
import type { Times } from '@/lib/subway-segments.ts';
import { lineView, trainLeg } from '@/lib/subway-motion.ts';
import { makeLineState } from '@/lib/subway-line-state.ts';
import graphJson from '@/lib/subway-graph.json';
import segmentsJson from '@/lib/subway-segments.json';
import expressJson from '@/lib/subway-express.json';
import { expressRows, withExpress } from '@/lib/subway-express.ts';

const g = withExpress(graphJson as unknown as Graph, expressJson);
const times = segmentsJson as Times;
const UPDN = ['상행', '하행', '내선', '외선'];
const LIMITED_MS = 60_000;

// shortcut: per-instance memory (5 s per line, no CDN during test deploys); several Vercel instances may each call once per 5 s,
// and a train can step back once when a poll lands on another instance (the sheet ignores that). live/ replaces this at launch.
let limitedAt = 0;
const state = makeLineState(async line => {
  if ((await countCall(getSql(), 'seoul_subway_position')) > SUBWAY_POSITION_LIMIT) { limitedAt = Date.now(); return null; }
  const r = await fetch(positionUrl(process.env.SEOUL_SUBWAY_ARRIVAL_KEY!, POSITION_LINES[line]), { signal: AbortSignal.timeout(5000) });
  return r.json();
}, g, Date.now);
const trainsOf = memo(5_000, (line: string) => state(line));

// GET /api/subway/line?line=1004&station=인덕원&updn=상행 — one direction of a line around a station, and each train's leg
// (lib/subway-motion.ts) so the sheet can move it every second. Worst case: 5 s memory + the sheet's 5 s poll (+ the feed's own lag).
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const line = p.get('line') ?? '', name = (p.get('station') ?? '').trim(), updn = p.get('updn') ?? '';
  if (!Object.hasOwn(POSITION_LINES, line) || !name || name.length > 30 || !UPDN.includes(updn)) return Response.json({ error: 'bad request' }, { status: 400 });
  const me = stationIds(g, name).find(x => g.stations[x].line === line);
  if (!me) return Response.json({ error: 'station' }, { status: 404 });
  const trains = await trainsOf(line);
  if (!trains) {
    if (Date.now() - limitedAt < LIMITED_MS) return Response.json({ error: 'quota', message: '오늘 열차 위치 조회 한도에 다 왔어요.' }, { status: 429 });
    return Response.json({ error: 'upstream', message: '열차 위치를 불러오지 못했어요.' }, { status: 502 });
  }
  const { ids, branches } = lineView(g, me, updn);
  const rows = ids.map(id => g.stations[id].name);
  return Response.json({
    at: Date.now(),
    rows,
    express: expressRows(expressJson, line, rows), // rows where express trains stop; null = no list for this line
    mine: ids.indexOf(me),
    branches: branches.map(b => ({ at: ids.indexOf(b.at), from: g.stations[b.from]?.name ?? '' })),
    trains: trains.filter(t => t.updn === updn).flatMap(t => {
      const leg = trainLeg(t, ids, g, times);
      return leg ? [{ no: t.no, dest: t.dest, express: t.express, last: t.last, leg }] : [];
    }),
  });
}
