// "약 N분" from the timetable: when the API sends no seconds (Korail stretches, 경의중앙, 신분당, 공항철도…), the time from the
// station a train is at to mine is the sum of the scheduled runs and the dwells in between, not stops × 2 min. Where the position
// feed knows the train, its station and time win over the arrival feed's (often a stop or more behind on Korail stretches).
// Plan: docs/superpowers/plans/2026-11-18-subway-scheduled-eta.md
import { prevOf, route, type Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import { expressStopsAt, isExpressKind, isExpressStop, servicesFor, type ExpressServices, type ExpressStops } from './subway-express.ts';
import { atStation, dwellSec, eta, leftSec, sameNo, toTrain, type LiveTrain } from './subway-live.ts';
import { isLastStop, FEED_NAME, SUBWAY_PER_STOP_SEC, type SubwayLine, type SubwayTrain } from './subway.ts';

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
  return m.get(`${line}|${FEED_NAME[name] ?? name}`) ?? [];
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

/** Scheduled seconds from station `from` (where the train is) to `to` (mine). null: unknown station, no way (other branch or
 *  direction), or a way whose length is 2+ stops off what the API says. */
export function scheduledSec(g: Graph, times: Times, ex: ExpressStops, lineId: string, updn: string, from: string, to: string,
  kind: string, stops: number | null, svc: ExpressServices = {}, dest = ''): number | null {
  const express = isExpressKind(kind), p = way(g, idsOf(g, lineId, from), idsOf(g, lineId, to), updn);
  if (!p || p.length < 2) return null;
  if (stops !== null && Math.abs(p.length - 1 - stops) >= 2) return null;
  const name = (id: string) => g.stations[id].name;
  const stopsAt = express ? expressStops(ex, svc, lineId, name(p[0]), name(p[p.length - 1]), dest) : () => true;
  let sec = 0;
  for (let i = 0; i < p.length - 1; i++) sec += times.run[`${p[i]}>${p[i + 1]}`] ?? SUBWAY_PER_STOP_SEC;
  for (const id of p.slice(1, -1)) if (stopsAt(name(id))) sec += dwellSec(times, id, updn, express);
  return sec;
}

/** Stops and seconds from a position-feed train's stamp until it is at station `to` (eta), 0 stops = there now; null when it isn't on its way there. */
function fromPosition(g: Graph, times: Times, ex: ExpressStops, svc: ExpressServices, tr: LiveTrain, to: string, dest: string) {
  const stopsAt = expressStops(ex, svc, tr.line, g.stations[tr.st]?.name ?? '', to, dest);
  return idsOf(g, tr.line, to).map(id => eta(tr, id, g, times, x => x === id || stopsAt(g.stations[x].name)))
    .filter(e => e !== null).sort((a, b) => b.stops - a.stops)[0] ?? null;
}

/** Stops since the train left one of the stations `ids`; Infinity when it hasn't been there. */
const stopsSince = (g: Graph, tr: LiveTrain, ids: string[]) => Math.min(...ids.map(id =>
  (tr.st === id ? (tr.sttus === '2' ? 0 : Infinity) : (route(g, id, tr.st, tr.updn, tr.term)?.length ?? Infinity) - 1)));

/** Standing where it starts from, or on its way there from the depot (전역출발): the line's first station, or for an express one end of its service
 *  while bound for the other. It leaves by the timetable, which its place doesn't tell (방화 4~12 min, 용산 급행 9~15 min, 2026-12-25). */
const waitsAtStart = (g: Graph, svc: ExpressServices, p: LiveTrain) => p.sttus !== '2' && (!prevOf(g, p.st, p.updn).length
  || (p.express && !!svc[p.line]?.some(s => [g.stations[p.st]?.name ?? '', p.dest].every(n => s.name.replace(/\(.*\)$/, '').split('-').includes(n.replace(/\(.*\)$/, ''))))));

/** The position feed drops a train 5 min after its last stamp, so it vanishes on a run longer than that (공항철도 디지털미디어시티 → 마곡나루). One it lacks
 *  while the API has it at such a run's first station left there at least that long ago (246 of 246 looks, 2026-12-25). Not at the line's first
 *  station, where trains stand longer. */
const GONE_MS = 300_000;
const goneOn = (g: Graph, times: Times, line: string, updn: string, t: SubwayTrain, now: number): LiveTrain | undefined => {
  const st = idsOf(g, line, t.now).find(id => prevOf(g, id, updn).length && g.next[`${id}|${updn}`]?.some(n => times.run[`${id}>${n}`] * 1000 > GONE_MS));
  return st ? { line, no: t.no, updn, st, sttus: '2', t: now - GONE_MS, term: '', dest: t.dest, express: isExpressKind(t.kind), last: !!t.last, miss: 0 } : undefined;
};

/** Of trains that end at my station: gone this long after getting there. The API keeps them as 전역 도착/도착 up to 21 min more (판교, 2026-12-25). */
const ENDED_MS = 60_000;

/** Arrivals at station `name`, each train not at the platform timed by where it is.
 *  pos: the position feed's trains (any lines). A train found there (same line, number and direction, seen in the last fetch)
 *  counts from its station there, from the time that row was received, and is express when either feed says so. That also replaces the seconds the
 *  API sends (2~9호선): they were 1 min+ late for 20% of the trains, this for 0.5% (8 stations, 2026-12-25). It says how many stops away too, which
 *  the API doesn't on those lines. A train past this station is dropped: 12% of the API's 도착 rows were for trains gone 4 min before (median).
 *  A train not found: the API's seconds, else `sched` by the timetable. Both stay relative to `at`.
 *  A train that ends here goes once it has: a minute after it got here, or when the feed (which holds a train 5 min) lacks one the API has next door or here.
 *  fill: rows to keep per direction, soonest first, adding the position feed's trains the API doesn't list. It has 2 a direction, often ones that
 *  already left (their 도착 rows outlive them), or skips one for another terminus: the train to catch wasn't there, so the alert never rang. */
export function withSchedule(lines: SubwayLine[], name: string, g: Graph, times: Times, ex: ExpressStops,
  opt: { svc?: ExpressServices; pos?: LiveTrain[] | null; now?: number; fill?: number } = {}): SubwayLine[] {
  const svc = opt.svc ?? {}, now = opt.now ?? Date.now();
  return lines.map(l => ({
    ...l,
    directions: l.directions.map(d => {
      const pos = opt.pos?.filter(p => p.line === l.id && p.updn === d.updn && p.miss === 0) ?? [];
      const atEnd = (p: LiveTrain, dest: string) => isLastStop(l.id, name, dest) && atStation(p.sttus) && idsOf(g, l.id, name).includes(p.st);
      const ended = (p: LiveTrain, dest: string) => atEnd(p, dest)
        && (now - p.t > ENDED_MS || d.trains.some(t => t.arriving && sameNo(t.no, p.no) && now - t.at > ENDED_MS)); // the feed stamps some parked trains anew
      const trains = d.trains.flatMap((t): SubwayTrain[] => {
        const p = t.no ? pos.find(x => sameNo(x.no, t.no)) ?? (pos.length ? goneOn(g, times, l.id, d.updn, t, now) : undefined) : undefined;
        if (p ? ended(p, t.dest) : t.no && opt.pos?.some(x => x.line === l.id) && (t.stops ?? 9) <= 1 && isLastStop(l.id, name, t.dest)) return [];
        const e = p ? fromPosition(g, times, ex, svc, { ...p, express: isExpressKind(t.kind) || p.express }, name, t.dest) : null;
        if (p && stopsSince(g, p, idsOf(g, l.id, name)) < (e?.stops ?? Infinity)) return [];
        if (t.arriving) return [t];
        if (e && !e.stops) return [{ ...toTrain(p!, e, g), no: t.no, dest: t.dest, kind: t.kind, last: t.last }];
        if (e && !waitsAtStart(g, svc, p!)) return [{ ...t, stops: t.stops ?? e.stops, [t.rawSec === null ? 'sched' : 'rawSec']: e.sec - (t.at - Math.min(p!.t, now)) / 1000 }];
        // Waiting where it starts: the API's time, and N stops away once that is about an ordinary train's time from there.
        if (e && t.rawSec !== null) return [{ ...t, stops: t.stops ?? (leftSec(t, now) <= e.sec + 60 ? e.stops : null) }];
        if (t.rawSec !== null || !t.now) return [t];
        return [{ ...t, sched: scheduledSec(g, times, ex, l.id, d.updn, t.now, name, t.kind, t.stops, svc, t.dest) }];
      });
      if (!opt.fill) return { ...d, trains };
      const stopsHere = (p: LiveTrain) => !p.express || (expressStopsAt(ex, svc, l.id, name, p.dest) ?? idsOf(g, l.id, name).some(id => g.express.includes(id)));
      const more = pos.filter(p => stopsHere(p) && !atEnd(p, p.dest) && !trains.some(t => sameNo(p.no, t.no))).flatMap(p => {
        const e = fromPosition(g, times, ex, svc, p, name, p.dest);
        return e && !(e.stops && waitsAtStart(g, svc, p)) ? [toTrain(p, e, g)] : [];
      });
      return { ...d, trains: more.length ? [...trains, ...more].sort((a, b) => leftSec(a, now) - leftSec(b, now)).slice(0, opt.fill) : trains };
    }),
  }));
}
