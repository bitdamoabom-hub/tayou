import { getSql, STOPS_CACHE } from '@/lib/db.ts';

// GET /api/subway/stations/search?q=역삼 — name prefix, "역" at the end ignored ("강남역" finds 강남).
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  const q = raw.length > 1 ? raw.replace(/역$/, '') : raw;
  if (!q || q.length > 30) return Response.json({ error: 'q' }, { status: 400 });
  const like = q.replace(/[\\%_]/g, c => '\\' + c) + '%';
  const stations = await getSql()`
    select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from subway_stations where name like ${like} order by realtime desc, length(name), name limit 20`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
