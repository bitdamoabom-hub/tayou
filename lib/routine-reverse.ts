// 퇴근 루틴을 출근 반대로 채우기: the rides of the way out, turned around. Subway: same stations, the other direction.
// Bus: the same route, boarding near where the way out ended and getting off near where it began (seq order kept). Pure.
// Plan: docs/superpowers/plans/2026-11-23-routine-reverse-back.md
import type { RouteStop } from './bus-position.ts';
import { distM } from './geo.ts';
import type { LegDest } from './routine-transfer.ts';

const OPPOSITE: Record<string, string> = { 상행: '하행', 하행: '상행', 내선: '외선', 외선: '내선' };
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

/** The way back on the same line: board where the way out ended, the other direction, off where it began.
 *  heading is for display only (alerts match line + direction). */
export function reverseSubwayRide(r: GoRide & { kind: 'subway' }) {
  const updn = oppositeUpdn(r.updn);
  return updn ? { board: r.to, lineId: r.lineId, updn, heading: r.from, off: r.from } : null;
}
