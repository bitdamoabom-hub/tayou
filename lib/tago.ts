// 국토교통부 TAGO bus APIs (~500,000/day 운영계정). Every call needs the route's or stop's cityCode; ids are a city prefix + its id (lib/region.ts).
// Parsers and fetchers (fetch only, Worker-safe); route→city and route stops come from bus_routes / bus_route_stops (scripts/import-bus-routes.ts).
import type { Sql } from 'postgres';
import type { Arrival } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { fetchHedged } from './http.ts';
import { fromTagoId, toTagoId } from './region.ts';

export const TAGO = 'https://apis.data.go.kr/1613000';

/** The item list of a TAGO response: null on an error code, [] for none (TAGO sends items: "" then, and one item unwrapped). */
export function tagoItems(json: unknown): any[] | null {
  const res = (json as any)?.response;
  if (res?.header?.resultCode !== '00') return null;
  const item = res.body?.items?.item ?? [];
  return Array.isArray(item) ? item : [item];
}

const text = (v: unknown) => (v == null || v === '' ? null : String(v));

export function parseRouteList(json: unknown, cityCode: number) {
  return (tagoItems(json) ?? []).filter(r => fromTagoId(r.routeid)).map(r => ({
    routeId: fromTagoId(r.routeid), cityCode, routeNo: String(r.routeno), routeTp: text(r.routetp), startNode: text(r.startnodenm), endNode: text(r.endnodenm),
  }));
}

/** A first/last bus time as "HHMM": TAGO gives "0420" or 2240, Seoul's route list 14 digits ("20261127233000"). null when blank or not a time. */
export function parseHhmm(v: unknown): string | null {
  const s = String(v ?? '').trim();
  const hhmm = /^\d{14}$/.test(s) ? s.slice(8, 12) : /^\d{3,4}$/.test(s) ? s.padStart(4, '0') : null;
  return hhmm && Number(hhmm.slice(0, 2)) < 24 && Number(hhmm.slice(2)) < 60 ? hhmm : null;
}

export function parseTagoRouteStops(json: unknown): { seq: number; stationId: number }[] {
  return (tagoItems(json) ?? []).map(r => ({ seq: Number(r.nodeord), stationId: fromTagoId(r.nodeid) })).filter(s => s.seq > 0 && s.stationId > 0);
}

/** My stop's place on a route: the pass nearest the alert's sta_order (GBIS and TAGO numbering can drift by one), else the first. */
export function seqAt(stops: { seq: number; stationId: number }[], stationId: number, staOrder: number | null): number | null {
  const at = stops.filter(s => s.stationId === stationId);
  if (!at.length) return null;
  if (staOrder == null) return Math.min(...at.map(s => s.seq));
  return at.reduce((a, b) => (Math.abs(b.seq - staOrder) < Math.abs(a.seq - staOrder) ? b : a)).seq;
}

/** The routes through a stop with their TAGO city and whether Seoul's route-wide API serves them; seq = first pass, last = the last one
 * (the same for nearly every stop), where the route is heading back to its start.
 * toward: neither TAGO nor the route-wide API names a direction, so before the stop named like the route's end it is the end,
 * after it the start. */
export async function routesAt(sql: Sql, stationId: number) {
  const rows = await sql`
    select r.route_id, r.city_code, r.in_seoul, r.route_tp, min(s.seq) as seq, max(s.seq) as last, r.start_node as back,
      case when min(s.seq) < coalesce((select min(e.seq) from bus_route_stops e join stations st on st.id = e.station_id
                                       where e.route_id = r.route_id and st.name = r.end_node), 32767)
           then r.end_node else r.start_node end as toward
    from bus_route_stops s join bus_routes r using (route_id)
    where s.station_id = ${stationId}
    group by r.route_id`;
  return rows.map(r => ({ routeId: Number(r.route_id), cityCode: r.city_code as number | null, inSeoul: r.in_seoul as boolean,
    routeTp: r.route_tp as string | null, seq: Number(r.seq), last: Number(r.last), toward: (r.toward ?? '') as string, back: (r.back ?? '') as string }));
}

/** One TAGO row per bus → one Arrival per route (soonest bus first). TAGO has no seats or plates. */
export function parseTagoArrivals(json: unknown, seqOf: (routeId: number) => number | null): Arrival[] {
  const byRoute = new Map<number, any[]>();
  for (const r of tagoItems(json) ?? []) {
    const id = fromTagoId(r.routeid);
    if (id) byRoute.set(id, [...(byRoute.get(id) ?? []), r]); // NaN: a bus of a city we don't have (세종)
  }
  return [...byRoute].map(([routeId, rows]) => {
    const [b1, b2] = rows.sort((a, b) => Number(a.arrtime) - Number(b.arrtime));
    const n = (v: unknown) => (v == null || v === '' ? null : Number(v));
    return {
      routeId, routeName: String(b1.routeno), routeDestName: '', staOrder: seqOf(routeId) ?? 0,
      locationNo1: n(b1.arrprevstationcnt), predictTimeSec1: n(b1.arrtime), remainSeatCnt1: null, plateNo1: null,
      locationNo2: n(b2?.arrprevstationcnt), predictTimeSec2: n(b2?.arrtime), remainSeatCnt2: null, plateNo2: null,
    };
  });
}

/** Buses on a route (getRouteAcctoBusLcList): plate, stop order and GPS; no seats, crowding or at-stop state. */
export function parseTagoPositions(json: unknown): BusPos[] {
  return (tagoItems(json) ?? []).filter(b => b.vehicleno && Number(b.nodeord) > 0)
    .map(b => ({ plate: String(b.vehicleno), seq: Number(b.nodeord), at: false, seats: null, crowd: null, low: false,
      ...(Number(b.gpslong) > 0 && { gps: { x: Number(b.gpslong), y: Number(b.gpslati) } }) }));
}

/** GET a TAGO URL; the parsed JSON when it answered normally, else null. */
async function fetchTago(url: string): Promise<unknown> {
  let text = '';
  try {
    text = await (await fetchHedged(url)).text();
    const json = JSON.parse(text);
    if (tagoItems(json)) return json;
  } catch {}
  console.error('tago failed', url.split('?')[0], text.slice(0, 200));
  return null;
}

/** Arrivals at a stop for one city's routes (counter tago_arrival). serviceKey already URL-encoded: append raw. */
export const fetchTagoArrivals = (cityCode: number, stationId: number, serviceKey: string) =>
  fetchTago(`${TAGO}/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList?serviceKey=${serviceKey}&_type=json&cityCode=${cityCode}&nodeId=${toTagoId(stationId)}&numOfRows=200`);

/** Buses on one route (counter tago_location). */
export const fetchTagoPositions = (cityCode: number, routeId: number, serviceKey: string) =>
  fetchTago(`${TAGO}/BusLcInfoInqireService/getRouteAcctoBusLcList?serviceKey=${serviceKey}&_type=json&cityCode=${cityCode}&routeId=${toTagoId(routeId)}&numOfRows=200`);
