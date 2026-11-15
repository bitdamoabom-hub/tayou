import { getSql, countCall, SUBWAY_TT_LIMIT } from '@/lib/db.ts';
import { getLastTrain } from '@/lib/subway-last.ts';
import { serviceDay, weekTag } from '@/lib/subway-tt.ts';
import { LINES } from '@/lib/subway.ts';

const UPDN = ['상행', '하행', '내선', '외선'];

// GET /api/subway/last?name=강남&line=1002&updn=내선 — today's (service day) last train for that direction; null = no timetable.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const name = p.get('name')?.trim(), line = p.get('line') ?? '', updn = p.get('updn') ?? '';
  if (!name || name.length > 30 || !Object.hasOwn(LINES, line) || !UPDN.includes(updn)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  const { date } = serviceDay(new Date());
  const last = await getLastTrain(sql, process.env.SEOUL_SUBWAY_ARRIVAL_KEY!, name, line, updn, date,
    async () => (await countCall(sql, 'seoul_subway_tt')) <= SUBWAY_TT_LIMIT);
  return Response.json({ last, week: weekTag(date) });
}
