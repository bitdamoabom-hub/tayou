// 경기도 버스정보(GBIS) API. Runs in Next.js route handlers and the Worker (fetch only, no Node APIs).
import type { Arrival } from './alert-logic.ts';
import { fetchHedged } from './http.ts';

const BASE = 'https://apis.data.go.kr/6410000';

// GBIS sends "" for missing values; keep 0 as 0.
const num = (v: unknown) => (v === '' || v == null ? null : Number(v));
const str = (v: unknown) => (v === '' || v == null ? null : String(v));
// 일반형 시내/농어촌/시외/공항 and 마을버스 have no seat count: GBIS sends 0 or -1, which would read as "full".
const STANDING = new Set([13, 23, 30, 43, 53]);

export function parseArrivals(json: unknown): Arrival[] | null {
  const res = (json as any)?.response;
  const code = res?.msgHeader?.resultCode;
  if (code === 4) return []; // 결과 없음: no buses at this stop right now
  if (code !== 0) return null;
  const raw = res.msgBody?.busArrivalList ?? res.msgBody?.busArrivalItem ?? []; // Item: the one-route function
  return (Array.isArray(raw) ? raw : [raw]).map((r: any): Arrival => {
    const seat = (v: unknown) => (STANDING.has(Number(r.routeTypeCd)) ? null : num(v));
    return {
      routeId: Number(r.routeId), routeName: String(r.routeName), routeDestName: String(r.routeDestName ?? ''),
      staOrder: Number(r.staOrder),
      locationNo1: num(r.locationNo1), predictTimeSec1: num(r.predictTimeSec1), remainSeatCnt1: seat(r.remainSeatCnt1), plateNo1: str(r.plateNo1),
      locationNo2: num(r.locationNo2), predictTimeSec2: num(r.predictTimeSec2), remainSeatCnt2: seat(r.remainSeatCnt2), plateNo2: str(r.plateNo2),
      turnSeq: num(r.turnSeq), nowName1: str(r.stationNm1), nowName2: str(r.stationNm2), // stationNm = where the bus is now
    };
  });
}

/** 경기도_버스노선 조회: the route's last departure from each end ('HH:MM'), for 막차 alerts. null = API failed. */
export async function fetchRouteLast(routeId: number, serviceKey: string): Promise<{ up: string | null; down: string | null } | null> {
  const url = `${BASE}/busrouteservice/v2/getBusRouteInfoItemv2?serviceKey=${serviceKey}&routeId=${routeId}&format=json`;
  try {
    const res = (await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json())?.response;
    if (res?.msgHeader?.resultCode !== 0) return null;
    const i = res.msgBody?.busRouteInfoItem;
    return { up: str(i?.upLastTime), down: str(i?.downLastTime) };
  } catch (e) {
    console.error('gbis route failed', routeId, (e as Error).message);
    return null;
  }
}

/** Every route at the stop (10,000/day). null = the API failed (network, quota, error code); callers retry on the next round. */
export const fetchArrivals = (stationId: number, serviceKey: string, hedgeMs?: number) =>
  arrivalsFrom(`getBusArrivalListv2?stationId=${stationId}`, serviceKey, hedgeMs);
/** One route at the stop, from its own 10,000/day (counter gbis_route_stop): the same row as the list's, there without a bus too. ord only
 *  picks the way of a route that passes twice; a wrong one still answers (2026-12-26). */
export const fetchRouteStopArrivals = (stationId: number, routeId: number, ord: number, serviceKey: string) =>
  arrivalsFrom(`getBusArrivalItemv2?stationId=${stationId}&routeId=${routeId}&staOrder=${ord}`, serviceKey);

async function arrivalsFrom(call: string, serviceKey: string, hedgeMs?: number): Promise<Arrival[] | null> {
  // serviceKey is the already-URL-encoded key: append it raw, never through URLSearchParams.
  const url = `${BASE}/busarrivalservice/v2/${call}&serviceKey=${serviceKey}&format=json`;
  let text = '';
  try {
    const r = await fetchHedged(url, { hedgeMs });
    text = await r.text();
    const parsed = parseArrivals(JSON.parse(text));
    if (!parsed) console.error('gbis arrivals error', r.status, text.slice(0, 200));
    return parsed;
  } catch (e) {
    console.error('gbis arrivals failed', (e as Error).message, text.slice(0, 200));
    return null;
  }
}
