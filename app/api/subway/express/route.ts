import { stationIds } from '@/lib/subway-graph.ts';
import { isExpressStop, nextExpress } from '@/lib/subway-express.ts';
import { expressJson, g, lineError, times, trainsOf } from '@/lib/subway-line-source.ts';

const UPDN = ['상행', '하행', '내선', '외선'];

// GET /api/subway/express?line=1009&station=당산&updn=하행 — the next 2 express trains to that station, estimated from the position
// feed (for "급행만" when the arrival API lists none). Only at express stops of listed lines. Worst case: 5 s memory + the 15 s poll.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const line = p.get('line') ?? '', name = (p.get('station') ?? '').trim(), updn = p.get('updn') ?? '';
  if (!name || name.length > 30 || !UPDN.includes(updn) || !isExpressStop(expressJson, line, name)) return Response.json({ error: 'bad request' }, { status: 400 });
  const me = stationIds(g, name).find(x => g.stations[x].line === line);
  if (!me) return Response.json({ error: 'station' }, { status: 404 });
  const trains = await trainsOf(line);
  if (!trains) return lineError();
  const now = Date.now();
  return Response.json({ at: now, trains: nextExpress(trains, me, updn, g, times, now) });
}
