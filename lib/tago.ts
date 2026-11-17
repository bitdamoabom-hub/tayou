// 국토교통부 TAGO bus APIs (~500,000/day 운영계정). Every call needs the route's or stop's cityCode; ids are GGB + the GBIS id.
// fetch-free parsers here; route→city and route stops are imported into bus_routes / bus_route_stops (scripts/import-bus-routes.ts).
import type { Sql } from 'postgres';

export const TAGO = 'https://apis.data.go.kr/1613000';

/** The item list of a TAGO response: null on an error code, [] for none (TAGO sends items: "" then, and one item unwrapped). */
export function tagoItems(json: unknown): any[] | null {
  const res = (json as any)?.response;
  if (res?.header?.resultCode !== '00') return null;
  const item = res.body?.items?.item ?? [];
  return Array.isArray(item) ? item : [item];
}

const gg = (id: unknown) => Number(String(id).replace(/^GGB/, ''));
const text = (v: unknown) => (v == null || v === '' ? null : String(v));

export function parseRouteList(json: unknown, cityCode: number) {
  return (tagoItems(json) ?? []).filter(r => String(r.routeid).startsWith('GGB')).map(r => ({
    routeId: gg(r.routeid), cityCode, routeNo: String(r.routeno), routeTp: text(r.routetp), startNode: text(r.startnodenm), endNode: text(r.endnodenm),
  }));
}

export function parseTagoRouteStops(json: unknown): { seq: number; stationId: number }[] {
  return (tagoItems(json) ?? []).map(r => ({ seq: Number(r.nodeord), stationId: gg(r.nodeid) })).filter(s => s.seq > 0 && s.stationId > 0);
}

/** My stop's place on a route: the pass nearest the alert's sta_order (GBIS and TAGO numbering can drift by one), else the first. */
export function seqAt(stops: { seq: number; stationId: number }[], stationId: number, staOrder: number | null): number | null {
  const at = stops.filter(s => s.stationId === stationId);
  if (!at.length) return null;
  if (staOrder == null) return Math.min(...at.map(s => s.seq));
  return at.reduce((a, b) => (Math.abs(b.seq - staOrder) < Math.abs(a.seq - staOrder) ? b : a)).seq;
}

/** The routes through a stop with their TAGO city and whether Seoul's route-wide API serves them; seq = first pass. */
export async function routesAt(sql: Sql, stationId: number) {
  const rows = await sql`
    select r.route_id, r.city_code, r.in_seoul, r.route_tp, min(s.seq) as seq
    from bus_route_stops s join bus_routes r using (route_id)
    where s.station_id = ${stationId}
    group by r.route_id`;
  return rows.map(r => ({ routeId: Number(r.route_id), cityCode: r.city_code as number | null, inSeoul: r.in_seoul as boolean,
    routeTp: r.route_tp as string | null, seq: Number(r.seq) }));
}
