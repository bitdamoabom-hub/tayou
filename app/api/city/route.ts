import { getSql } from '@/lib/db.ts';
import { stopKeyOf } from '@/lib/region.ts';
import { atStreet, BUS_ACC, EXPRESSWAY, incidentKind, NEAR_MAX, PPLTN_FRESH_MS, ROAD_FRESH_MS, SUBWAY_ACC, type CityAnswer, type CityIncident, type Fcst } from '@/lib/city.ts';

const NEAR_M = 500, WAY_M = 300, WAY_STOPS = 10;
const ROAD_M = 80, HOP_M = 1500; // ahead: this near the straight line between two stops; stops farther apart have a road that is no straight line
const SAME_WAY = Math.cos((75 * Math.PI) / 180); // the bus's way from stop to stop and the accident's: 0–67° on one carriageway, 78–91° across, 120–180° on the other side (2026-12-26)

// GET /api/city?bus=seoul:121000009 | subway=강남 [&route=<routeId>&seq=<my stop's order>] → the place this stop is in (혼잡도·예측,
// 도로, 승하차), live incidents within 500 m, and with route+seq those within 300 m of the 10 located stops before mine (홈 "오는 길").
// bus=…&ahead=1 → also, by route, the accident nearest before this stop on its last 10 stops (the home's "오는 길 사고" on each bus).
// Not those on an expressway: it runs beside or over the streets the buses here are on, and a bus on it has stops too far apart to tell (HOP_M).
// Accidents count only on the bus's own carriageway (SAME_WAY): not the other side of the road, nor a road it crosses.
// shortcut: a route that passes the stop twice has one entry for both passes; split by the stop's order if a wrong mark is ever seen.
// Read from the Worker's 5-minute copy (worker/src/city.ts; places only at commute hours); same for everyone, so the CDN shares it.
// Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md §3–4.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const bus = stopKeyOf(q.get('bus')), subway = q.get('subway');
  const route = q.get('route'), seq = Number(q.get('seq'));
  const wantWay = route !== null || q.get('seq') !== null, wantAhead = !!bus && q.has('ahead');
  if ((!bus === !subway) || (subway !== null && (!subway.trim() || subway.length > 30))
    || (wantWay && (!bus || !/^\d{1,12}$/.test(route ?? '') || !Number.isInteger(seq) || seq < 1 || seq > 500)))
    return Response.json({ error: 'bad request' }, { status: 400 });

  const sql = getSql();
  const at = bus ? sql`(select geom from stations where region = ${bus.region} and id = ${bus.id})` : sql`(select geom from subway_stations where name = ${subway})`;
  const placeKey = bus ? (bus.region === 'seoul' ? bus.id : null) : subway;
  const types = subway ? sql`and i.type = any(${SUBWAY_ACC}::text[])` : sql``;
  // No heading (the link lookup failed): not on the way, rather than perhaps on the other side.
  const sameWay = (from: string, to: string) => sql`(info ~ '양방향' or cos(st_azimuth(${sql(from)}, ${sql(to)}) - radians(heading)) > ${SAME_WAY})`;
  const res = await Promise.all([
    placeKey === null ? [] : sql`
      select p.* from city_place_stops s join city_places p using (code)
      where s.kind = ${bus ? 'bus' : 'subway'} and s.key = ${placeKey}
      order by p.stop_n limit 1`,
    sql`
      select i.id, i.type, i.dtype, i.info, st_x(i.geom::geometry) as lng, st_y(i.geom::geometry) as lat, i.started_at, i.clear_at,
             round(st_distance(i.geom, ${at}))::int as dist
      from city_incidents i where st_dwithin(i.geom, ${at}, ${NEAR_M}) ${types}
      order by dist limit 20`,
    !wantWay ? [] : sql`
      with mine as ( -- my stop's place on the route: Gyeonggi staOrder is off by one from our seq, and a loop lists a stop twice
        select coalesce((select s.seq from bus_route_stops s where s.route_id = ${route} and s.station_id = ${bus?.id ?? null}
                         order by abs(s.seq - ${seq}) limit 1), ${seq}) as seq),
      way as ( -- the 10 located stops before mine: expressway pass-through points (미정차) have no row in stations
        select st.geom, lead(st.geom) over (order by s.seq desc) as prev from bus_route_stops s
        join lateral (select geom from stations where id = s.station_id limit 1) st on true
        cross join mine where s.route_id = ${route} and s.seq < mine.seq and s.seq >= mine.seq - ${WAY_STOPS * 3}
        order by s.seq desc limit ${WAY_STOPS})
      select i.id, i.type, i.dtype, i.info, st_x(i.geom::geometry) as lng, st_y(i.geom::geometry) as lat, i.started_at, i.clear_at,
             min(round(st_distance(i.geom, w.geom)))::int as dist
      from city_incidents i join way w on st_dwithin(i.geom, w.geom, ${WAY_M}) and (i.type <> all(${BUS_ACC}::text[]) or ${sameWay('w.prev', 'w.geom')})
      group by i.id order by dist limit 20`,
    !wantAhead ? [] : sql`
      with acc as (select type, info, heading, geom from city_incidents where type = any(${BUS_ACC}::text[]) and info !~ ${EXPRESSWAY.source}),
      pts as (
        select m.route_id, m.seq, m.seq - b.seq as back, st.geom from bus_route_stops m
        join bus_route_stops b on b.route_id = m.route_id and b.seq <= m.seq and b.seq >= m.seq - ${WAY_STOPS}
        join lateral (select geom from stations where id = b.station_id limit 1) st on true
        where m.station_id = ${bus!.id} and exists (select 1 from acc)),
      hops as (select route_id, back, geom, lead(geom) over (partition by route_id, seq order by back) as prev from pts)
      select distinct on (h.route_id) h.route_id::text as route, acc.type, h.back from hops h
      join acc on st_dwithin(st_makeline(h.geom::geometry, h.prev::geometry)::geography, acc.geom, ${ROAD_M}) and ${sameWay('h.prev', 'h.geom')}
      where st_distance(h.geom, h.prev) < ${HOP_M} order by h.route_id, h.back`,
  ]).catch(e => { console.error('city', (e as Error).message); return null; });
  // Extra information only: a failure (or no DB 041 yet) shows nothing rather than an error, and is retried soon.
  if (!res) return Response.json({ place: null, near: [], onTheWay: [] } satisfies CityAnswer, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30' } });
  const [places, near, way, ahead] = res;

  const now = Date.now();
  const ms = (v: unknown) => (v ? new Date(v as string).getTime() : null);
  const live = (rows: any[]): CityIncident[] => rows.map(r => {
    const i = { id: r.id, type: r.type, dtype: r.dtype, info: r.info, lng: Number(r.lng), lat: Number(r.lat), startedAt: ms(r.started_at), clearAt: ms(r.clear_at), dist: r.dist };
    return { ...i, kind: incidentKind(i.type, i.clearAt, now, i.info) };
  }).filter(i => i.kind === 'live').slice(0, NEAR_MAX);
  const p = places[0];
  const pAt = ms(p?.ppltn_at), rAt = ms(p?.road_at);
  const fresh = pAt !== null && now - pAt < PPLTN_FRESH_MS, roadFresh = rAt !== null && now - rAt < ROAD_FRESH_MS;
  const ridersFresh = p && now - ms(p.updated_at)! < ROAD_FRESH_MS; // "최근 10분": places are asked only at commute hours
  const answer: CityAnswer = {
    place: p && (fresh || roadFresh) ? {
      code: p.code, name: p.name, congest: fresh ? p.congest : null, ppltnMin: fresh ? p.ppltn_min : null, ppltnMax: fresh ? p.ppltn_max : null,
      at: fresh ? pAt : null, fcst: fresh ? ((p.fcst ?? []) as Fcst[]).filter(f => f.t > now - 3600_000) : [],
      road: roadFresh && p.road_idx ? { idx: p.road_idx, spd: p.road_spd } : null,
      on10: ridersFresh ? (subway ? p.sub_on10 : p.bus_on10) : null, off10: ridersFresh ? (subway ? p.sub_off10 : p.bus_off10) : null,
    } : null,
    near: live(bus ? near.filter(r => atStreet(r as { info: string })) : near),
    onTheWay: live(way),
    ...(wantAhead && { ahead: Object.fromEntries(ahead.map(a => [a.route, { type: a.type, back: a.back }])) }),
  };
  return Response.json(answer, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120' } });
}
