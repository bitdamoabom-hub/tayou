// 길찾기 2단계 (2026-11-27, user): ways there with one or two changes, from the network in memory (lib/transit-graph.ts).
// RAPTOR by rides (round k = k vehicles) on headways instead of timetables: each boarding waits half the route's headway.
// The screen re-times the result with live arrivals (tripTiming). Plan: docs/superpowers/plans/2026-11-27-transfer-routing.md
import type { LatLng } from './geo.ts';
import { BUS_RADIUS_M, STATION_SEC, SUBWAY_RADIUS_M, catchSec, walkOnly, walkSec } from './direct-route.ts';
import { nearStops, type Net, type NetRoute } from './transit-graph.ts';

export const XFER_RADIUS_M = 250, XFER_SLACK_SEC = 60, MAX_RIDES = 3, MAX_WAYS = 5, SLOWER_SEC = 900, SLOWER_PCT = 0.3, ADD_BUS_RADIUS_M = 400;
const LONG_WALK_SEC = walkSec(400);

/** One ride: route and stops are indexes into the network; walkAfter = seconds walking after getting off (to the next stop or the end). */
export type RawLeg = { route: number; board: number; off: number; boardPos: number; offPos: number; walkAfter: number };
/** arrive: real seconds from leaving, waiting half a headway at each boarding; walk: real seconds on foot (station ↔ street included).
 *  rides 0 = walking the whole way (legs empty). */
export type Journey = { rides: number; walkIn: number; legs: RawLeg[]; arrive: number; walk: number };

type Ride = { route: number; boardPos: number; offPos: number };
type Label = ({ kind: 'ride' } & Ride) | { kind: 'walk'; from: number; sec: number; ride: Ride };

/** Running at this KST minute: no times known = always; a window past midnight (2330–0400) wraps.
 *  shortcut: checked at leaving time, not at each boarding (trips are well under 2 h). */
const runs = (r: NetRoute, m: number) =>
  r.first === null || r.last === null || (r.first <= r.last ? m >= r.first && m <= r.last : m >= r.first || m <= r.last);

/** Seconds from a point to a stop: the walk, plus street ↔ platform for the subway (step 1's rule). */
const reach = (net: Net, p: LatLng) =>
  [...nearStops(net, p, BUS_RADIUS_M, 'bus'), ...nearStops(net, p, SUBWAY_RADIUS_M, 'subway')]
    .map(x => ({ stop: x.stop, sec: walkSec(x.d) + (net.stops[x.stop].sub ? STATION_SEC : 0) }));

/** The fastest way for each number of rides (walking only, then 1–3 rides), each one faster than the one before. */
export function raptor(net: Net, from: LatLng, to: LatLng, minuteOfDay: number): Journey[] {
  const out: Journey[] = [];
  const walk = walkOnly(from, to);
  if (walk !== null) out.push({ rides: 0, walkIn: walk, legs: [], arrive: walk, walk });
  const access = reach(net, from);
  const egress = new Map<number, number>();
  for (const e of reach(net, to)) egress.set(e.stop, Math.min(egress.get(e.stop) ?? Infinity, e.sec));
  if (!access.length || !egress.size) return out;

  const n = net.stops.length;
  const running = net.routes.map(r => runs(r, minuteOfDay));
  const tau: Float64Array[] = [new Float64Array(n).fill(Infinity)]; // tau[k][s]: earliest at s with at most k rides
  const best = new Float64Array(n).fill(Infinity);
  const parent: Map<number, Label>[] = [new Map()];
  const walkIn = new Map<number, number>();
  let marked = new Set<number>();
  for (const a of access) if (a.sec < tau[0][a.stop]) { tau[0][a.stop] = best[a.stop] = a.sec; walkIn.set(a.stop, a.sec); marked.add(a.stop); }
  let target = Infinity;

  for (let k = 1; k <= MAX_RIDES && marked.size; k++) {
    const prev = tau[k - 1], cur = Float64Array.from(prev), par = new Map<number, Label>();
    tau.push(cur); parent.push(par);
    const queue = new Map<number, number>(); // route → first position of a stop improved last round
    for (const s of marked) for (const r of net.at[s]) {
      if (!running[r]) continue;
      const p = net.pos[r].get(s)!;
      if (!(queue.get(r)! <= p)) queue.set(r, p);
    }
    const rode = new Set<number>();
    for (const [r, start] of queue) {
      const R = net.routes[r];
      let et = Infinity, boardPos = -1; // et: best (boarding time − cum) so far along the route
      for (let p = start; p < R.stops.length; p++) {
        const s = R.stops[p];
        if (et < Infinity) {
          const arr = et + R.cum[p];
          if (arr < best[s] && arr < target) { cur[s] = best[s] = arr; par.set(s, { kind: 'ride', route: r, boardPos, offPos: p }); rode.add(s); }
        }
        if (prev[s] < Infinity) {
          const cand = prev[s] + (k > 1 ? XFER_SLACK_SEC : 0) + R.headway / 2 - R.cum[p];
          if (cand < et) { et = cand; boardPos = p; }
        }
      }
    }
    // Change on foot within 250 m: one walk per change, never two in a row.
    marked = new Set(rode);
    for (const s of rode) {
      const lab = par.get(s);
      if (lab?.kind !== 'ride') continue;
      const S = net.stops[s];
      for (const nb of nearStops(net, S, XFER_RADIUS_M)) {
        if (nb.stop === s) continue;
        const sec = walkSec(nb.d) + (S.sub ? STATION_SEC : 0) + (net.stops[nb.stop].sub ? STATION_SEC : 0); // same-name platforms: 2 min
        const arr = cur[s] + sec;
        if (arr < best[nb.stop] && arr < target) {
          cur[nb.stop] = best[nb.stop] = arr;
          par.set(nb.stop, { kind: 'walk', from: s, sec, ride: { route: lab.route, boardPos: lab.boardPos, offPos: lab.offPos } });
          marked.add(nb.stop);
        }
      }
    }
    let end = -1, arrive = Infinity;
    for (const [s, sec] of egress) if (par.has(s) && cur[s] + sec < arrive) { arrive = cur[s] + sec; end = s; }
    if (end >= 0 && arrive < target) {
      target = arrive;
      const legs = rebuild(net, parent, k, end, egress.get(end)!);
      const wIn = walkIn.get(net.routes[legs[0].route].stops[legs[0].boardPos]) ?? 0;
      out.push({ rides: legs.length, walkIn: wIn, legs, arrive: Math.round(arrive), walk: wIn + legs.reduce((t, l) => t + l.walkAfter, 0) });
    }
  }
  return out;
}

/** 적게 걷기 (2026-11-29, user: 빠른 길 끝에 버스를 하나 덧붙여서, 지하철이 안 닿는 곳은 버스로): when a way ends with more than 400 m on foot,
 *  the same way up to where I get off, then a running bus from a stop within 400 m of there to a stop near the end — the one arriving
 *  first among those that walk less in all. Not a tour bus (its own fare) or the route I just rode. null = none. */
export function addBus(net: Net, j: Journey, to: LatLng, minuteOfDay: number): Journey | null {
  const last = j.legs.at(-1);
  if (!last || last.walkAfter <= LONG_WALK_SEC) return null;
  const egress = new Map(nearStops(net, to, BUS_RADIUS_M, 'bus').map(x => [x.stop, walkSec(x.d)]));
  const off = net.stops[last.off];
  let best: Journey | null = null;
  for (const b of nearStops(net, off, ADD_BUS_RADIUS_M, 'bus')) {
    const change = walkSec(b.d) + (off.sub ? STATION_SEC : 0);
    for (const r of net.at[b.stop]) {
      const R = net.routes[r];
      if (r === last.route || R.name.startsWith('TOUR') || !runs(R, minuteOfDay)) continue;
      const p0 = net.pos[r].get(b.stop)!;
      for (let p = p0 + 1; p < R.stops.length; p++) {
        const end = egress.get(R.stops[p]);
        if (end === undefined || change + end >= last.walkAfter) continue;
        const arrive = Math.round(j.arrive - last.walkAfter + change + XFER_SLACK_SEC + R.headway / 2 + R.cum[p] - R.cum[p0] + end);
        if (best && arrive >= best.arrive) continue;
        best = { rides: j.rides + 1, walkIn: j.walkIn, arrive, walk: j.walk - last.walkAfter + change + end,
          legs: [...j.legs.slice(0, -1), { ...last, walkAfter: change }, { route: r, board: b.stop, off: R.stops[p], boardPos: p0, offPos: p, walkAfter: end }] };
      }
    }
  }
  return best;
}

/** Back from the stop I end at: each round's label says which ride got there (and the walk after it). */
function rebuild(net: Net, parent: Map<number, Label>[], k: number, end: number, egressSec: number): RawLeg[] {
  const legs: RawLeg[] = [];
  let stop = end, walkAfter = egressSec;
  for (let r = k; r >= 1; r--) {
    const lab = parent[r].get(stop);
    if (!lab) continue; // reached with fewer rides
    const ride = lab.kind === 'walk' ? lab.ride : lab;
    const off = lab.kind === 'walk' ? lab.from : stop;
    if (lab.kind === 'walk') walkAfter += lab.sec;
    const R = net.routes[ride.route];
    legs.unshift({ route: ride.route, board: R.stops[ride.boardPos], off, boardPos: ride.boardPos, offPos: ride.offPos, walkAfter });
    stop = R.stops[ride.boardPos];
    walkAfter = 0;
  }
  return legs;
}

const wayKey = (j: Journey) => j.legs.map(l => `${l.route}@${l.board}`).join('>');
/** a is no worse than b on time, walking and rides, and better on one of them. */
const beats = (a: Journey, b: Journey) => a.arrive <= b.arrive && a.walk <= b.walk && a.rides <= b.rides
  && (a.arrive < b.arrive || a.walk < b.walk || a.rides < b.rides);

/** Ways with changes to show: the fastest ways and the ones addBus made, one per way, none another way beats on every count (walking
 *  and one-ride ways count here but are shown by step 1), none but the added ones more than max(15 min, 30 %) slower than the quickest
 *  (an added bus is slower by nature: the user wants it shown, 11-29) — an added one only when it walks less than every fastest way. Quickest first. */
export function pickWays(ways: Journey[], added: Journey[] = []): Journey[] {
  const leastWalk = Math.min(...ways.map(j => j.walk));
  const extra = new Set(added.filter(j => j.walk < leastWalk).map(wayKey)); // 적게 걷기 only when it is: else it is just slower
  const all = [...new Map([...ways, ...added.filter(j => extra.has(wayKey(j)))].map(j => [wayKey(j) || `walk:${j.arrive}`, j])).values()];
  if (!all.length) return [];
  const quickest = Math.min(...all.map(j => j.arrive));
  const quickEnough = (j: Journey) => extra.has(wayKey(j)) || j.arrive <= quickest + Math.max(SLOWER_SEC, SLOWER_PCT * quickest);
  return all.filter(j => j.rides >= 2 && quickEnough(j) && !all.some(o => beats(o, j)))
    .sort((a, b) => a.arrive - b.arrive).slice(0, MAX_WAYS);
}

/** Every running route that passes the leg's two stops in that order (the route itself too): whichever comes first will do. */
export function sameLegRoutes(net: Net, leg: RawLeg, minuteOfDay: number): number[] {
  return net.at[leg.board].filter(r => {
    const R = net.routes[r];
    return runs(R, minuteOfDay) && R.stops.indexOf(leg.off, net.pos[r].get(leg.board)! + 1) > 0;
  });
}

export type TripTiming = { total: number; first: number | null; estimated: boolean };

/** Door to door, leaving now: each leg catches the first live arrival I can make (30 s slack, 1 min more after a change),
 *  else waits half its headway (estimated). first: the live seconds of the first ride, null when none is known. */
export function tripTiming(walkIn: number, legs: { ride: number; headway: number; walkAfter: number }[], secs: (number[] | null)[]): TripTiming {
  let t = walkIn, first: number | null = null, estimated = false;
  legs.forEach((l, i) => {
    const ready = t + (i ? XFER_SLACK_SEC : 0);
    const caught = catchSec(secs[i] ?? [], ready);
    if (i === 0) first = caught;
    if (caught === null) estimated = true;
    t = (caught === null ? ready + l.headway / 2 : Math.max(caught, ready)) + l.ride + l.walkAfter;
  });
  return { total: Math.round(t), first, estimated };
}
