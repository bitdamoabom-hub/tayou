// Load every bus route and its stops into bus_routes / bus_route_stops. Re-run by hand about monthly (re-runnable).
// Gyeonggi from TAGO (~2,200 calls, tago_route), Seoul's route list in one call, Seoul-only routes' stops (~590 calls, seoul_route).
// Also each route's headway and first/last bus (길찾기 2단계): Seoul's list has them, Gyeonggi one getRouteInfoIem per route (~1,620 calls).
// Then run npm run build-transit-graph to rebuild lib/transit-graph.json from these tables.
// Daejeon by itself (~250 calls), leaving the others' rows alone: npm run import-bus-routes -- dj
// Usage: npm run import-bus-routes
import { countCall, getSql } from '../lib/db.ts';
import { TAGO, tagoItems, parseHhmm, parseRouteList, parseTagoRouteStops } from '../lib/tago.ts';
import { DJ_CITY, toTagoId } from '../lib/region.ts';
import { stopHeadings, type RouteStop } from '../lib/stop-heading.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded: append raw
const SEOUL = 'http://ws.bus.go.kr/api/rest/busRouteInfo';
const sql = getSql();
const dj = process.argv[2] === 'dj';
const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const calls = { tago_route: 0, seoul_route: 0 };

/** GET JSON, retrying busy answers (TAGO: "가용한 세션이 존재하지 않습니다 (30/30)") with back-off, like import-stations. */
async function get(api: keyof typeof calls, url: string, ok: (j: any) => boolean) {
  for (let attempt = 1; ; attempt++) {
    calls[api]++;
    const text = await fetch(url).then(r => r.text()).catch(() => '');
    let j: any = null;
    try { j = JSON.parse(text); } catch {}
    if (ok(j)) return j;
    if (attempt >= 6) throw new Error(`${url.replace(KEY, 'KEY')}: ${text.slice(0, 200)}`);
    await new Promise(r => setTimeout(r, attempt * 3000));
  }
}
const tago = (path: string, params: string) =>
  get('tago_route', `${TAGO}/BusRouteInfoInqireService/${path}?serviceKey=${KEY}&_type=json&${params}`, j => tagoItems(j) !== null);
const seoul = (path: string, params: string) =>
  get('seoul_route', `${SEOUL}/${path}?serviceKey=${KEY}&resultType=json&${params}`, j => ['0', '4'].includes(j?.msgHeader?.headerCd));
const seoulItems = (j: any): any[] => { const l = j.msgBody?.itemList ?? []; return Array.isArray(l) ? l : [l]; };

async function flushCalls() {
  for (const api of Object.keys(calls) as (keyof typeof calls)[]) if (calls[api]) { await countCall(sql, api, calls[api]); calls[api] = 0; }
}

type Service = { termMin: number | null; firstTm: string | null; lastTm: string | null };
type Route = { routeId: number; cityCode: number | null; routeNo: string; routeTp: string | null; startNode: string | null; endNode: string | null } & Partial<Service>;
const minutes = (v: unknown) => (Number(v) > 0 && Number(v) < 600 ? Math.round(Number(v)) : null);

async function save(r: Route, stops: { seq: number; stationId: number }[]) {
  await sql.begin(async tx => {
    await tx`
      insert into bus_routes (route_id, city_code, route_no, route_tp, start_node, end_node, term_min, first_tm, last_tm, fetched_on)
      values (${r.routeId}, ${r.cityCode}, ${r.routeNo}, ${r.routeTp}, ${r.startNode}, ${r.endNode}, ${r.termMin ?? null}, ${r.firstTm ?? null}, ${r.lastTm ?? null}, ${today}::date)
      on conflict (route_id) do update set city_code = excluded.city_code, route_no = excluded.route_no, route_tp = excluded.route_tp,
        start_node = excluded.start_node, end_node = excluded.end_node, term_min = excluded.term_min, first_tm = excluded.first_tm,
        last_tm = excluded.last_tm, fetched_on = excluded.fetched_on`;
    await tx`delete from bus_route_stops where route_id = ${r.routeId}`;
    if (stops.length) await tx`
      insert into bus_route_stops (route_id, seq, station_id)
      select ${r.routeId}, * from unnest(${stops.map(s => s.seq)}::smallint[], ${stops.map(s => s.stationId)}::bigint[])
      on conflict do nothing`;
  });
}

/** Runs fn over items, a few at a time (TAGO refuses past ~30 sessions). */
async function each<T>(items: T[], fn: (t: T) => Promise<void>, n = 5) {
  for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map(fn));
}

// TAGO: each route is listed under exactly one city.
const cities = tagoItems(await tago('getCtyCodeList', ''))!.filter(c => (dj ? Number(c.citycode) === DJ_CITY : String(c.citycode).startsWith('31')));
const ggIds = new Set<number>();
for (const c of cities) {
  const cityCode = Number(c.citycode);
  const routes: Route[] = [];
  for (let page = 1; ; page++) {
    const j = await tago('getRouteNoList', `cityCode=${cityCode}&numOfRows=3000&pageNo=${page}`);
    routes.push(...parseRouteList(j, cityCode));
    if (page * 3000 >= Number(j.response.body.totalCount ?? 0)) break;
  }
  await each(routes, async r => {
    const [stopsJson, infoJson] = await Promise.all([
      tago('getRouteAcctoThrghSttnList', `cityCode=${cityCode}&routeId=${toTagoId(r.routeId)}&numOfRows=500&pageNo=1`),
      tago('getRouteInfoIem', `cityCode=${cityCode}&routeId=${toTagoId(r.routeId)}`),
    ]);
    const info = tagoItems(infoJson)?.[0];
    await save({ ...r, termMin: minutes(info?.intervaltime), firstTm: parseHhmm(info?.startvehicletime), lastTm: parseHhmm(info?.endvehicletime) },
      parseTagoRouteStops(stopsJson));
    ggIds.add(r.routeId);
  });
  await flushCalls();
  console.log(`${c.cityname} ${routes.length}개 (누적 ${ggIds.size})`);
}

if (dj) {
  await sql`delete from bus_routes where city_code = ${DJ_CITY} and fetched_on < ${today}::date`;
  // Which way buses leave each stop: Seoul and Gyeonggi get it from scripts/import-stop-headings.ts, Daejeon from the rows just saved.
  const rows = await sql`
    select r.route_id::text as route, st.id::text as id, st.name, st_x(st.geom::geometry) as lng, st_y(st.geom::geometry) as lat
    from bus_routes r join bus_route_stops s using (route_id) join stations st on st.region = 'dj' and st.id = s.station_id
    where r.city_code = ${DJ_CITY} order by s.route_id, s.seq`;
  const byRoute = new Map<string, RouteStop[]>();
  for (const r of rows) (byRoute.get(r.route) ?? byRoute.set(r.route, []).get(r.route)!).push({ id: r.id, name: r.name, lng: r.lng, lat: r.lat });
  const h = [...stopHeadings([...byRoute.values()])];
  await sql`
    update stations s set heading = t.heading, toward = t.toward
    from unnest(${h.map(([id]) => id)}::bigint[], ${h.map(([, v]) => v.heading)}::smallint[], ${h.map(([, v]) => v.toward)}::text[]) as t(id, heading, toward)
    where s.region = 'dj' and s.id = t.id`;
  console.log(`대전 노선 ${ggIds.size}개, 방향을 안 정류장 ${h.length}개`);
  await sql.end();
  process.exit();
}

// Seoul: the route list marks what getArrInfoByRouteAll serves; routes TAGO doesn't know get their stops from Seoul.
const list = seoulItems(await seoul('getBusRouteList', 'strSrch='));
const seoulOnly = list.filter(r => !ggIds.has(Number(r.busRouteId)));
const seoulService = (r: any): Service => ({ termMin: minutes(r.term), firstTm: parseHhmm(r.firstBusTm), lastTm: parseHhmm(r.lastBusTm) });
await each(seoulOnly, async r => {
  const stops = seoulItems(await seoul('getStaionByRoute', `busRouteId=${r.busRouteId}`))
    .map(s => ({ seq: Number(s.seq), stationId: Number(s.station) })).filter(s => s.seq > 0 && s.stationId > 0);
  await save({ routeId: Number(r.busRouteId), cityCode: null, routeNo: String(r.busRouteNm), routeTp: r.routeType ? String(r.routeType) : null,
    startNode: r.stStationNm || null, endNode: r.edStationNm || null, ...seoulService(r) }, stops);
});
const inSeoul = list.map(r => Number(r.busRouteId));
await sql`update bus_routes set in_seoul = (route_id = any(${inSeoul}::bigint[]))`;
// Gyeonggi routes through Seoul: Seoul's headway and times win (the arrivals they're checked against come from Seoul too).
const svc = list.map(seoulService);
await sql`
  update bus_routes b set term_min = coalesce(v.term, b.term_min), first_tm = coalesce(v.first, b.first_tm), last_tm = coalesce(v.last, b.last_tm)
  from unnest(${inSeoul}::bigint[], ${svc.map(x => x.termMin)}::smallint[], ${svc.map(x => x.firstTm)}::text[], ${svc.map(x => x.lastTm)}::text[])
    as v(id, term, first, last)
  where b.route_id = v.id`;
await sql`delete from bus_routes where fetched_on < ${today}::date and city_code is distinct from ${DJ_CITY}`; // routes gone since the last full run
await flushCalls();
console.log(`끝: 경기 ${ggIds.size}개, 서울 목록 ${list.length}개 (서울 전용 ${seoulOnly.length}개)`);
await sql.end();
