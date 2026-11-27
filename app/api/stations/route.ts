import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { RADIUS_OPTIONS, parseLngLat, pickRadius } from '@/lib/geo.ts';
import { nameLang, trCols } from '@/lib/stop-names.ts';

const LIMIT = 2500; // 5km around 서울시청 is ~1,950 stops

// GET /api/stations?near=lng,lat&r=1000[&min=500][&lang=en]  (lang: also name_t / toward_t, lib/stop-names.ts)
// Stops within r metres of the user's location; with min, only the ring min < d <= r (the map already has the inside).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const near = parseLngLat(params.get('near'));
  if (!near) return Response.json({ error: 'near' }, { status: 400 });
  const r = pickRadius(params.get('r'));
  const min = params.has('min') ? Number(params.get('min')) : 0;
  if (min !== 0 && !((RADIUS_OPTIONS as readonly number[]).includes(min) && min < r)) return Response.json({ error: 'min' }, { status: 400 });
  const at = { lng: near.lng, lat: near.lat };
  const sql = getSql();
  const stations = await sql`
    select s.region, s.id::text, s.name, s.mobile_no, s.heading, s.toward, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat
           ${trCols(sql, nameLang(params.get('lang')))}
    from stations s
    where st_dwithin(s.geom, st_makepoint(${at.lng}, ${at.lat})::geography, ${r})
      and (${min} = 0 or not st_dwithin(s.geom, st_makepoint(${at.lng}, ${at.lat})::geography, ${min}))
      and not s.hidden and s.name not like '%(미정차)%'
    order by s.geom <-> st_makepoint(${at.lng}, ${at.lat})::geography
    limit ${LIMIT}`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
