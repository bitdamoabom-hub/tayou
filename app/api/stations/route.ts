import { getSql } from '@/lib/db.ts';
import { NEAR_M } from '@/lib/geo.ts';

const MAX_SPAN_DEG = 0.12; // ~13km wide; beyond this the map asks the user to zoom in
const LIMIT = 2500;        // 5km around 서울시청 is ~1,950 stops

// GET /api/stations?bbox=minLng,minLat,maxLng,maxLat[&center=lng,lat]
// center: also every stop within NEAR_M of it, nearest first (the map passes its center).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const b = (params.get('bbox') ?? '').split(',').map(Number);
  if (b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) {
    return Response.json({ error: 'bbox' }, { status: 400 });
  }
  const c = params.has('center') ? (params.get('center') ?? '').split(',').map(Number) : null;
  if (c && (c.length !== 2 || !c.every(Number.isFinite) || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90)) {
    return Response.json({ error: 'center' }, { status: 400 });
  }
  const [x1, y1, x2, y2] = b;
  if (x2 - x1 > MAX_SPAN_DEG || y2 - y1 > MAX_SPAN_DEG) return Response.json({ tooWide: true, stations: [] });
  const [cx, cy] = c ?? [(x1 + x2) / 2, (y1 + y2) / 2];
  const stations = await getSql()`
    select region, id::text, name, mobile_no, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from stations
    where (geom && st_makeenvelope(${x1}, ${y1}, ${x2}, ${y2}, 4326)::geography
           or ${c !== null} and st_dwithin(geom, st_makepoint(${cx}, ${cy})::geography, ${NEAR_M}))
      and not hidden and name not like '%(미정차)%'
    order by geom <-> st_makepoint(${cx}, ${cy})::geography
    limit ${LIMIT}`;
  return Response.json({ tooWide: false, stations });
}
