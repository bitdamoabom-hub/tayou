// 버스 하차 알림: the bus I'm on (by plate, from the route's position feed), one push near my stop. The subway's lib/subway-ride.ts
// for buses. Plan: docs/superpowers/plans/2026-11-19-alerts-hub-and-bus-ride.md §3. Pure.
import { isSeoulRoute, type BusPos, type RouteStop } from './bus-position.ts';
import { distM, type LatLng } from './geo.ts';
import { tFor, type Lang } from './i18n/index.ts';

export type BusRideRow = { routeName: string; plate: string; destSeq: number; destName: string; before: 0 | 1 | 2; seenAt: number; expiresAt: number; destAt?: LatLng | null };
export type BusRideInput = { routeId: string; routeName: string; boardSeq: number; destSeq: number; before: 0 | 1 | 2; plate: string | null };

const LOST_MS = 10 * 60_000; // a Seoul bus just out of the depot can drop out of the feed for a round or two

/** How far past my stop a known plate may already be: 탔어요 tapped after the bus left (방금 떠난 버스, the alert push). */
export const LATE_STOPS = 3;

/** The bus I just got on: the given plate from a stop before mine to LATE_STOPS past it, else the bus nearest my stop (±1). */
export function pickBoardedBus(buses: BusPos[], boardSeq: number, plate?: string | null): BusPos | null {
  if (plate) return buses.find(b => b.plate === plate && b.seq >= boardSeq - 1 && b.seq <= boardSeq + LATE_STOPS) ?? null;
  const near = buses.filter(b => Math.abs(b.seq - boardSeq) <= 1);
  // same stop first; then the one still coming (I may tap as it pulls in) over the one already gone
  const rank = (b: BusPos) => (b.seq === boardSeq ? 0 : b.seq < boardSeq ? 1 : 2);
  return near.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Stops until my stop: 0 = at it (TAGO never says "at": its seq is the stop the bus is at or just left), 1 = it's the next stop.
 *  Negative = gone past. */
const stopsLeft = (r: BusRideRow, b: BusPos) => r.destSeq - b.seq;

/** Seoul's GPS moves all the time but is ~17 s old when read. Metres from my stop that ring, by stops to go: about 50 s before the doors
 *  open (recorded 2026-12-25; two only for very short hops). */
const NEAR_M: Record<number, number> = { 1: 600, 2: 300 };

/** One Worker round for a ride. A bus past the destination still notifies: it slipped between two rounds. Waiting for "at my stop" rang
 *  after the doors opened, every time: 도착할 때 rings just before. */
export function busRideDecision(r: BusRideRow, b: BusPos | undefined, now: number): 'notify' | 'lost' | 'expire' | 'wait' {
  if (now > r.expiresAt) return 'expire';
  if (!b) return now - r.seenAt > LOST_MS ? 'lost' : 'wait';
  const n = stopsLeft(r, b);
  // Seoul (veh): how far it is. Elsewhere the position only changes at stops, so the stop before mine is the last news.
  if (b.veh && b.gps && r.destAt) return n <= r.before || distM({ lng: b.gps.x, lat: b.gps.y }, r.destAt) <= (NEAR_M[n] ?? -1) ? 'notify' : 'wait';
  return n <= Math.max(1, r.before) ? 'notify' : 'wait';
}

export function busRideMessage(r: BusRideRow, b: BusPos | undefined, lang: Lang = 'ko'): string {
  const t = tFor(lang), dest = r.destName; // stop names have no translations
  if (!b) return t('push.bride.lost', { dest });
  const n = stopsLeft(r, b);
  if (n < 0) return t('push.bride.past', { dest: lang === 'ko' ? dest + josa(dest) : dest });
  if (n === 0) return t('push.bride.now', { dest });
  return n === 1 ? t('push.bride.next', { dest, route: r.routeName }) : t('push.bride.n', { n, dest, route: r.routeName });
}

/** 을/를 by the last syllable's final consonant (non-Hangul: 를). */
export const josa = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '을' : '를'; };

const seq = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1000;

/** The POST /api/bus/rides body. */
export function parseBusRideInput(b: any, lang: Lang = 'ko'): { ok: true; value: BusRideInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  const bad = { ok: false as const, error: tr('err.bad') };
  if (!b || typeof b !== 'object' || typeof b.routeId !== 'string' || !/^\d{6,12}$/.test(b.routeId)) return bad;
  if (typeof b.routeName !== 'string' || !b.routeName.trim() || b.routeName.length > 20) return bad;
  if (!seq(b.boardSeq) || !seq(b.destSeq) || b.destSeq <= b.boardSeq || ![0, 1, 2].includes(b.before)) return bad;
  if (b.plate != null && (typeof b.plate !== 'string' || !b.plate || b.plate.length > 20)) return bad;
  const { routeId, routeName, boardSeq, destSeq, before } = b;
  return { ok: true, value: { routeId, routeName, boardSeq, destSeq, before, plate: b.plate ?? null } };
}

/** The stop the push goes out at, for the sheet's "○○에 오면 알려요" (busRideDecision: stops left <= before). ahead = stops after
 *  where I got on, destIdx = my stop in it. null = it goes out as soon as I get on. */
export function alertStopName(ahead: { name: string }[], destIdx: number, before: 0 | 1 | 2): string | null {
  return ahead[destIdx - before]?.name ?? null;
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
/** The sheet's stop search: "과천 청사" finds 정부과천청사역. */
export const stopMatches = (name: string, q: string) => !!norm(q) && norm(name).includes(norm(q));

/** Which feed each ridden route uses in the bus ride Worker: a Seoul route one person rides, whose vehId is known → that bus alone
 *  (getBusPosByVehId, its own 10,000/day, same cost as the route when nobody shares it); everything else → the route-wide positions
 *  shared with screens. Spec 2026-11-24-seoul-bus-api-split. */
export function planRideFeeds(rides: { routeId: string; vehId: string | null }[]): { routes: string[]; vehicles: Map<string, string> } {
  const by = new Map<string, (string | null)[]>();
  for (const r of rides) by.set(r.routeId, [...(by.get(r.routeId) ?? []), r.vehId]);
  const routes: string[] = [], vehicles = new Map<string, string>();
  for (const [id, vehs] of by) {
    if (isSeoulRoute(id) && vehs.length === 1 && vehs[0]) vehicles.set(id, vehs[0]);
    else routes.push(id);
  }
  return { routes, vehicles };
}

/** 길찾기's stop to get off at, on the route I picked: same name, else the nearest stop ahead within 150 m (a leg several routes run
 *  names its stop after one of them; others call it differently, e.g. 사당역(중)). */
export function wayStopSeq(ahead: RouteStop[], name?: string, at?: { lng: number; lat: number }): number | undefined {
  const same = name ? ahead.find(s => s.name === name) : undefined;
  if (same || !at) return same?.seq;
  const near = ahead.map(s => ({ s, d: distM({ lng: s.x, lat: s.y }, at) })).filter(x => x.d <= 150).sort((a, b) => a.d - b.d)[0];
  return near?.s.seq;
}
