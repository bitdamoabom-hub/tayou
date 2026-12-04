// Builds lib/transit-graph.json (길찾기 2단계) from bus_routes / bus_route_stops / stations / subway_stations: every route's stops in
// order with seconds from its first stop, its headway and first/last bus, and every subway station's coordinates. DB reads only.
// Run after npm run import-bus-routes (about monthly), then commit the file. Usage: npm run build-transit-graph
import { writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { buildRoute, type Rg, type TransitFile } from '../lib/transit-graph.ts';

const OUT = new URL('../lib/transit-graph.json', import.meta.url);
const sql = getSql();
const e5 = (v: number) => Math.round(v * 1e5);

// Hidden, 미정차 and 가상 (route shape points) stops stay out like missing ones: buses pass them, nobody boards there (step 1's near search skips them too).
const stopRows = await sql`
  select id::text as id, min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat, array_agg(region) as regions
  from stations where not hidden and name not like '%(미정차)%' and name not like '%(가상)%' and id in (select station_id from bus_route_stops) group by id`;
const at = new Map(stopRows.map(s => [s.id as string, s]));
const routeRows = await sql`select * from bus_routes order by route_id`; // * : term_min / first_tm / last_tm exist after db/045
const seqRows = await sql`select route_id::text as route_id, station_id::text as station_id from bus_route_stops order by route_id, seq`;
const subRows = await sql`select name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat from subway_stations order by name`;

const byRoute = new Map<string, string[]>();
for (const r of seqRows) (byRoute.get(r.route_id) ?? byRoute.set(r.route_id, []).get(r.route_id)!).push(r.station_id);

const stops: TransitFile['stops'] = [];
const index = new Map<string, number>();
const indexOf = (id: string) => {
  let i = index.get(id);
  if (i === undefined) {
    const s = at.get(id)!, rg = (s.regions.includes('gg') ? 1 : 0) | (s.regions.includes('seoul') ? 2 : 0) | (s.regions.includes('dj') ? 4 : 0);
    index.set(id, (i = stops.push([id, e5(s.lng), e5(s.lat), (rg || 2) as Rg]) - 1));
  }
  return i;
};
const routes: TransitFile['routes'] = [];
for (const r of routeRows) {
  const id = String(r.route_id);
  const { idx, cum } = buildRoute((byRoute.get(id) ?? []).map(s => ({ id: s, lng: at.get(s)?.lng ?? null, lat: at.get(s)?.lat ?? null })), r.route_tp);
  if (idx.length < 2) continue;
  routes.push([id, r.route_no, r.route_tp, r.in_seoul ? 1 : 0, r.term_min ?? null, r.first_tm ?? null, r.last_tm ?? null, idx.map(indexOf), cum]);
}
const subway = Object.fromEntries(subRows.map(s => [s.name, [e5(s.lng), e5(s.lat)]]));

// One stop / route per line so the monthly diff stays readable.
const lines = (a: unknown[]) => a.map(x => JSON.stringify(x)).join(',\n');
const built = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
writeFileSync(OUT, `{"built":"${built}",\n"stops":[\n${lines(stops)}\n],\n"routes":[\n${lines(routes)}\n],\n"subway":${JSON.stringify(subway)}}\n`);
console.log(`정류장 ${stops.length}곳, 노선 ${routes.length}개 (배차 있음 ${routes.filter(r => r[4] !== null).length}), 지하철역 ${subRows.length}곳`);
await sql.end();
