// 출퇴근 루틴 환승 (1단계): a leg may say where I get off and what I take next. Tapping 탔어요 on that ride copies this onto
// the ride, and the 하차 알림 adds which bus/train to catch there (one arrivals read, through the app's cached API). Pure.
import { sameBus, type Arrival } from './alert-logic.ts';
import { PER_STOP_SEC } from './eta.ts';
import { distM } from './geo.ts';
import { LINES, SUBWAY_PER_STOP_SEC, secondsLeft, type SubwayLine } from './subway.ts';
import { tFor, type Lang, type Tr } from './i18n/index.ts';
import { lineName, stationLabel, stationName } from './station-names.ts';
import type { Plan } from './plan.ts';
import { isRegion, type Region } from './region.ts';

export type TransferNext =
  | { kind: 'bus'; region: Region; stationId: string; stationName: string; routeId: string; routeName: string; staOrder?: number } // staOrder: which way, where the route passes the stop twice (none: either)
  | { kind: 'subway'; name: string; lineId: string; updn: string; heading: string };
/** off = where I get off the first ride (bus: its seq on the route; subway: seq null), with its place for the nearby list;
 *  walk = minutes from there to the next ride;
 *  dest = where I get off the next ride (optional; bus: its seq on that route, subway: seq null) — 탔어요 picks it for me. */
export type Transfer = { off: { name: string; seq: number | null; lng: number; lat: number }; walk: number; next: TransferNext; dest?: LegDest };
/** Where a ride ends: bus = its seq on that route, subway = seq null. A straight leg keeps it in routines.dest, a changing one in transfer.dest. */
export type LegDest = { name: string; seq: number | null };

const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const digits = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && /^\d{1,12}$/.test(String(v));
const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const inKorea = (lng: unknown, lat: unknown) => typeof lng === 'number' && typeof lat === 'number' && lng > 124 && lng < 132 && lat > 33 && lat < 39;

/** The leg body's transfer at the API boundary: null = no transfer. first = what the leg rides before it. */
export function parseTransfer(b: any, first: { kind: 'bus'; staOrder: number } | { kind: 'subway'; name: string }, lang: Lang = 'ko')
  : { ok: true; value: Transfer | null } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (b == null) return { ok: true, value: null };
  const bad = { ok: false as const, error: tr('err.xferInfo') };
  const o = b?.off, n = b?.next;
  if (!o || !n || !text(o.name, 40) || !inKorea(o.lng, o.lat)) return bad;
  if (first.kind === 'bus' ? !intIn(o.seq, first.staOrder + 1, 999) : o.seq != null || o.name === first.name) return { ok: false, error: tr('err.offAgain') };
  if (!intIn(b.walk, 1, 30)) return { ok: false, error: tr('err.xferWalk') };
  const off = { name: o.name, seq: first.kind === 'bus' ? o.seq : null, lng: o.lng, lat: o.lat };
  // optional; a bus seq past the change stop is the screen's job (the server doesn't read the route)
  const e = parseLegDest(b.dest, n?.kind === 'bus' ? { kind: 'bus', staOrder: 0 } : { kind: 'subway', name: n?.name }, lang);
  if (!e.ok) return e;
  const dest = e.value ? { dest: e.value } : {};
  if (n.kind === 'bus') {
    if (!isRegion(n.region) || !digits(n.stationId) || !text(n.stationName, 100) || !digits(n.routeId) || !text(n.routeName, 20)) return bad;
    return { ok: true, value: { off, walk: b.walk, next: { kind: 'bus', region: n.region, stationId: String(n.stationId), stationName: n.stationName,
      routeId: String(n.routeId), routeName: n.routeName, ...(intIn(n.staOrder, 1, 999) && { staOrder: n.staOrder }) }, ...dest } };
  }
  if (n.kind !== 'subway' || !text(n.name, 30) || !Object.hasOwn(LINES, n.lineId) || !['상행', '하행', '내선', '외선'].includes(n.updn) || !text(n.heading, 30)) return bad;
  return { ok: true, value: { off, walk: b.walk, next: { kind: 'subway', name: n.name, lineId: n.lineId, updn: n.updn, heading: n.heading }, ...dest } };
}

/** A 길찾기 transfer sent with 탔어요 (2026-11-29, user: 갈아탈 차는 구독자용): kept only for a subscriber, in shape, and for where
 *  this ride really gets off — else the 하차 알림 goes out alone, as for everyone. */
export function pickTripTransfer(raw: unknown, plan: Plan, first: { kind: 'bus'; staOrder: number; destSeq: number } | { kind: 'subway'; name: string; destName: string },
  lang: Lang = 'ko'): Transfer | null {
  if (plan !== 'paid') return null;
  const p = parseTransfer(raw, first.kind === 'bus' ? { kind: 'bus', staOrder: first.staOrder } : { kind: 'subway', name: first.name }, lang);
  if (!p.ok || !p.value) return null;
  return (first.kind === 'bus' ? p.value.off.seq === first.destSeq : p.value.off.name === first.destName) ? p.value : null;
}

/** A leg's or ride's destination at the API boundary: null = not set. Past where I board: a later bus stop, another station. */
export function parseLegDest(v: any, first: { kind: 'bus'; staOrder: number } | { kind: 'subway'; name: string }, lang: Lang = 'ko')
  : { ok: true; value: LegDest | null } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (v == null) return { ok: true, value: null };
  if (!text(v.name, 40) || (first.kind === 'bus' ? !intIn(v.seq, first.staOrder + 1, 999) : v.seq != null || v.name === first.name))
    return { ok: false, error: tr('err.destAgain') };
  return { ok: true, value: { name: v.name, seq: first.kind === 'bus' ? v.seq : null } };
}

/** "당산역 2호선 홍대입구 방면", "염창역 6716번": what I change to. */
export const transferWhat = (n: TransferNext, t: Tr = tFor('ko'), lang: Lang = 'ko') =>
  n.kind === 'bus' ? `${n.stationName} ${t('alerts.busNo', { n: n.routeName })}`
    : `${stationLabel(n.name, lang)} ${lineName(LINES[n.lineId]?.name ?? '', lang)} ${t('alerts.toward', { name: stationName(n.heading, lang) })}`;

/** Where the Worker reads the next ride's arrivals: the app's own cached APIs, shared with screens. */
export const nextUrl = (app: string, n: TransferNext) =>
  n.kind === 'bus' ? `${app}/api/stations/${n.region}/${n.stationId}/arrivals` : `${app}/api/subway/arrivals?name=${encodeURIComponent(n.name)}`;

/** Seconds from the 하차 알림 until I can stand at the next stop: the stops left before getting off, then the walk. */
export const readySec = (kind: 'bus' | 'subway', before: number, walk: number) => before * (kind === 'bus' ? PER_STOP_SEC : SUBWAY_PER_STOP_SEC) + walk * 60;

/** Arrival seconds of the next ride from its stop's arrivals (the app's /api/stations/…/arrivals or /api/subway/arrivals). */
export function nextSecs(n: TransferNext, data: { arrivals?: Arrival[]; lines?: SubwayLine[] } | null, now: number): number[] {
  if (n.kind === 'bus') return (data?.arrivals ?? []).filter(a => sameBus(a, n))
    .flatMap(a => [a.predictTimeSec1, a.predictTimeSec2]).filter((s): s is number => s !== null && s >= 0).sort((x, y) => x - y);
  return (data?.lines ?? []).filter(l => l.id === n.lineId).flatMap(l => l.directions).filter(d => d.updn === n.updn)
    .flatMap(d => d.trains).map(t => secondsLeft(t, now).sec).filter((s): s is number => s !== null).sort((x, y) => x - y);
}

const clock = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(11, 16); // KST HH:MM

/** The lines the 하차 알림 adds: what to change to, then the first bus/train I can make (a minute of slack, like leaveLine). */
export function transferText(t: Transfer, secs: number[], ready: number, now: number, lang: Lang = 'ko'): string {
  const tr = tFor(lang);
  const head = tr('push.xfer.head', { what: transferWhat(t.next, tr, lang), n: t.walk });
  if (!secs.length) return `${head}\n${tr('push.xfer.none')}`;
  const i = secs.findIndex(s => s >= ready - 60);
  if (i < 0) return `${head}\n${tr('push.xfer.tight')}`;
  const after = secs[i + 1];
  return `${head}\n${tr('push.xfer.take', { time: clock(now + secs[i] * 1000), n: Math.max(1, Math.round(secs[i] / 60)) })}` + (after != null ? tr('push.xfer.miss', { time: clock(now + after * 1000) }) : '');
}

// ---- 루틴 ④ "어디서 내려요?" (B안, docs/design/routine-transfer-off.html): good places to change first, then the whole list ----

/** A place the first ride can drop me: n = stops after boarding, lines = subway lines there (or a short walk from the bus stop,
 *  my own line left out), routes = bus routes at the stop (bus rides only). */
export type OffItem = { name: string; seq: number | null; lng: number; lat: number; n: number; lines: string[]; routes: number | null };

export const offMinutes = (kind: 'bus' | 'subway', n: number) => Math.max(1, Math.round((n * (kind === 'bus' ? PER_STOP_SEC : SUBWAY_PER_STOP_SEC)) / 60));

const BUS_HUB = 8; // routes at a stop that make it worth suggesting for a bus-to-bus change

/** Up to max places worth changing at — more subway lines, then more bus routes — shown in ride order. */
export function transferPicks(items: OffItem[], max = 6): OffItem[] {
  const score = (o: OffItem) => o.lines.length * 100 + (o.routes ?? 0);
  return items.filter(o => o.lines.length > 0 || (o.routes ?? 0) >= BUS_HUB)
    .sort((a, b) => score(b) - score(a) || a.n - b.n).slice(0, max).sort((a, b) => a.n - b.n);
}

/** The search box: part of the place's name, or of a line's name ("2호선", "신분당"). */
export const offMatches = (o: OffItem, q: string) =>
  !q || o.name.includes(q) || o.lines.some(id => (LINES[id]?.name ?? '').includes(q.replace(/선$/, '')));

// ---- 루틴 ④ one page per question: ask → off → place → what → dest → walk, or ask → dest going straight (picking moves on; dest can be skipped) ----

export type XferStep = 'ask' | 'off' | 'place' | 'what' | 'dest' | 'walk';
export const XFER_STEPS: XferStep[] = ['ask', 'off', 'place', 'what', 'dest', 'walk'];
/** What the builder's draft has picked so far (dest is optional, so not here). */
export type XferPicks = { on: boolean; off: boolean; place: boolean; what: boolean };

const STRAIGHT: XferStep[] = ['ask', 'dest']; // "아니요, 바로 가요": only where the ride goes
const order = (on: boolean) => (on ? XFER_STEPS : STRAIGHT);
/** The next page, or null when ④ is done (after the walk, or after the straight ride's dest). */
export const xferNext = (s: XferStep, on: boolean): XferStep | null => order(on)[order(on).indexOf(s) + 1] ?? null;
/** The page before, or null to leave ④ for ③. */
export const xferPrev = (s: XferStep, on: boolean): XferStep | null => order(on)[order(on).indexOf(s) - 1] ?? null;
/** Entering ④: from ③ at the question; back from the return leg at the last page. */
export const xferStart = (on: boolean, fromEnd: boolean): XferStep => (fromEnd ? (on ? 'walk' : 'dest') : 'ask');
/** 다음 is on once this page has its pick (dest and walk always). */
export const canNext = (s: XferStep, p: XferPicks) => (s === 'off' || s === 'place' || s === 'what' ? p[s] : true);
/** "갈아타기 n/5" (0 = the question page, no number). */
export const xferNo = (s: XferStep) => XFER_STEPS.indexOf(s);

// ---- 탔어요: where my routine gets off the ride I just boarded ----

/** 탔어요 on a routine's first ride: the transfer to attach (the 하차 알림 says what to catch). Its own route gets off at the
 *  change's stop order; an extra bus (another route's orders) gets off within 300 m of the change point. */
export function rideTransfer(routines: { transfer?: Transfer | null; routeId?: string | null; alsoRoutes?: { routeId: number }[] | null }[],
  routeId: string, dest: { seq: number; x: number; y: number }): Transfer | null {
  return routines.find(r => r.transfer && (r.routeId === routeId ? r.transfer.off.seq === dest.seq
    : !!r.alsoRoutes?.some(a => String(a.routeId) === routeId) && distM({ lng: dest.x, lat: dest.y }, r.transfer.off) <= 300))?.transfer ?? null;
}

export type RideKey = { kind: 'bus'; routeId: string } | { kind: 'subway'; lineId: string; updn: string };
/** A routine leg as /api/routines gives it: its transfer and the first ride it takes (bus route, or line + direction). */
type RideRoutine = { transfer?: Transfer | null; dest?: LegDest | null; routeId?: string | null; lineId?: string | null; updn?: string | null;
  alsoRoutes?: { routeId: number }[] | null }; // a bus leg's extra buses: get off near the own route's stop (rideDests near; seq is the own route's)

/** Places to get off this ride, from my routines: the changed-to ride's dest, then the first ride's get-off place. Several when
 *  the same route runs both ways (go and back) — the sheet takes the nearest one still ahead of me. A straight leg gives its dest. */
export type RideDest = { name: string; seq: number | null; near?: { routeId: string; seq: number } };
/** near: from a routine's extra bus — the own route and its stop to get off near (the sheet looks it up: lib/routine-reverse firstNear). */
export function rideDests(routines: RideRoutine[], ride: RideKey): RideDest[] {
  const is = (k: { routeId?: string | null; lineId?: string | null; updn?: string | null }) =>
    ride.kind === 'bus' ? k.routeId === ride.routeId : k.lineId === ride.lineId && k.updn === ride.updn;
  const also = (r: RideRoutine) => ride.kind === 'bus' && !!r.alsoRoutes?.some(x => String(x.routeId) === ride.routeId);
  const first = (r: RideRoutine, d: LegDest): RideDest[] => (is(r) ? [d]
    : also(r) ? [{ name: d.name, seq: null, ...(d.seq !== null && r.routeId ? { near: { routeId: r.routeId, seq: d.seq } } : {}) }] : []);
  const ts = routines.flatMap(r => (r.transfer ? [{ r, t: r.transfer }] : []));
  const out = [...ts.filter(({ t }) => t.dest && is(t.next.kind === 'bus' ? { routeId: t.next.routeId } : t.next)).map(({ t }) => t.dest!),
    ...ts.flatMap(({ r, t }) => first(r, { name: t.off.name, seq: t.off.seq })),
    ...routines.flatMap(r => (!r.transfer && r.dest ? first(r, r.dest) : []))]; // a straight leg: its own end
  return out.filter((d, i) => out.findIndex(x => x.name === d.name && x.seq === d.seq) === i) as RideDest[];
}

/** The routine stop to pick: the first of the stops ahead (ride order) that is one of mine — a round route counts seqs past
 *  the turnaround, so the routine order would pick the way back. */
export const nearestAhead = <T>(ahead: T[], mine: T[]): T | undefined => ahead.find(a => mine.includes(a));
