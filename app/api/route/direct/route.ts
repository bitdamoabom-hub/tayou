import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { g, times, expressJson } from '@/lib/subway-line-source.ts';
import expressServices from '@/lib/subway-express-services.json';
import { BUS_RADIUS_M, SUBWAY_RADIUS_M, busOptions, rankOptions, subwayOptions, walkOnly, type BusPair, type RouteStop } from '@/lib/direct-route.ts';
import { attachDirectExits } from '@/lib/route-hints.ts';
import type { ExitsMap } from '@/lib/subway-exits.ts';
import subwayExitsJson from '@/lib/subway-exits.json' with { type: 'json' };

const SUBWAY_EXITS = subwayExitsJson as unknown as ExitsMap;

const MAX_BUS_ROUTES = 20; // routes whose stops are read for ride times (closest boarding first)
const inKorea = (p: LatLng) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;
let stationAt: Map<string, LatLng> | null = null; // every subway station's coordinates (~700 rows), read once per server instance

// GET /api/route/direct?from=lng,lat&to=lng,lat — 길찾기 1단계: buses and subway lines that go straight there (lib/direct-route.ts).
// No upstream calls: bus routes and stops from the DB (monthly import), subway from the checked-in graph. The screen adds the wait.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const from = parseLngLat(q.get('from')), to = parseLngLat(q.get('to'));
  if (!from || !to || !inKorea(from) || !inKorea(to)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const sql = getSql();
  const pt = (p: LatLng) => sql`st_makepoint(${p.lng}, ${p.lat})::geography`;
  // Stops near a point, one row per stop id (an id in both regions is one stop: same place, checked 2026-11-27), with its regions.
  const near = (p: LatLng) => sql`
    select id, min(name) as name, min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat,
      min(st_distance(geom, ${pt(p)})) as d, array_agg(region) as regions
    from stations where st_dwithin(geom, ${pt(p)}, ${BUS_RADIUS_M}) and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id`;
  try {
    const [pairRows, subRows] = await Promise.all([
      sql`
        with o as (${near(from)}), t as (${near(to)})
        select r.route_id::text as route_id, r.route_no, r.route_tp, r.in_seoul, a.seq as s1, b.seq as s2,
          o.id::text as o_id, o.name as o_name, o.lng as o_lng, o.lat as o_lat, o.d as o_d, o.regions as o_rg,
          t.id::text as t_id, t.name as t_name, t.lng as t_lng, t.lat as t_lat, t.d as t_d, t.regions as t_rg
        from o join bus_route_stops a on a.station_id = o.id
        join bus_route_stops b on b.route_id = a.route_id and b.seq > a.seq
        join t on t.id = b.station_id
        join bus_routes r on r.route_id = a.route_id`,
      sql`
        select 'from' as side, name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat, st_distance(geom, ${pt(from)}) as d
        from subway_stations where st_dwithin(geom, ${pt(from)}, ${SUBWAY_RADIUS_M})
        union all
        select 'to', name, st_x(geom::geometry), st_y(geom::geometry), st_distance(geom, ${pt(to)})
        from subway_stations where st_dwithin(geom, ${pt(to)}, ${SUBWAY_RADIUS_M})`,
    ]);
    const pairs: BusPair[] = pairRows.map(r => ({
      routeId: r.route_id, routeNo: r.route_no, routeTp: r.route_tp, inSeoul: r.in_seoul, s1: r.s1, s2: r.s2,
      from: { id: r.o_id, name: r.o_name, lng: r.o_lng, lat: r.o_lat, d: r.o_d, regions: r.o_rg },
      to: { id: r.t_id, name: r.t_name, lng: r.t_lng, lat: r.t_lat, d: r.t_d, regions: r.t_rg },
    }));
    // Ride times need each route's stops: only for the routes with the least walking (a stop a few metres away beats one at 490 m).
    const walk = new Map<string, number>();
    for (const p of pairs) walk.set(p.routeId, Math.min(walk.get(p.routeId) ?? Infinity, p.from.d + p.to.d));
    const ids = [...walk].sort((a, b) => a[1] - b[1]).slice(0, MAX_BUS_ROUTES).map(([id]) => id);
    const stops = new Map<string, RouteStop[]>();
    if (ids.length) {
      const rows = await sql`
        select rs.route_id::text as route_id, rs.seq, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat
        from bus_route_stops rs join lateral (select geom from stations where id = rs.station_id limit 1) s on true
        where rs.route_id = any(${ids}::bigint[])`;
      for (const r of rows) (stops.get(r.route_id) ?? stops.set(r.route_id, []).get(r.route_id)!).push({ seq: r.seq, lng: r.lng, lat: r.lat });
    }
    stationAt ??= new Map((await sql`select name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat from subway_stations`)
      .map(r => [r.name as string, { lng: r.lng as number, lat: r.lat as number }]));
    const side = (s: string) => subRows.filter(r => r.side === s).map(r => ({ name: r.name, lng: r.lng, lat: r.lat, d: r.d }));
    const options = attachDirectExits(rankOptions([
      ...busOptions(pairs.filter(p => stops.has(p.routeId)), stops),
      ...subwayOptions(g, times, expressJson, expressServices, side('from'), side('to'), stationAt),
    ]), from, to, SUBWAY_EXITS);
    return Response.json({ options, walk: walkOnly(from, to) }, { headers: STOPS_CACHE });
  } catch (e) {
    console.error('route/direct', e);
    return Response.json({ error: 'upstream', message: errText(req, 'err.routeFail') }, { status: 502 });
  }
}
