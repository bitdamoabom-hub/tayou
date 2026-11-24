// 서울 버스정보(ws.bus.go.kr) API. fetch only, so the Worker can use it too.
import { routesOf, type AlertRow, type Arrival } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { fetchHedged } from './http.ts';

const BASE = 'http://ws.bus.go.kr/api/rest';

/** Stops away from arrmsg: "6분후[2번째 전]" → 2, "곧 도착" → 1, "운행종료"/"출발대기" → null. */
function stops(msg: unknown): number | null {
  const s = String(msg ?? '');
  const m = s.match(/\[(\d+)번째 전\]/);
  if (m) return Number(m[1]);
  return s.includes('곧 도착') ? 1 : null;
}

const str = (v: unknown) => (v === '' || v == null || v === ' ' ? null : String(v));

export function parseSeoulArrivals(json: unknown): Arrival[] | null {
  const code = (json as any)?.msgHeader?.headerCd;
  if (code === '4') return []; // 결과 없음
  if (code !== '0') return null;
  const list = (json as any).msgBody?.itemList ?? [];
  return (Array.isArray(list) ? list : [list]).map((r: any): Arrival => {
    const loc1 = stops(r.arrmsg1), loc2 = stops(r.arrmsg2);
    return {
      routeId: Number(r.busRouteId), routeName: String(r.rtNm), routeDestName: String(r.adirection ?? ''), staOrder: Number(r.staOrd),
      locationNo1: loc1, predictTimeSec1: loc1 === null ? null : Number(r.traTime1), remainSeatCnt1: null, plateNo1: str(r.plainNo1), last1: r.isLast1 === '1',
      locationNo2: loc2, predictTimeSec2: loc2 === null ? null : Number(r.traTime2), remainSeatCnt2: null, plateNo2: str(r.plainNo2), last2: r.isLast2 === '1',
      ...(r.stId != null && { stationId: String(r.stId) }),
    };
  });
}

/** arsId = 5-digit stop number (stored as stations.mobile_no). null = API failed; retry next round. */
export async function fetchSeoulArrivals(arsId: string, serviceKey: string, hedgeMs?: number): Promise<Arrival[] | null> {
  // serviceKey is already URL-encoded: append raw.
  const url = `${BASE}/stationinfo/getStationByUid?serviceKey=${serviceKey}&arsId=${encodeURIComponent(arsId)}&resultType=json`;
  let text = '';
  try {
    const r = await fetchHedged(url, { hedgeMs });
    text = await r.text();
    const parsed = parseSeoulArrivals(JSON.parse(text));
    if (!parsed) console.error('seoul arrivals error', r.status, text.slice(0, 200));
    return parsed;
  } catch (e) {
    console.error('seoul arrivals failed', (e as Error).message, text.slice(0, 200));
    return null;
  }
}

/** One route's items at my stop: the one at my stop order, else the first (a looping route passes some stops twice). */
export function routeItemsAt(items: Arrival[], stationId: string, staOrder: number | null): Arrival[] {
  const at = items.filter(a => a.stationId === stationId);
  const mine = at.filter(a => a.staOrder === staOrder);
  return mine.length ? mine : at.slice(0, 1);
}

/** A Seoul stop's arrivals from its alerts' route-wide copies (a routine's extra routes too, each at its own stop order); null
 *  when any route failed or doesn't list the stop — the Worker then asks the stop itself. */
export function stationFromRoutes(items: { row: AlertRow; staOrder: number }[], stationId: string, routeData: Map<number, Arrival[] | null>): Arrival[] | null {
  const at = new Map<number, number>(); // route → this stop's order on it
  for (const i of items) for (const r of routesOf(i.row)) if (!at.has(r.routeId)) at.set(r.routeId, r.staOrder ?? i.staOrder);
  const parts = [...at].map(([id, order]) => routeItemsAt(routeData.get(id) ?? [], stationId, order || null));
  return parts.every(p => p.length) ? parts.flat() : null;
}

/** Buses on the route from the same route-wide response: each stop names its next two buses (plate, current stop order). */
export function parseSeoulRoutePositions(json: unknown): BusPos[] {
  const list = (json as any)?.msgHeader?.headerCd === '0' ? (json as any).msgBody?.itemList ?? [] : [];
  const out = new Map<string, BusPos>();
  for (const r of Array.isArray(list) ? list : [list]) {
    for (const n of [1, 2]) {
      const plate = str(r[`plainNo${n}`]), seq = Number(r[`sectOrd${n}`]);
      if (!plate || !(seq > 0)) continue;
      if ((out.get(plate)?.seq ?? 0) < seq) out.set(plate, { plate, seq, at: false, seats: null, crowd: null, low: r[`busType${n}`] === '1' });
    }
  }
  return [...out.values()];
}

/** Every stop of one route in one call (counter seoul_route_arrival, ~500,000/day): arrivals and bus positions. null = failed. */
export async function fetchSeoulRouteArrivals(busRouteId: string, serviceKey: string): Promise<{ data: Arrival[]; buses: BusPos[] } | null> {
  const url = `${BASE}/arrive/getArrInfoByRouteAll?serviceKey=${serviceKey}&busRouteId=${encodeURIComponent(busRouteId)}&resultType=json`;
  let text = '';
  try {
    const r = await fetchHedged(url, {});
    text = await r.text();
    const json = JSON.parse(text);
    const data = parseSeoulArrivals(json);
    if (!data) { console.error('seoul route arrivals error', r.status, text.slice(0, 200)); return null; }
    return { data, buses: parseSeoulRoutePositions(json) };
  } catch (e) {
    console.error('seoul route arrivals failed', (e as Error).message, text.slice(0, 200));
    return null;
  }
}

/** The shared 20 s CDN copy of a route's arrivals (app/api/routes/[routeId]/[kind]): screens and the alert Worker read the same one. */
export const routeArrivalsUrl = (app: string, routeId: string) => `${app}/api/routes/${routeId}/arrivals`;
