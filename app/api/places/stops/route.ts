import { getSql } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { inKorea, nearReach, NEAR_M } from '@/lib/near-reach.ts';
import { stopHubs, type NearStop } from '@/lib/near-stops.ts';
import { regionOf } from '@/lib/region.ts';

const HUB_M = 300; // 사당역's bus stops are over 200 m from the station's point: at 200 m, 6 of 찬우물's 8 buses there are missed

// GET /api/places/stops?near=lng,lat → { stops } for the 외출 home (lib/near-stops.ts): the stops within 400 m, every bus that stops
// there and the stations they go to. DB only (monthly route import), so a day on the CDN; the caller snaps near.
export async function GET(req: Request) {
  const me = parseLngLat(new URL(req.url).searchParams.get('near'));
  if (!me || !inKorea(me)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const sql = getSql();
  const [rows, reach] = await Promise.all([
    sql`
      with o as (
        select id, min(name) as name, min(toward) as toward, min(mobile_no) as mobile_no,
          min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat, array_agg(region) as regions
        from stations where st_dwithin(geom, st_makepoint(${me.lng}, ${me.lat})::geography, ${NEAR_M})
          and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id)
      select distinct o.id::text as id, o.name, o.toward, o.mobile_no, o.lng, o.lat, o.regions, r.route_id::text as route_id, r.route_no
      from o join bus_route_stops a on a.station_id = o.id join bus_routes r on r.route_id = a.route_id`
      .catch((e: unknown) => { console.error('near stops', e); return null; }),
    nearReach(sql, me, HUB_M).catch((e: unknown) => { console.error('near stops reach', e); return null; }),
  ]);
  if (!rows) return Response.json({ error: 'db', message: errText(req, 'err.bad') }, { status: 502 });
  const hubs = reach ? stopHubs(me, reach) : null;
  const stops = new Map<string, NearStop>();
  for (const r of rows) {
    const s = stops.get(r.id) ?? stops.set(r.id, { id: r.id, name: r.name, region: regionOf(r.regions),
      mobile_no: r.mobile_no, toward: r.toward, lng: r.lng, lat: r.lat, routes: [], hubs: hubs?.get(r.id) ?? [] }).get(r.id)!;
    s.routes.push({ id: r.route_id, no: r.route_no });
  }
  for (const s of stops.values()) s.routes.sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
  // without the stations (their query failed) the answer is good for now, not for a day
  return Response.json({ stops: [...stops.values()] }, { headers: { 'Cache-Control': reach ? 'public, max-age=3600, s-maxage=86400' : 'no-store' } });
}
