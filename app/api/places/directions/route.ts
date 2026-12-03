import { getSql } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { directions, type Reach } from '@/lib/directions.ts';
import { g } from '@/lib/subway-line-source.ts';
import { linesByName } from '@/lib/subway-ride.ts';

let byName: Map<string, string[]> | null = null;

const NEAR_M = 400, HUB_M = 200, MAX_HOPS = 40;
const inKorea = (p: { lng: number; lat: number }) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;

// GET /api/places/directions?near=lng,lat → { directions } for the 외출 home (lib/directions.ts): from the stops within 400 m, which
// subway hubs their buses reach in the next 40 stops. DB only (monthly route import), so a day on the CDN; the caller snaps near.
export async function GET(req: Request) {
  const me = parseLngLat(new URL(req.url).searchParams.get('near'));
  if (!me || !inKorea(me)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const sql = getSql();
  const pt = sql`st_makepoint(${me.lng}, ${me.lat})::geography`;
  const rows = await sql`
    with o as (
      select id, min(name) as name, min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat,
        min(st_distance(geom, ${pt})) as d, array_agg(region) as regions
      from stations where st_dwithin(geom, ${pt}, ${NEAR_M}) and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id),
    dn as (
      select a.route_id, o.id as stop_id, b.seq - a.seq as hops, b.station_id
      from o join bus_route_stops a on a.station_id = o.id
      join bus_route_stops b on b.route_id = a.route_id and b.seq > a.seq and b.seq <= a.seq + ${MAX_HOPS}),
    h as (
      select distinct on (dn.route_id, dn.stop_id, ss.name) dn.route_id, dn.stop_id, dn.hops, ss.name as hub,
        st_x(ss.geom::geometry) as hlng, st_y(ss.geom::geometry) as hlat
      from dn join lateral (select geom from stations where id = dn.station_id limit 1) s on true
      join subway_stations ss on st_dwithin(ss.geom, s.geom, ${HUB_M})
      order by dn.route_id, dn.stop_id, ss.name, dn.hops)
    select h.route_id::text as route_id, r.route_no, h.hops, h.hub, h.hlng, h.hlat,
      o.id::text as stop_id, o.name, o.lng, o.lat, o.d, o.regions
    from h join bus_routes r on r.route_id = h.route_id join o on o.id = h.stop_id`
    .catch((e: unknown) => { console.error('directions', e); return null; });
  if (!rows) return Response.json({ error: 'db', message: errText(req, 'err.bad') }, { status: 502 });
  const at = (byName ??= linesByName(g));
  const reach: Reach[] = rows.map(r => ({
    routeId: r.route_id, routeNo: r.route_no, hops: r.hops, hub: r.hub, hubAt: { lng: r.hlng, lat: r.hlat }, hubLines: at.get(r.hub)?.length ?? 1,
    stop: { id: r.stop_id, name: r.name, lng: r.lng, lat: r.lat, d: Math.round(r.d), region: (r.regions as string[]).includes('seoul') ? 'seoul' : 'gg' },
  }));
  return Response.json({ directions: directions(me, reach) }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
