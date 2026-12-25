// "버스 위치 보기": route stops, route shape and live bus positions. Gyeonggi routes from GBIS, Seoul routes from
// ws.bus.go.kr (GBIS relays Seoul buses late and with gaps: seen frozen for minutes, a bus 5 stops away missing).
// Both use the same station ids and stop order. fetch only (no Node APIs).

import { fetchHedged } from './http.ts';

const BASE = 'https://apis.data.go.kr/6410000';
const SEOUL = 'http://ws.bus.go.kr/api/rest';
// 일반형 시내/농어촌/시외/공항 and 마을버스 report no seat count (0 or -1). Same set as lib/gbis.ts.
const STANDING = new Set([13, 23, 30, 43, 53]);

export type RouteStop = { seq: number; id: string; name: string; x: number; y: number };
/** at = standing at stop `seq`; otherwise it left `seq` and is on its way to the next stop. Seoul adds how far along (frac, 0~1)
 * and real GPS; Gyeonggi has neither. */
export type BusPos = { plate: string; seq: number; at: boolean; seats: number | null; crowd: number | null; low: boolean;
  frac?: number; gps?: { x: number; y: number }; veh?: string }; // veh: Seoul vehId, for getBusPosByVehId (bus ride alerts)

/** Seoul route ids start with 1, Gyeonggi with 2 (and the 12 digits of a new city, lib/region.ts isDaejeonId). */
export const isSeoulRoute = (routeId: string) => routeId.startsWith('1');

const list = (json: unknown, key: string): any[] | null | undefined => {
  const res = (json as any)?.response;
  const code = res?.msgHeader?.resultCode;
  if (code === 4) return undefined; // 결과 없음
  if (code !== 0) return null;
  const raw = res.msgBody?.[key];
  return raw == null ? [] : [raw].flat();
};

/** [] = GBIS doesn't know this route (Seoul-only routes); null = API failed. */
export function parseRouteStops(json: unknown): RouteStop[] | null {
  const l = list(json, 'busRouteStationList');
  if (l === undefined) return [];
  if (!l) return null;
  return l.map(s => ({ seq: Number(s.stationSeq), id: String(s.stationId), name: String(s.stationName), x: Number(s.x), y: Number(s.y) }));
}

/** [] = no bus running right now; null = API failed. */
export function parseBusPositions(json: unknown): BusPos[] | null {
  const l = list(json, 'busLocationList');
  if (l === undefined) return [];
  if (!l) return null;
  return l.map(b => {
    const seats = Number(b.remainSeatCnt);
    return {
      plate: String(b.plateNo), seq: Number(b.stationSeq), at: Number(b.stateCd) === 1,
      seats: STANDING.has(Number(b.routeTypeCd)) || !(seats >= 0) ? null : seats,
      crowd: Number(b.crowded) > 0 ? Number(b.crowded) : null, // 1 여유 · 2 보통 · 3 혼잡 · 4 매우혼잡, 0 = 정보 없음
      low: Number(b.lowPlate) === 1,
    };
  });
}

/** Route shape as a flat [x, y, x, y, ...] (about 1,000 points, ~15KB). */
export function parseRouteLine(json: unknown): number[] | null {
  const l = list(json, 'busRouteLineList');
  if (!l) return null;
  const r = (v: unknown) => Math.round(Number(v) * 1e5) / 1e5;
  return l.flatMap(p => [r(p.x), r(p.y)]);
}

/** GBIS seats and crowding onto buses from another source (TAGO), matched by plate. */
export function withSeats(buses: BusPos[], seats: BusPos[]): BusPos[] {
  const by = new Map(seats.map(b => [b.plate, b]));
  return buses.map(b => { const s = by.get(b.plate); return s ? { ...b, seats: s.seats, crowd: s.crowd } : b; });
}

/** My stop's position on the route. The arrival's stop order wins; circular routes can pass the same stop twice. */
export function findMySeq(stops: RouteStop[], stationId: string, staOrder: number | null): number | null {
  const mine = stops.filter(s => s.id === stationId);
  if (!mine.length) return null;
  return mine.reduce((best, s) => (Math.abs(s.seq - (staOrder ?? 0)) < Math.abs(best.seq - (staOrder ?? 0)) ? s : best)).seq;
}

/** Buses still coming to my stop (stop numbers only grow along a trip), nearest first. left = stops to go. */
export function approaching(buses: BusPos[], mySeq: number): (BusPos & { left: number })[] {
  return buses.filter(b => b.seq < mySeq || (b.seq === mySeq && b.at))
    .map(b => ({ ...b, left: mySeq - b.seq }))
    .sort((a, b) => a.left - b.left || Number(b.at) - Number(a.at));
}

const BEFORE = 12, MAX_BEFORE = 30, AFTER = 10;

/** The stops to draw: 12 before mine (more, up to 30, when the chosen bus is farther), mine, and 10 after it (where the bus goes).
 *  more/moreAfter: stops the user added with 더 보기 (2026-11-29, user: 조금씩 더 보여 주고 종점까지). */
export function stopWindow(stops: RouteStop[], mySeq: number, busSeq?: number, more = 0, moreAfter = 0): RouteStop[] {
  const from = Math.max(mySeq - MAX_BEFORE, Math.min(mySeq - BEFORE, busSeq ?? Infinity)) - more;
  return stops.filter(s => s.seq >= from && s.seq <= mySeq + AFTER + moreAfter);
}

// Seoul: headerCd '0' ok, '4' 결과 없음; every field is a string.
const seoulList = (json: unknown): any[] | null | undefined => {
  const code = (json as any)?.msgHeader?.headerCd;
  if (code === '4') return undefined;
  if (code !== '0') return null;
  const raw = (json as any).msgBody?.itemList;
  return raw == null ? [] : [raw].flat();
};

/** [] = Seoul doesn't know this route; null = API failed. */
export function parseSeoulStops(json: unknown): RouteStop[] | null {
  const l = seoulList(json);
  if (l === undefined) return [];
  if (!l) return null;
  return l.map(s => ({ seq: Number(s.seq), id: String(s.station), name: String(s.stationNm), x: Number(s.gpsX), y: Number(s.gpsY) }));
}

export function parseSeoulPositions(json: unknown): BusPos[] | null {
  const l = seoulList(json);
  if (l === undefined) return [];
  if (!l) return null;
  return l.map(b => {
    const full = Number(b.fullSectDist), c = Number(b.congetion); // 0 정보 없음 · 3 여유 · 4 보통 · 5 혼잡 · 6 매우혼잡
    return {
      plate: String(b.plainNo), seq: Number(b.sectOrd), at: b.stopFlag === '1', seats: null, crowd: c >= 3 ? c - 2 : null,
      low: b.busType === '1', frac: full > 0 ? Math.min(1, Math.round((Number(b.sectDist) / full) * 100) / 100) : 0,
      gps: { x: Number(b.gpsX), y: Number(b.gpsY) }, ...(b.vehId && { veh: String(b.vehId) }),
    };
  });
}

/** getBusPosByVehId: one Seoul bus. stOrd is getBusPosByRtid's sectOrd (checked 2026-11-24). [] = not running now; null = failed. */
export function parseSeoulVehicle(json: unknown): BusPos[] | null {
  const l = seoulList(json);
  if (l === undefined) return [];
  if (!l) return null;
  return l.map(b => {
    const c = Number(b.congetion);
    return { plate: String(b.plainNo), seq: Number(b.stOrd), at: b.stopFlag === '1', seats: null, crowd: c >= 3 ? c - 2 : null,
      low: b.busType === '1', veh: String(b.vehId), ...(Number(b.tmX) > 0 && { gps: { x: Number(b.tmX), y: Number(b.tmY) } }) };
  });
}

export function parseSeoulLine(json: unknown): number[] | null {
  const l = seoulList(json);
  if (!l) return null;
  const r = (v: unknown) => Math.round(Number(v) * 1e5) / 1e5;
  return l.flatMap(p => [r(p.gpsX), r(p.gpsY)]);
}

// serviceKey is already URL-encoded: append raw. Hedged: screens only (lib/http.ts).
const get = async (path: string, key: string, routeId: string) =>
  (await fetchHedged(`${BASE}/${path}?serviceKey=${key}&routeId=${routeId}&format=json`, { hedgeMs: 2500 })).json();
const getSeoul = async (path: string, key: string, routeId: string) =>
  (await fetchHedged(`${SEOUL}/${path}?serviceKey=${key}&busRouteId=${routeId}&resultType=json`, { hedgeMs: 2500 })).json();
const safe = async <T,>(p: () => Promise<T | null>, what: string): Promise<T | null> => {
  try { return await p(); } catch (e) { console.error(what, (e as Error).message); return null; }
};

export const fetchRouteStops = (routeId: string, key: string) => safe(async () => isSeoulRoute(routeId)
  ? parseSeoulStops(await getSeoul('busRouteInfo/getStaionByRoute', key, routeId))
  : parseRouteStops(await get('busrouteservice/v2/getBusRouteStationListv2', key, routeId)), 'route stops failed');
export const fetchRouteLine = (routeId: string, key: string) => safe(async () => isSeoulRoute(routeId)
  ? parseSeoulLine(await getSeoul('busRouteInfo/getRoutePath', key, routeId))
  : parseRouteLine(await get('busrouteservice/v2/getBusRouteLineListv2', key, routeId)), 'route line failed');
/** One Seoul bus by vehId (counter seoul_bus_veh): the bus ride Worker, for a route only one person is riding. Not hedged. */
export const fetchSeoulVehicle = (vehId: string, key: string) => safe(async () =>
  parseSeoulVehicle(await (await fetchHedged(`${SEOUL}/buspos/getBusPosByVehId?serviceKey=${key}&vehId=${encodeURIComponent(vehId)}&resultType=json`, {})).json()),
  'seoul vehicle failed');
export const fetchBusPositions = (routeId: string, key: string) => safe(async () => isSeoulRoute(routeId)
  ? parseSeoulPositions(await getSeoul('buspos/getBusPosByRtid', key, routeId))
  : parseBusPositions(await get('buslocationservice/v2/getBusLocationListv2', key, routeId)), 'bus positions failed');
