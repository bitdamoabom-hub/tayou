import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';

const NEAR = { r: 2000, n: 5 }, WIDE = { r: 3000, n: 20 }; // wide = the map's subway view

// GET /api/subway/stations?near=lng,lat[&wide=1] — the closest stations within 2km (map: 3km); lines without real-time
// arrivals show their timetable (lib/subway-tago.ts).
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const near = parseLngLat(sp.get('near'));
  if (!near) return Response.json({ error: 'near' }, { status: 400 });
  const { r, n } = sp.get('wide') === '1' ? WIDE : NEAR;
  const stations = await getSql()`
    select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat,
           round(st_distance(geom, st_makepoint(${near.lng}, ${near.lat})::geography))::int as dist
    from subway_stations
    where st_dwithin(geom, st_makepoint(${near.lng}, ${near.lat})::geography, ${r})
    order by geom <-> st_makepoint(${near.lng}, ${near.lat})::geography
    limit ${n}`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
