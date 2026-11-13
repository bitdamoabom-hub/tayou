import { getSql } from '@/lib/db.ts';

const MAX_SPAN_DEG = 0.12; // ~13km wide; beyond this the map asks the user to zoom in

// GET /api/stations?bbox=minLng,minLat,maxLng,maxLat
export async function GET(req: Request) {
  const b = (new URL(req.url).searchParams.get('bbox') ?? '').split(',').map(Number);
  if (b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) {
    return Response.json({ error: 'bbox' }, { status: 400 });
  }
  const [x1, y1, x2, y2] = b;
  if (x2 - x1 > MAX_SPAN_DEG || y2 - y1 > MAX_SPAN_DEG) return Response.json({ tooWide: true, stations: [] });
  const stations = await getSql()`
    select region, id::text, name, mobile_no, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from stations
    where geom && st_makeenvelope(${x1}, ${y1}, ${x2}, ${y2}, 4326)::geography
      and not hidden and name not like '%(미정차)%'
    limit 500`;
  return Response.json({ tooWide: false, stations });
}
