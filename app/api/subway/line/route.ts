import { POSITION_LINES, type LiveTrain } from '@/lib/subway-live.ts';
import { stationIds } from '@/lib/subway-graph.ts';
import { lineView, stationsAfter, trainLeg } from '@/lib/subway-motion.ts';
import { expressRows, SPECIAL_LINES } from '@/lib/subway-express.ts';
import { SIDE } from '@/lib/subway-sign.ts';
import { keepAll, rideLook } from '@/lib/subway-ride.ts';
import services from '@/lib/subway-express-services.json';
import { expressJson, g, lineError, times, trainsOf } from '@/lib/subway-line-source.ts';

const UPDN = ['상행', '하행', '내선', '외선'];
const kept = new Map<string, LiveTrain>(); // each train's first stamp (keepAll), per instance, as in /api/subway/arrivals

// GET /api/subway/line?line=1004&station=인덕원&updn=상행 — one direction of the whole line (my station marked), and each train's leg
// (lib/subway-motion.ts) so the sheet can move it every second. Worst case: 5 s memory + the sheet's 5 s poll (+ the feed's own lag).
// &ride=4658 (탑승 화면): how far that train is from the station (rideLook; null = not in the feed now).
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const line = p.get('line') ?? '', name = (p.get('station') ?? '').trim(), updn = p.get('updn') ?? '';
  if (!Object.hasOwn(POSITION_LINES, line) || !name || name.length > 30 || !UPDN.includes(updn)) return Response.json({ error: 'bad request' }, { status: 400 });
  const me = stationIds(g, name).find(x => g.stations[x].line === line);
  if (!me) return Response.json({ error: 'station' }, { status: 404 });
  const trains = await trainsOf(line);
  if (!trains) return lineError();
  const no = p.get('ride'), mine = no ? keepAll(kept, trains, times).find(t => t.no === no && t.updn === updn) : undefined;
  const { ids, branches } = lineView(g, me, updn);
  const rows = ids.map(id => g.stations[id].name);
  return Response.json({
    at: Date.now(),
    ...(no && { ride: mine ? rideLook(me, mine, g, times, services) : null }),
    rows,
    express: expressRows(expressJson, line, rows), // rows where express trains stop; null = no list for this line
    special: SPECIAL_LINES.includes(line), // 특급 runs here and skips some marked rows
    mine: ids.indexOf(me),
    after: stationsAfter(g, me, updn, SIDE).map(id => g.stations[id].name), // the station panel's names on the far side (on a loop, rows end at mine)
    loop: (g.next[`${me}|${updn}`] ?? []).includes(ids[0]), // 2호선: rows[0] comes right after my station
    branches: branches.map(b => ({ at: ids.indexOf(b.at), from: g.stations[b.from]?.name ?? '' })),
    trains: trains.filter(t => t.updn === updn).flatMap(t => {
      const leg = trainLeg(t, ids, g, times);
      return leg ? [{ no: t.no, dest: t.dest, express: t.express && !t.itx, itx: !!t.itx, last: t.last, st: t.sttus, leg }] : [];
    }),
  });
}
