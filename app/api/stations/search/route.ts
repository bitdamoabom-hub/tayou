import { getSql } from '@/lib/db.ts';

// GET /api/stations/search?q=수원역
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 30);
  if (q.length < 2) return Response.json({ stations: [] });
  const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
  const stations = await getSql()`
    select region, id::text, name, mobile_no, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from stations
    where (name like ${like} or trim(mobile_no) = ${q.padStart(5, '0')})
      and not hidden and name not like '%(미정차)%'
    order by length(name) limit 30`;
  return Response.json({ stations });
}
