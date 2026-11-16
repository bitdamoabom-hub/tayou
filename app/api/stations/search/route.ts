import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';

// GET /api/stations/search?q=수원역[&near=lng,lat]
// With near: nearest first, plus dist_m (same-name stops exist far apart, e.g. 찬우물 in 과천 and 연천).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim().slice(0, 30);
  if (q.length < 2) return Response.json({ stations: [] });
  const near = parseLngLat(params.get('near'));
  const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
  const sql = getSql();
  const stations = near
    ? await sql`
        select region, id::text, name, mobile_no, heading, toward, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat,
               round(st_distance(geom, st_makepoint(${near.lng}, ${near.lat})::geography))::int as dist_m
        from stations
        where (name like ${like} or trim(mobile_no) = ${q.padStart(5, '0')})
          and not hidden and name not like '%(미정차)%'
        order by geom <-> st_makepoint(${near.lng}, ${near.lat})::geography limit 30`
    : await sql`
        select region, id::text, name, mobile_no, heading, toward, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
        from stations
        where (name like ${like} or trim(mobile_no) = ${q.padStart(5, '0')})
          and not hidden and name not like '%(미정차)%'
        order by length(name) limit 30`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
