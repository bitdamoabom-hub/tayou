import { getSql } from '@/lib/db.ts';
import { distM, parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { directions, type SubCand } from '@/lib/directions.ts';
import { inKorea, nearReach, NEAR_M, stationLines } from '@/lib/near-reach.ts';
import { directionsAt, headingOf, stationIds } from '@/lib/subway-graph.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import type { StationEscalators } from '@/lib/escalators.ts';
import escalatorsJson from '@/lib/subway-escalators.json' with { type: 'json' };
import { g } from '@/lib/subway-line-source.ts';
import { stationsAhead } from '@/lib/subway-ride.ts';

const EXITS = escalatorsJson as Record<string, StationEscalators>;

const HUB_M = 200, SUB_M = 1000, PAIR_M = 150;

// GET /api/places/directions?near=lng,lat → { directions } for the 지도 tab's 방면 chips (lib/directions.ts): from the stops within 400 m, which
// subway hubs their buses reach in the next 40 stops, and each way's train from a station within 1 km (checked-in line graph).
// DB only (monthly route import), so a day on the CDN; the caller snaps near.
export async function GET(req: Request) {
  const me = parseLngLat(new URL(req.url).searchParams.get('near'));
  if (!me || !inKorea(me)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const sql = getSql();
  const pt = sql`st_makepoint(${me.lng}, ${me.lat})::geography`;
  const reach = await nearReach(sql, me, HUB_M).catch((e: unknown) => { console.error('directions', e); return null; });
  const [stops, stations] = await Promise.all([
    sql`select id::text as id, name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat from stations
      where st_dwithin(geom, ${pt}, ${NEAR_M + PAIR_M}) and not hidden`,
    sql`select name, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat, st_distance(geom, ${pt}) as d from subway_stations
      where st_dwithin(geom, ${pt}, ${SUB_M}) order by d limit 5`,
  ]).catch((e: unknown) => { console.error('directions', e); return [[], []] as const; });
  if (!reach) return Response.json({ error: 'db', message: errText(req, 'err.bad') }, { status: 502 });
  const ways = directions(me, reach, subCands(me, stations as unknown as (LatLng & { name: string; d: number })[], stationLines()));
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
