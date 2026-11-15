import { getSql } from '@/lib/db.ts';

// GET /api/subway/fast?name=강남 — 빠른 하차 rows for that station (static data, changes only on re-import).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const exits = await getSql()`select line, toward, facility, car, door from fast_exits where name = ${name} order by line, toward, facility, car, door`;
  return Response.json({ exits }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
