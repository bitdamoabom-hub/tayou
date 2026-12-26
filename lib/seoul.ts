// 서울 버스정보(ws.bus.go.kr) API. fetch only, so the Worker can use it too.
import { daySec, HOP_SEC, routesOf, type AlertRow, type Arrival } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { fetchHedged } from './http.ts';

const BASE = 'http://ws.bus.go.kr/api/rest';

/** Stops away from arrmsg: "6분후[2번째 전]" → 2, "곧 도착" and [0번째 전] → 1, "운행종료"/"출발대기" → null. */
function stops(msg: unknown): number | null {
  const s = String(msg ?? '');
  const m = s.match(/\[(\d+)번째 전\]/);
  if (m) return Math.max(1, Number(m[1]));
  return s.includes('곧 도착') ? 1 : null;
}

const str = (v: unknown) => (v === '' || v == null || v === ' ' ? null : String(v));

export function parseSeoulArrivals(json: unknown): Arrival[] | null {
  const code = (json as any)?.msgHeader?.headerCd;
  if (code === '4') return []; // 결과 없음
  if (code !== '0') return null;
  const list = (json as any).msgBody?.itemList ?? [];
  return (Array.isArray(list) ? list : [list]).map((r: any): Arrival => {
    const loc1 = stops(r.arrmsg1), loc2 = stops(r.arrmsg2), turning = r.arrmsg1 === '회차대기';
    const veh1 = (loc1 !== null || turning) && Number(r.vehId1) > 0 && String(r.vehId1), veh2 = (loc2 !== null || turning) && Number(r.vehId2) > 0 && String(r.vehId2);
    // The bus standing at the first stop, once it has one: 출발대기, in getStationByUid "[차고지출발] ". Its traTime is the ride from there.
    const n = ([1, 2] as const).find(n => /^(출발대기|\[차고지출발\]\s*)$/.test(String(r[`arrmsg${n}`])) && Number(r[`vehId${n}`]) > 0);
    // The last bus today: at this stop ("20261225230300"), in getStationByUid at the first stop ("2250").
    const last = String(r.lastTm ?? '').trim(), lastAt = /^\d{14}$/.test(last) ? daySec(last.slice(8, 12)) : /^\d{4}$/.test(last) ? daySec(last) + (Number(r.staOrd) - 1) * HOP_SEC : null;
    const stId = str(r.stId)?.trim();
    return {
      routeId: Number(r.busRouteId), routeName: String(r.rtNm), routeDestName: String(r.adirection ?? ''), staOrder: Number(r.staOrd),
      locationNo1: loc1, predictTimeSec1: loc1 === null ? null : Number(r.traTime1), remainSeatCnt1: null, plateNo1: str(r.plainNo1), last1: r.isLast1 === '1',
      locationNo2: loc2, predictTimeSec2: loc2 === null ? null : Number(r.traTime2), remainSeatCnt2: null, plateNo2: str(r.plainNo2), last2: r.isLast2 === '1',
      ...(veh1 && { veh1 }), ...(veh2 && { veh2 }), ...(turning && { turning }), ...(lastAt !== null && { lastAt }),
      ...(n && { more: [{ loc: Number(r.staOrd) - 1, sec: Number(r[`traTime${n}`]) || null, seat: null, plate: str(r[`plainNo${n}`]), veh: String(r[`vehId${n}`]), last: r[`isLast${n}`] === '1', waiting: true }] }),
      ...(stId && { stationId: stId }),
      nowName1: loc1 === null ? null : str(r.stationNm1), nowName2: loc2 === null ? null : str(r.stationNm2),
      ...(loc1 !== null && String(r.arrmsg1).includes('[우회]') && { detour: true }),
      ...(r.arrmsg1 === '운행종료' && { ended: /^\d{4}$/.test(String(r.firstTm ?? '').trim()) ? String(r.firstTm).trim() : null }),
    };
  });
}

/** Keep only rows for this stop: Seoul's getStationByUid looks up by 5-digit arsId, which collides across Seoul and Gyeonggi
 *  border stops (e.g. 21028 = 관악구 사당역 121001314 and 과천 화훼단지 220000016). */
export function atStation(items: Arrival[], stationId: string | number): Arrival[] {
  const want = String(stationId);
  return items.filter(a => !a.stationId || a.stationId === want);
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

/** One stop and one route (getArrInfoByRoute, counter seoul_route_stop): the same data as the route-wide call. null = failed. */
export async function fetchSeoulRouteStopArrivals(stId: string, busRouteId: number, ord: number, serviceKey: string): Promise<Arrival[] | null> {
  const url = `${BASE}/arrive/getArrInfoByRoute?serviceKey=${serviceKey}&stId=${encodeURIComponent(stId)}&busRouteId=${busRouteId}&ord=${ord}&resultType=json`;
  let text = '';
  try {
    const r = await fetchHedged(url, {});
    text = await r.text();
    const parsed = parseSeoulArrivals(JSON.parse(text));
    if (!parsed) console.error('seoul route-stop arrivals error', r.status, text.slice(0, 200));
    return parsed;
  } catch (e) {
    console.error('seoul route-stop arrivals failed', (e as Error).message, text.slice(0, 200));
    return null;
  }
}

/** A route watched at this many due Seoul stops in one Worker round is cheaper as one route-wide copy. */
export const BUSY_ROUTE_STOPS = 2; // a route copy (50,000/day) answers two due stops for one call (spec 2026-11-25-seoul-bus-50k)
export type SeoulPick = 'route' | 'pair' | 'station';
/** Which Seoul API each due stop uses (spec 2026-11-24-seoul-bus-api-split): all its routes busy → their route copies; one route
 *  with a stop order → getArrInfoByRoute; otherwise the stop's own call (getStationByUid, every route at once). */
export function planSeoulStops(stops: Map<string, { routeId: number; ord: number }[]>): { pick: Map<string, SeoulPick>; busy: number[] } {
  const count = new Map<number, number>();
  for (const rs of stops.values()) for (const id of new Set(rs.map(r => r.routeId))) count.set(id, (count.get(id) ?? 0) + 1);
  const busy = [...count].filter(([, n]) => n >= BUSY_ROUTE_STOPS).map(([id]) => id);
  const pick = new Map<string, SeoulPick>();
  for (const [k, rs] of stops) {
    pick.set(k, rs.length && rs.every(r => busy.includes(r.routeId)) ? 'route' : rs.length === 1 && rs[0].ord > 0 ? 'pair' : 'station');
  }
  return { pick, busy };
}

/** One route's rows at my stop, as the stop's own call has them: two when the route passes it twice. */
export const routeItemsAt = (items: Arrival[], stationId: string | number) => items.filter(a => a.stationId === String(stationId));

/** The routes watched at a stop, each pass of one once. */
export function watchedAt(items: { row: AlertRow; staOrder: number }[]): { routeId: number; ord: number }[] {
  const all = items.flatMap(i => routesOf(i.row).map(r => ({ routeId: r.routeId, ord: r.staOrder ?? i.staOrder })));
  return [...new Map(all.map(w => [`${w.routeId}:${w.ord}`, w])).values()];
}

/** A Seoul stop's arrivals from its alerts' route-wide copies (a routine's extra routes too); null when any route failed or doesn't
 *  list the stop — the Worker then asks the stop itself. */
export function stationFromRoutes(items: { row: AlertRow; staOrder: number }[], stationId: string, routeData: Map<number, Arrival[] | null>): Arrival[] | null {
  const parts = [...new Set(watchedAt(items).map(w => w.routeId))].map(id => routeItemsAt(routeData.get(id) ?? [], stationId));
  return parts.every(p => p.length) ? parts.flat() : null;
}

/** Buses on the route from the same route-wide response: each stop names its next two buses (plate, current stop order). */
export function parseSeoulRoutePositions(json: unknown): BusPos[] {
  const list = (json as any)?.msgHeader?.headerCd === '0' ? (json as any).msgBody?.itemList ?? [] : [];
  const out = new Map<string, BusPos>();
  for (const r of Array.isArray(list) ? list : [list]) {
    for (const n of [1, 2]) {
      const plate = str(r[`plainNo${n}`]), seq = Number(r[`sectOrd${n}`]) - 1; // sectOrd = the stop the bus is heading for
      if (!plate || !(seq > 0)) continue;
      const veh = str(r[`vehId${n}`]);
      if ((out.get(plate)?.seq ?? 0) < seq) out.set(plate, { plate, seq, at: false, seats: null, crowd: null, low: r[`busType${n}`] === '1', ...(veh && { veh }) });
    }
  }
  return [...out.values()];
}

/** Every stop of one route in one call (counter seoul_route_arrival, 50,000/day): arrivals and bus positions. null = failed. */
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
