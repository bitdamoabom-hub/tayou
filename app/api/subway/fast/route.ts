import { getSql } from '@/lib/db.ts';
import { loopToward, transferUpdn } from '@/lib/fast-info.ts';
import { g } from '@/lib/subway-line-source.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import type { Locker, Toilet } from '@/lib/kric.ts';
import type { StationEscalators } from '@/lib/escalators.ts';
import toiletsJson from '@/lib/subway-toilets.json' with { type: 'json' };
import lockersJson from '@/lib/subway-lockers.json' with { type: 'json' };
import escalatorsJson from '@/lib/subway-escalators.json' with { type: 'json' };

const TOILETS = toiletsJson as Record<string, Toilet[]>;
const LOCKERS = lockersJson as Record<string, Locker[]>;
const ESCALATORS = escalatorsJson as Record<string, StationEscalators>;
const NO_ESC: StationEscalators = { exits: [], inside: [] };

// GET /api/subway/fast?name=강남 — 빠른 하차 and 빠른 환승 rows and the station's restrooms and lockers (static data, changes only on re-import).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const sql = getSql();
  const [exits, transfers, loop] = await Promise.all([
    sql`select line, toward, facility, car, door from fast_exits where name = ${name} order by line, toward, facility, car, door`,
    sql`select line, end_stn as "end", to_line as "toLine", to_next as "toNext", car, door from fast_transfers
        where name = ${name} order by line, end_stn, to_line, to_next, car, door`,
    // Line 2's loop in code order (0201 시청 … 0243 충정로; branches are outside): its 종착역명 is a station along the way.
    sql`select name from subway_lines where line = '02호선' and station_cd between '0201' and '0243' order by station_cd`,
  ]);
  const names = loop.map(r => r.name as string);
  for (const t of transfers) {
    if (t.line === '2호선') t.toward = loopToward(name, t.end, names) ?? undefined;
    const updn = transferUpdn(g, name, t.line, t.end, t.toward);
    if (updn) t.updn = updn;
  }
  const k = matchKey(name);
  return Response.json({ exits, transfers, toilets: TOILETS[k] ?? [], lockers: LOCKERS[k] ?? [], escalators: ESCALATORS[k] ?? NO_ESC }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
