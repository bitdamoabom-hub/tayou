import { getSql } from '@/lib/db.ts';

// GET /api/subway/fast?name=강남 — 빠른 하차 and 빠른 환승 rows for that station (static data, changes only on re-import).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const sql = getSql();
  const [exits, transfers] = await Promise.all([
    sql`select line, toward, facility, car, door from fast_exits where name = ${name} order by line, toward, facility, car, door`,
    sql`select line, end_stn as "end", to_line as "toLine", to_next as "toNext", car, door from fast_transfers
        where name = ${name} order by line, end_stn, to_line, to_next, car, door`,
  ]);
  return Response.json({ exits, transfers }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
