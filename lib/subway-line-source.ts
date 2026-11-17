// Every train on a line from the position feed, shared by /api/subway/line and /api/subway/express: one upstream call per line
// per 5 s per server, counted in seoul_subway_position. Trains never step back (lib/subway-line-state.ts).
// shortcut: per-instance memory (no CDN during test deploys); several Vercel instances may each call once per 5 s, and a train
// can step back once when a poll lands on another instance (the sheet ignores that). live/ replaces this at launch.
import { countCall, getSql, SUBWAY_POSITION_LIMIT } from './db.ts';
import { memo } from './memo.ts';
import { POSITION_LINES, positionUrl, type LiveTrain } from './subway-live.ts';
import { makeLineState } from './subway-line-state.ts';
import { withExpress } from './subway-express.ts';
import type { Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import graphJson from './subway-graph.json';
import segmentsJson from './subway-segments.json';
import expressJson from './subway-express.json';

export const g = withExpress(graphJson as unknown as Graph, expressJson);
export const times = segmentsJson as Times;
export { expressJson };
const LIMITED_MS = 60_000;

let limitedAt = 0;
const state = makeLineState(async line => {
  if ((await countCall(getSql(), 'seoul_subway_position')) > SUBWAY_POSITION_LIMIT) { limitedAt = Date.now(); return null; }
  const r = await fetch(positionUrl(process.env.SEOUL_SUBWAY_ARRIVAL_KEY!, POSITION_LINES[line]), { signal: AbortSignal.timeout(5000) });
  return r.json();
}, g, Date.now);

/** null = the feed failed or today's limit is spent (see lineError). */
export const trainsOf: (line: string) => Promise<LiveTrain[] | null> = memo(5_000, (line: string) => state(line));

/** The response when trainsOf gave null. */
export const lineError = () => Date.now() - limitedAt < LIMITED_MS
  ? Response.json({ error: 'quota', message: '오늘 열차 위치 조회 한도에 다 왔어요.' }, { status: 429 })
  : Response.json({ error: 'upstream', message: '열차 위치를 불러오지 못했어요.' }, { status: 502 });
