// Server: which subway hubs the buses from the stops around a point reach (DB only, monthly route import), for
// /api/places/directions and /api/places/stops.
import type { Sql } from 'postgres';
import type { LatLng } from './geo.ts';
import type { Reach } from './directions.ts';
import { g } from './subway-line-source.ts';
import { linesByName } from './subway-ride.ts';
import { regionOf } from './region.ts';

export const NEAR_M = 400;
const MAX_HOPS = 40;
export const inKorea = (p: LatLng) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;

let byName: Map<string, string[]> | null = null;
/** Station name → its lines, built once per server instance. */
export const stationLines = () => (byName ??= linesByName(g));

/** From the stops within nearM: each route's hubs in its next 40 stops. A bus reaches a hub when it stops within hubM of the station. */
export async function nearReach(sql: Sql, me: LatLng, hubM: number, nearM = NEAR_M): Promise<Reach[]> {
  const pt = sql`st_makepoint(${me.lng}, ${me.lat})::geography`;
  const rows = await sql`
    with o as (
      select id, min(name) as name, min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat,
        min(st_distance(geom, ${pt})) as d, array_agg(region) as regions
      from stations where st_dwithin(geom, ${pt}, ${nearM}) and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id),
    dn as (
      select a.route_id, o.id as stop_id, b.seq - a.seq as hops, b.station_id
      from o join bus_route_stops a on a.station_id = o.id
      join bus_route_stops b on b.route_id = a.route_id and b.seq > a.seq and b.seq <= a.seq + ${MAX_HOPS}),
    h as (
      select distinct on (dn.route_id, dn.stop_id, ss.name) dn.route_id, dn.stop_id, dn.hops, ss.name as hub,
        st_x(ss.geom::geometry) as hlng, st_y(ss.geom::geometry) as hlat
      from dn join lateral (select geom from stations where id = dn.station_id limit 1) s on true
      join subway_stations ss on st_dwithin(ss.geom, s.geom, ${hubM})
      order by dn.route_id, dn.stop_id, ss.name, dn.hops)
    select h.route_id::text as route_id, r.route_no, h.hops, h.hub, h.hlng, h.hlat,
      o.id::text as stop_id, o.name, o.lng, o.lat, o.d, o.regions
    from h join bus_routes r on r.route_id = h.route_id join o on o.id = h.stop_id`;
  const at = stationLines();
  return rows.map(r => ({
    routeId: r.route_id, routeNo: r.route_no, hops: r.hops, hub: r.hub, hubAt: { lng: r.hlng, lat: r.hlat }, hubLines: at.get(r.hub)?.length ?? 1,
    stop: { id: r.stop_id, name: r.name, lng: r.lng, lat: r.lat, d: Math.round(r.d), region: regionOf(r.regions) },
  }));
}
