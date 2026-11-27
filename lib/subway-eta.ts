// "약 N분" from the timetable: when the API sends no seconds (Korail stretches, 경의중앙, 신분당, 공항철도…), the time from the
// station a train is at to mine is the sum of the scheduled runs and the dwells in between, not stops × 2 min. Where the position
// feed knows the train, its station and time win over the arrival feed's (often a stop or more behind on Korail stretches).
// Plan: docs/superpowers/plans/2026-11-18-subway-scheduled-eta.md
import type { Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import { isExpressKind, isExpressStop, servicesFor, type ExpressServices, type ExpressStops } from './subway-express.ts';
import { DEFAULT_DWELL_SEC, type LiveTrain } from './subway-live.ts';
import { SUBWAY_PER_STOP_SEC, type SubwayLine } from './subway.ts';

const MAX_STEPS = 40;

const index = new WeakMap<Graph, Map<string, string[]>>();
/** Station ids of a line by graph name or API name ("서울역" or "서울"). */
export function idsOf(g: Graph, line: string, name: string): string[] {
  let m = index.get(g);
  if (!m) {
    m = new Map();
    for (const [id, s] of Object.entries(g.stations)) for (const n of new Set([s.name, s.api])) {
      const k = `${s.line}|${n}`;
      m.set(k, [...(m.get(k) ?? []), id]);
    }
    index.set(g, m);
  }
  return m.get(`${line}|${name}`) ?? [];
}

/** Shortest way (ids) from one of `from` to one of `to`, going updn; null when none within MAX_STEPS. */
export function way(g: Graph, from: string[], to: string[], updn: string): string[] | null {
  const goal = new Set(to), seen = new Set<string>();
  let level = from.map(id => [id]);
  for (let step = 0; step <= MAX_STEPS && level.length; step++) {
    const next: string[][] = [];
    for (const p of level) {
      const id = p[p.length - 1];
      if (goal.has(id)) return p;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const n of g.next[`${id}|${updn}`] ?? []) next.push([...p, n]);
    }
    level = next;
  }
  return null;
}

/** Whether an express stops at a station on the way. With per-service lists (1호선), a station counts as passed only when no
 *  service that could be this train (stops at both ends, its name has the destination, else any) stops there. */
function expressStops(ex: ExpressStops, svc: ExpressServices, lineId: string, from: string, to: string, dest: string): (name: string) => boolean {
  const can = servicesFor(svc, lineId, null, [from, to]);
  if (!can?.length) return name => isExpressStop(ex, lineId, name) !== false;
  const byDest = dest ? can.filter(s => s.name.replace(/\(.*\)$/, '').split('-').includes(dest)) : [];
  const pick = byDest.length ? byDest : can;
  return name => pick.some(s => s.stops.includes(name));
}

/** Seconds along the way from one of `fromIds` to station `to`. null: no way, or 2+ stops off what the API says (`stops`). */
function pathSec(g: Graph, times: Times, ex: ExpressStops, svc: ExpressServices, lineId: string, updn: string, fromIds: string[], to: string,
  express: boolean, dest: string, stops: number | null): number | null {
  const p = way(g, fromIds, idsOf(g, lineId, to), updn);
  if (!p || p.length < 2) return null;
  if (stops !== null && Math.abs(p.length - 1 - stops) >= 2) return null;
  const name = (id: string) => g.stations[id].name;
  const stopsAt = express ? expressStops(ex, svc, lineId, name(p[0]), name(p[p.length - 1]), dest) : () => true;
  let sec = 0;
  for (let i = 0; i < p.length - 1; i++) sec += times.run[`${p[i]}>${p[i + 1]}`] ?? SUBWAY_PER_STOP_SEC;
  for (const id of p.slice(1, -1)) if (stopsAt(name(id))) sec += times.dwell[`${id}|${updn}`] ?? DEFAULT_DWELL_SEC;
  return sec;
}

/** Scheduled seconds from station `from` (where the train is) to `to` (mine). null: unknown station, no way (other branch or
 *  direction), or a way whose length is 2+ stops off what the API says. */
export function scheduledSec(g: Graph, times: Times, ex: ExpressStops, lineId: string, updn: string, from: string, to: string,
  kind: string, stops: number | null, svc: ExpressServices = {}, dest = ''): number | null {
  return pathSec(g, times, ex, svc, lineId, updn, idsOf(g, lineId, from), to, isExpressKind(kind), dest, stops);
}

/** Arrivals at station `name` with `sched` on every train the API gave no seconds for (and that isn't at the platform).
 *  pos: the position feed's trains (any lines). A train found there (same line, number and direction, seen in the last fetch)
 *  counts from its station there, from the time that row was received, with no dwell at that station (backtest 2026-11-18: the
 *  dwell made trains come ~30 s earlier than shown), and is express when either feed says so. sched stays relative to `at`. */
export function withSchedule(lines: SubwayLine[], name: string, g: Graph, times: Times, ex: ExpressStops,
  opt: { svc?: ExpressServices; pos?: LiveTrain[] | null; now?: number } = {}): SubwayLine[] {
  const svc = opt.svc ?? {}, now = opt.now ?? Date.now();
  return lines.map(l => ({
    ...l,
    directions: l.directions.map(d => ({
      ...d,
      trains: d.trains.map(t => {
        if (t.rawSec !== null || t.arriving) return t;
        const p = t.no ? opt.pos?.find(x => x.line === l.id && x.no === t.no && x.updn === d.updn && x.miss === 0) : undefined;
        const fromPos = p && pathSec(g, times, ex, svc, l.id, d.updn, [p.st], name, isExpressKind(t.kind) || p.express, t.dest, null);
        if (fromPos != null) return { ...t, sched: fromPos - (t.at - Math.min(p!.t, now)) / 1000 };
        if (!t.now) return t;
        return { ...t, sched: scheduledSec(g, times, ex, l.id, d.updn, t.now, name, t.kind, t.stops, svc, t.dest) };
      }),
    })),
  }));
}
