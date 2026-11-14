import { getSql } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';

const RADIUS_M = 2000, LIMIT = 5;

// GET /api/subway/stations?near=lng,lat — the closest stations with real-time info, within 2km.
export async function GET(req: Request) {
  const near = parseLngLat(new URL(req.url).searchParams.get('near'));
  if (!near) return Response.json({ error: 'near' }, { status: 400 });
  const stations = await getSql()`
    select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat,
           round(st_distance(geom, st_makepoint(${near.lng}, ${near.lat})::geography))::int as dist
    from subway_stations
    where realtime and st_dwithin(geom, st_makepoint(${near.lng}, ${near.lat})::geography, ${RADIUS_M})
    order by geom <-> st_makepoint(${near.lng}, ${near.lat})::geography
    limit ${LIMIT}`;
  return Response.json({ stations });
}
