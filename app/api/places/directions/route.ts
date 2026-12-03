import { getSql } from '@/lib/db.ts';
import { distM, parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { directions, type Reach, type SubCand } from '@/lib/directions.ts';
import { directionsAt, headingOf, stationIds } from '@/lib/subway-graph.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import type { StationEscalators } from '@/lib/escalators.ts';
import escalatorsJson from '@/lib/subway-escalators.json' with { type: 'json' };
import { g } from '@/lib/subway-line-source.ts';
import { linesByName, stationsAhead } from '@/lib/subway-ride.ts';

const EXITS = escalatorsJson as Record<string, StationEscalators>;

let byName: Map<string, string[]> | null = null;

const NEAR_M = 400, HUB_M = 200, MAX_HOPS = 40, SUB_M = 1000, PAIR_M = 150;
const inKorea = (p: { lng: number; lat: number }) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;

// GET /api/places/directions?near=lng,lat → { directions } for the 외출 home (lib/directions.ts): from the stops within 400 m, which
// subway hubs their buses reach in the next 40 stops, and each way's train from a station within 1 km (checked-in line graph).
// DB only (monthly route import), so a day on the CDN; the caller snaps near.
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
  const [stops, stations] = await Promise.all([
    sql`select id::text as id, name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat from stations
      where st_dwithin(geom, ${pt}, ${NEAR_M + PAIR_M}) and not hidden`,
    sql`select name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat, st_distance(geom, ${pt}) as d from subway_stations
      where st_dwithin(geom, ${pt}, ${SUB_M}) order by d limit 5`,
  ]).catch((e: unknown) => { console.error('directions', e); return [[], []] as const; });
  if (!rows) return Response.json({ error: 'db', message: errText(req, 'err.bad') }, { status: 502 });
  const at = (byName ??= linesByName(g));
  const reach: Reach[] = rows.map(r => ({
    routeId: r.route_id, routeNo: r.route_no, hops: r.hops, hub: r.hub, hubAt: { lng: r.hlng, lat: r.hlat }, hubLines: at.get(r.hub)?.length ?? 1,
    stop: { id: r.stop_id, name: r.name, lng: r.lng, lat: r.lat, d: Math.round(r.d), region: (r.regions as string[]).includes('seoul') ? 'seoul' : 'gg' },
  }));
  const ways = directions(me, reach, subCands(me, stations as unknown as (LatLng & { name: string; d: number })[], at));
  // 길 건너: the same-name stop facing it (within 150 m) is nearer to me than this one.
  for (const w of ways) {
    const pair = (stops as unknown as (LatLng & { id: string; name: string })[]).filter(x => x.name === w.stop.name && x.id !== w.stop.id && distM(x, w.stop) < PAIR_M);
    w.stop.across = pair.length ? pair.some(x => distM(me, x) < distM(me, w.stop)) : null;
  }
  return Response.json({ directions: ways }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}

/** Each nearby station's lines and ways; d, exit and the place = the escalator exit nearest me when its place is known, else the station. */
function subCands(me: LatLng, stations: (LatLng & { name: string; d: number })[], at: Map<string, string[]>): SubCand[] {
  return stations.flatMap(st => {
    const ex = (EXITS[matchKey(st.name)]?.exits ?? []).filter(e => e.lat != null && e.lng != null)
      .map(e => ({ no: e.no, lat: e.lat!, lng: e.lng!, d: distM(me, { lat: e.lat!, lng: e.lng! }) })).sort((a, b) => a.d - b.d)[0];
    const d = Math.round(ex ? ex.d : st.d);
    return (at.get(st.name) ?? []).flatMap(line => {
      const id = stationIds(g, st.name).find(x => g.stations[x]?.line === line);
      if (!id) return [];
      return directionsAt(g, id).map(updn => ({ name: st.name, line, updn, heading: headingOf(g, id, updn), d, exit: ex?.no ?? null,
        lng: (ex ?? st).lng, lat: (ex ?? st).lat, ahead: stationsAhead(g, line, st.name, updn, 60) ?? [] }));
    });
  });
}
