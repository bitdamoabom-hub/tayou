// 퇴근 루틴을 출근 반대로 채우기: the rides of the way out, turned around. Subway: same stations, the other direction.
// Bus: the same route, boarding near where the way out ended and getting off near where it began (seq order kept). Pure.
// Plan: docs/superpowers/plans/2026-11-23-routine-reverse-back.md
import { findMySeq, type RouteStop } from './bus-position.ts';
import { distM } from './geo.ts';
import { nearestAhead, type LegDest } from './routine-transfer.ts';
import { LINES, OPPOSITE } from './subway.ts';
import type { Tr } from './i18n/index.ts';

export const oppositeUpdn = (u: string): string | null => OPPOSITE[u] ?? null;

/** One ride of the way out: where I boarded and where I got off. A bus `from.seq` null = find it on the route. */
export type GoRide =
  | { kind: 'bus'; region: string; routeId: string; routeName: string; from: { id: string; seq: number | null }; to: LegDest }
  | { kind: 'subway'; lineId: string; updn: string; from: string; to: string };

type Pl = { kind: 'bus'; f: { region?: string; id: string; name: string } } | { kind: 'subway'; f: { name: string } };
type Wh = { kind: 'bus'; a: { routeId: number | string; routeName: string; staOrder?: number | null } } | { kind: 'subway'; lineId: string; updn: string };
/** The builder's leg draft, only what turning it around needs. */
export type GoDraft = { place: Pl | null; what: Wh | null; dest: LegDest | null;
  xfer: { on: boolean; off: { name: string; seq: number | null } | null; place: Pl | null; what: Wh | null; dest?: LegDest | null } };

function ride(p: Pl | null, w: Wh | null, to: LegDest | null | undefined, seq: number | null): GoRide | null {
  if (!p || !w || !to) return null;
  if (p.kind === 'bus' && w.kind === 'bus')
    return { kind: 'bus', region: p.f.region ?? '', routeId: String(w.a.routeId), routeName: w.a.routeName, from: { id: p.f.id, seq }, to };
  if (p.kind === 'subway' && w.kind === 'subway') return { kind: 'subway', lineId: w.lineId, updn: w.updn, from: p.f.name, to: to.name };
  return null;
}

/** The way out's rides (1, or 2 when changing), or null when it has no end to turn around from. */
export function goRides(d: GoDraft): GoRide[] | null {
  const x = d.xfer, firstSeq = d.what?.kind === 'bus' ? d.what.a.staOrder ?? null : null;
  const first = ride(d.place, d.what, x.on ? x.off && { name: x.off.name, seq: x.off.seq } : d.dest, firstSeq);
  if (!first || !x.on) return first && [first];
  const second = ride(x.place, x.what, x.dest, null);
  return second && [first, second];
}

/** The way back on the same bus route: board within maxM of where the way out ended (seq `to`), get off within maxM of where
 *  it began (seq `from`), boarding before getting off and ending closer to the start (a trip shorter than maxM would
 *  otherwise ride the way out again). Fewest stops wins (not the stop I got off at, ridden round the loop),
 *  then the shortest walks. Null when the route doesn't come back that way. */
export function reverseBusRide(stops: RouteStop[], from: number, to: number, maxM = 300): { board: RouteStop; off: RouteStop } | null {
  const F = stops.find(s => s.seq === from), T = stops.find(s => s.seq === to);
  if (!F || !T) return null;
  const at = (s: RouteStop) => ({ lng: s.x, lat: s.y });
  const near = (p: RouteStop) => stops.map(s => ({ s, d: distM(at(s), at(p)) })).filter(c => c.d <= maxM);
  let best: { board: RouteStop; off: RouteStop; n: number; d: number } | null = null;
  for (const b of near(T)) for (const a of near(F)) {
    const n = a.s.seq - b.s.seq, d = b.d + a.d, closer = a.d < distM(at(b.s), at(F)); // the ride takes me toward where I began
    if (n > 0 && closer && (!best || n < best.n || (n === best.n && d < best.d))) best = { board: b.s, off: a.s, n, d };
  }
  return best && { board: best.board, off: best.off };
}

/** reverseBusRide for a bus ride of the way out. Where I boarded is found on the route (the saved stop order can be off or
 *  missing, and a circular route passes my stop twice): the pass nearest that order, before where I got off. */
export function reverseGoBus(stops: RouteStop[], r: GoRide & { kind: 'bus' }) {
  const to = r.to.seq;
  if (to === null) return null;
  const from = findMySeq(stops.filter(s => s.seq < to), r.from.id, r.from.seq ?? to);
  return from === null ? null : reverseBusRide(stops, from, to);
}

/** The first stop after seq `after` within maxM of a point: where another route gets off near the own route's stop (routes on
 *  the same street often use different exits: 남구로역3번출구 / 남구로역2번출구). */
export const firstNear = (stops: RouteStop[], after: number, at: { x: number; y: number }, maxM = 300) =>
  stops.find(s => s.seq > after && distM({ lng: s.x, lat: s.y }, { lng: at.x, lat: at.y }) <= maxM);

/** 탔어요: my routines' get-off stops on this ride (ahead = stops past where I boarded) — their stop orders on this route, and for a
 *  routine's extra bus the stop near the own route's get-off (`near`). */
export const routineStops = (ahead: RouteStop[], mine: number[], near: RouteStop[]) =>
  [...mine, ...near.flatMap(p => firstNear(ahead, -Infinity, p)?.seq ?? [])];
/** The one to pick for me: the first ahead (ride order — a round route counts past the turnaround). */
export const ridePick = (ahead: RouteStop[], mine: number[], near: RouteStop[]) =>
  nearestAhead(ahead.map(s => s.seq), routineStops(ahead, mine, near));

/** A routine's extra bus turned around: where it boards (`from`, found by id near its saved order), off near the own route's
 *  get-off (`offAt`), then back — kept only when the way back boards at the own route's stop. */
export function reverseAlso(stops: RouteStop[], from: { id: string; seq: number }, offAt: { x: number; y: number }, boardId: string) {
  const f = findMySeq(stops, from.id, from.seq);
  const to = f === null ? undefined : firstNear(stops, f, offAt);
  const r = f === null || !to ? null : reverseBusRide(stops, f, to.seq);
  return r && r.board.id === boardId ? r : null;
}

/** The way back on the same line: board where the way out ended, the other direction, off where it began.
 *  heading is for display only (alerts match line + direction). */
export function reverseSubwayRide(r: GoRide & { kind: 'subway' }) {
  const updn = oppositeUpdn(r.updn);
  return updn ? { board: r.to, lineId: r.lineId, updn, heading: r.from, off: r.from } : null;
}

/** One ride of the way out, turned around (reverseGoBus / reverseSubwayRide plus what the builder shows). */
export type Turned = { kind: 'bus'; region: string; routeId: string; routeName: string; board: RouteStop; off: RouteStop }
  | { kind: 'subway'; board: string; lineId: string; updn: string; heading: string; off: string };
/** The way back: its first ride, where it changes to the next (a station's place is 0,0 until looked up), and where it ends. */
export type Back = { first: Turned; change: { off: { name: string; seq: number | null; lng: number; lat: number }; next: Turned } | null; dest: LegDest };

const endOf = (t: Turned): LegDest => (t.kind === 'bus' ? { name: t.off.name, seq: t.off.seq } : { name: t.off, seq: null });
export const boardName = (t: Turned) => (t.kind === 'bus' ? t.board.name : t.board);
export const turnedLabel = (t: Turned, tr: Tr) => (t.kind === 'bus' ? tr('alerts.busNo', { n: t.routeName }) : `${LINES[t.lineId]?.name ?? ''} ${tr('alerts.toward', { name: t.heading })}`.trim());

/** The turned rides in way-out order → the way back, which rides the last one first. */
export function backLeg(turned: Turned[]): Back {
  const [a, b] = [...turned].reverse();
  const off = a.kind === 'bus' ? { name: a.off.name, seq: a.off.seq, lng: a.off.x, lat: a.off.y } : { name: a.off, seq: null, lng: 0, lat: 0 };
  return { first: a, change: b ? { off, next: b } : null, dest: endOf(b ?? a) };
}

/** also = the first ride's extra buses ("143번 외 1"). */
export const backText = (b: Back, t: Tr, also = 0) => {
  const what = also ? t('alerts.more', { s: turnedLabel(b.first, t), n: also }) : turnedLabel(b.first, t);
  return t('alerts.routine.revFrom', { board: boardName(b.first), what })
    + (b.change ? ` ${t('alerts.routine.changeAt', { off: b.change.off.name })} → ${turnedLabel(b.change.next, t)}` : '') + ` ${t('alerts.routine.revTo', { name: b.dest.name })}`;
};
