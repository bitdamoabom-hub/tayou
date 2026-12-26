import { getSql } from '@/lib/db.ts';
import { distM, parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { inKorea, nearReach, stationLines } from '@/lib/near-reach.ts';
import { bigPlaces, busTone, HOME_M, PAIR_M, routeHubs, type NearStation, type NearStop } from '@/lib/near-stops.ts';
import { regionOf } from '@/lib/region.ts';
import type { ExitsMap } from '@/lib/subway-exits.ts';
import exitsJson from '@/lib/subway-exits.json' with { type: 'json' };
import { directionsAt, headingOf, stationIds } from '@/lib/subway-graph.ts';
import { g } from '@/lib/subway-line-source.ts';
import { stationsAhead } from '@/lib/subway-ride.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import { lineIdsAt } from '@/lib/subway-tago.ts';

const STOPS_M = HOME_M + 75 + PAIR_M; // near is snapped to 0.001° (up to ~70 m off), and a stop inside HOME_M brings the one across the road
const EXIT_M = 800, STATION_M = 10_000, AHEAD = 20; // AHEAD: stations of a line's way, short enough that both ways round 2호선 differ
const HUB_M = 300; // 사당역's bus stops are over 200 m from the station's point: at 200 m, 6 of 찬우물's 8 buses there are missed

// GET /api/places/stops?near=lng,lat → { stops, station } for the 외출 home (lib/near-stops.ts): the stops within 500 m (and those just past it, for the other side of a road), every bus that
// stops there and the stations each goes to; the nearest station within 10 km with its exits and where its lines go. DB only (monthly route import), so a day on the CDN; the caller snaps near.
export async function GET(req: Request) {
  const me = parseLngLat(new URL(req.url).searchParams.get('near'));
  if (!me || !inKorea(me)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const sql = getSql();
  const [rows, reach, near] = await Promise.all([
    sql`
      with o as (
        select id, min(name) as name, min(toward) as toward, min(mobile_no) as mobile_no,
          min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat, array_agg(region) as regions
        from stations where st_dwithin(geom, st_makepoint(${me.lng}, ${me.lat})::geography, ${STOPS_M})
          and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id)
      select distinct o.id::text as id, o.name, o.toward, o.mobile_no, o.lng, o.lat, o.regions, r.route_id::text as route_id, r.route_no, r.route_tp
      from o join bus_route_stops a on a.station_id = o.id join bus_routes r on r.route_id = a.route_id`
      .catch((e: unknown) => { console.error('near stops', e); return null; }),
    nearReach(sql, me, HUB_M, STOPS_M).catch((e: unknown) => { console.error('near stops reach', e); return null; }),
    sql`select name, lines, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat from subway_stations
      where st_dwithin(geom, st_makepoint(${me.lng}, ${me.lat})::geography, ${STATION_M})
      order by geom <-> st_makepoint(${me.lng}, ${me.lat})::geography limit 1`
      .catch((e: unknown) => { console.error('near station', e); return null; }),
  ]);
  if (!rows) return Response.json({ error: 'db', message: errText(req, 'err.bad') }, { status: 502 });
  const to = reach ? routeHubs(me, reach) : null;
  const stops = new Map<string, NearStop>();
  for (const r of rows) {
    const s = stops.get(r.id) ?? stops.set(r.id, { id: r.id, name: r.name, region: regionOf(r.regions),
      mobile_no: r.mobile_no, toward: r.toward, lng: r.lng, lat: r.lat, routes: [] }).get(r.id)!;
    s.routes.push({ id: r.route_id, no: r.route_no, tone: busTone(r.route_tp), to: to?.get(`${r.id}:${r.route_id}`) ?? [] });
  }
  for (const s of stops.values()) s.routes.sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
  const station = near?.[0] ? stationNear(near[0] as unknown as LatLng & { name: string; lines: string[] }) : null;
  // without the stations (their query failed) the answer is good for now, not for a day
  return Response.json({ stops: [...stops.values()], station }, { headers: { 'Cache-Control': reach && near ? 'public, max-age=3600, s-maxage=86400' : 'no-store' } });
}

/** Its exits, and for every line and way the big stations ahead. */
function stationNear(st: LatLng & { name: string; lines: string[] }): NearStation {
  const lines = stationLines(), ids = stationIds(g, st.name), exits = exitsJson as unknown as ExitsMap;
  const to = Object.fromEntries(ids.flatMap(id => directionsAt(g, id).map(updn => {
    const line = g.stations[id].line, ahead = stationsAhead(g, line, st.name, updn, AHEAD) ?? [];
    return [`${line}|${updn}`, bigPlaces(ahead.map((name, hops) => ({ name, hops, lines: lines.get(name)?.length ?? 1 })))];
  })));
  const heads = Object.fromEntries(ids.flatMap(id => directionsAt(g, id).map(updn => [`${g.stations[id].line}|${updn}`, headingOf(g, id, updn)])));
  return { name: st.name, lng: st.lng, lat: st.lat, to, heads,
    lines: lineIdsAt(ids.map(id => g.stations[id].line), st.lines),
    exits: (exits[st.name] ?? exits[matchKey(st.name)] ?? []).map(([no, x, y]) => ({ no, lng: x / 1e5, lat: y / 1e5 })).filter(e => distM(e, st) < EXIT_M) };
}
