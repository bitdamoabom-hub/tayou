// 대전광역시 bus API (data.go.kr 15157920 도착, 15157881 위치): XML, 1,000,000 calls a day but few per second (number not published).
// Ids here are ours (lib/region.ts). fetch only, Worker-safe.
import { nightTime, NO_BUS, type Arrival } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { fetchHedged } from './http.ts';
import { djId, djSrc } from './region.ts';
import type { RouteAt } from './stop-arrivals.ts';

const BASE = 'https://apis.data.go.kr/6300000';
const WAITING = '07'; // MSG_TP: at the depot or resting at the turning point, 2026-12-04. 03 running, 06 one stop away

type Item = Record<string, string>;
/** The itemList rows; [] = 결과 없음, null = an error or not an answer. */
function items(xml: string): Item[] | null {
  const code = /<headerCd>(\d+)<\/headerCd>/.exec(xml)?.[1];
  if (code === '4') return [];
  if (code !== '0') return null;
  return [...xml.matchAll(/<itemList>(.*?)<\/itemList>/gs)].map(m => Object.fromEntries([...m[1].matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(f => [f[1], f[2].trim()])));
}

/** One row per bus (nearly always only the next one of a route) → one Arrival per route. EXTIME_SEC counts from INFO_OFFER_TM, up to
 *  1½ minutes ago. The city gives no stop order: here = the routes at this stop (0 without them). One that passes it twice has a row for each
 *  pass, told apart by the end its bus is heading for (24 of 24 rows with a bus, 2026-12-25), also for a pass without a bus: the other's isn't mine. */
export function parseDjArrivals(xml: string, now: number, here: RouteAt[] = []): Arrival[] | null {
  const rows = items(xml);
  if (!rows) return null;
  const byPass = new Map<string, { r: Item; sec: number | null; order: number }[]>();
  for (const r of rows) {
    if (r.MSG_TP === WAITING || !r.STATUS_POS) continue;
    const ago = (now - Date.parse(`${(r.INFO_OFFER_TM ?? '').replace(' ', 'T')}+09:00`)) / 1000;
    const sec = r.EXTIME_SEC ? Math.max(0, Math.round(Number(r.EXTIME_SEC) - (ago > 0 ? ago : 0))) : null;
    const at = here.find(h => h.routeId === djId(r.ROUTE_CD)), order = at ? (r.DESTINATION === at.back ? at.last : at.seq) : 0, k = `${r.ROUTE_CD}:${order}`;
    byPass.set(k, [...(byPass.get(k) ?? []), { r, sec, order }]);
  }
  const got = [...byPass.values()].map(buses => {
    const [a, b] = buses.sort((x, y) => Number(x.r.STATUS_POS) - Number(y.r.STATUS_POS));
    return {
      routeId: djId(a.r.ROUTE_CD), routeName: a.r.ROUTE_NO, routeDestName: a.r.DESTINATION ?? '', staOrder: a.order,
      locationNo1: Number(a.r.STATUS_POS), predictTimeSec1: a.sec, remainSeatCnt1: null, plateNo1: a.r.CAR_REG_NO || null,
      locationNo2: b ? Number(b.r.STATUS_POS) : null, predictTimeSec2: b?.sec ?? null, remainSeatCnt2: null, plateNo2: b?.r.CAR_REG_NO || null,
    };
  });
  const none = here.filter(h => h.last !== h.seq).flatMap(h => [h.seq, h.last].filter(o => !got.some(a => a.routeId === h.routeId && a.staOrder === o))
    .map(staOrder => ({ ...NO_BUS, routeId: h.routeId, routeName: '', routeDestName: '', staOrder })));
  return [...got, ...none];
}

/** Buses on a route: the stop each is at or just left (no order in the answer, so it is looked up in the route's stops, given in order) and GPS.
 *  At a stop the route passes twice DIR tells: 0 on the way out, 1 on the way back. */
export function parseDjPositions(xml: string, stops: { seq: number; id: string }[]): BusPos[] | null {
  const first = new Map([...stops].reverse().map(s => [s.id, s.seq])), last = new Map(stops.map(s => [s.id, s.seq]));
  return items(xml)?.flatMap(b => {
    const at = (b.DIR === '1' ? last : first).get(String(djId(b.BUS_NODE_ID)));
    return b.PLATE_NO && at !== undefined ? [{ plate: b.PLATE_NO, seq: at, at: false, seats: null, crowd: null, low: false,
      ...(Number(b.GPS_LONG) > 0 && { gps: { x: Number(b.GPS_LONG), y: Number(b.GPS_LATI) } }) }] : [];
  }) ?? null;
}

const LATE_MIN = 10;
/** 막차: the route's last departure (last_tm, HHMM) has left and no other bus is still on its way to the stop. The city's LAST_CAT doesn't
 *  tell: 2026-12-04 it was 3 on 47-1's last bus and 2 on 71-1 with a departure left. For LATE_MIN after that time only a bus in the first
 *  tenth of the route counts: the last one may leave late, and the list shows it minutes after it left.
 *  shortcut: last_tm is the first stop's; a route whose last bus starts at the far end later needs that end's time too. */
export function djIsLast(bus: { plate: string | null; seq: number; staOrder: number }, positions: BusPos[], route: { lastTm: string; stops: number }, nowTime: string): boolean {
  const min = (t: string) => { const [h, m] = nightTime(t).split(':'); return Number(h) * 60 + Number(m); };
  const since = min(nowTime) - min(`${route.lastTm.slice(0, 2)}:${route.lastTm.slice(2)}`);
  if (!bus.plate || !(since >= 0) || positions.some(p => p.plate !== bus.plate && p.seq < bus.staOrder)) return false;
  return bus.seq <= route.stops / 10 || (since >= LATE_MIN && positions.some(p => p.plate === bus.plate));
}

// Over the per-second limit it answers 429 and keeps refusing while asked: this instance leaves it alone for a minute (TAGO stands in).
const REST_MS = 60_000;
let restUntil = 0;

async function get<T>(path: string, key: string, hedgeMs: number | undefined, parse: (xml: string) => T | null | Promise<T | null>): Promise<T | null> {
  if (Date.now() < restUntil) return null;
  let text = '';
  try {
    const r = await fetchHedged(`${BASE}/${path.replace('?', `?serviceKey=${key}&`)}`, { hedgeMs }); // key already URL-encoded: append raw
    text = await r.text();
    if (r.status === 429) restUntil = Date.now() + REST_MS;
    const got = r.ok ? await parse(text) : null;
    if (got) return got;
    console.error('daejeon error', path, r.status, text.slice(0, 200));
  } catch (e) { console.error('daejeon failed', path, (e as Error).message); }
  return null;
}

/** Counter dj_arrival. here = the routes at the stop, read at the same time. hedgeMs: screens only (lib/http.ts). null = failed or resting. */
export const fetchDjArrivals = (stationId: number | string, key: string, here: Promise<RouteAt[]>, hedgeMs?: number): Promise<Arrival[] | null> =>
  get(`arrive/getArrInfoByStopID?BusStopID=${djSrc(stationId)}`, key, hedgeMs, async x => { const at = Date.now(); return parseDjArrivals(x, at, await here); });
/** Counter dj_location. */
export const fetchDjPositions = (routeId: string, stops: { seq: number; id: string }[], key: string): Promise<BusPos[] | null> =>
  get(`busposinfo/getBusPosByRtid?busRouteId=${djSrc(routeId)}`, key, 2500, x => parseDjPositions(x, stops));
