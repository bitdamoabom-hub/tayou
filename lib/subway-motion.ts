// The line sheet (components/LineSheet.tsx): one direction drawn top (where trains come from) → bottom, and where each train sits
// between stations. A train that left a station (출발, or 도착 + the dwell) moves toward the next by the time since it left ÷ that
// segment's timetable time, and waits at 85% until the feed reports the next station. Plan: docs/superpowers/plans/2026-11-17-subway-moving-trains.md
import { prevOf, type Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import { DEFAULT_DWELL_SEC, type LiveTrain } from './subway-live.ts';

/** Segment time when the timetable has none (lines outside 1~9호선). */
export const DEFAULT_RUN_SEC = 120;
/** Furthest a train is drawn toward the next station before the feed confirms it. */
export const WAIT_AT = 0.85;
/** 진입 → 도착: assumed seconds before the dwell starts. */
export const ENTER_SEC = 10;

const MAX_WALK = 200;

/** Stations walked from id going against updn (prev) or with it (next), taking the longer way at a fork. */
function walk(g: Graph, id: string, updn: string, dir: 'prev' | 'next', n: number, branches: { at: string; from: string }[], taken: string[] = []): string[] {
  const step = (x: string) => (dir === 'prev' ? prevOf(g, x, updn) : g.next[`${x}|${updn}`] ?? []);
  const length = (x: string) => { let k = 0; const seen = new Set<string>(); for (let c: string | undefined = x; c && !seen.has(c) && k < MAX_WALK; k++) { seen.add(c); c = step(c)[0]; } return k; };
  const out: string[] = [];
  const seen = new Set([id, ...taken]); // a loop (2호선, 6호선 응암) ends where it comes back
  let cur = id;
  for (let i = 0; i < n; i++) {
    const opts = step(cur).filter(x => !seen.has(x) && g.stations[x]); // 경의중앙 names one stop past 문산 that isn't a station (every row lookup threw)
    if (!opts.length) break;
    const pick = opts.length === 1 ? opts[0] : [...opts].sort((a, b) => length(b) - length(a))[0];
    if (dir === 'prev') for (const o of opts) if (o !== pick) branches.push({ at: cur, from: o });
    out.push(pick);
    seen.add(pick);
    cur = pick;
  }
  return out;
}

/** Station ids top → bottom: `up` stations trains come from, my station, `down` after it (default: the whole line, 2026-11-27 user).
 *  branches: forks above (junction, other way). */
export function lineView(g: Graph, stationId: string, updn: string, up = MAX_WALK, down = MAX_WALK): { ids: string[]; branches: { at: string; from: string }[] } {
  const branches: { at: string; from: string }[] = [];
  const above = walk(g, stationId, updn, 'prev', up, branches);
  return { ids: [...[...above].reverse(), stationId, ...walk(g, stationId, updn, 'next', down, [], above)], branches };
}

const stops = (g: Graph, tr: LiveTrain) => (x: string) => !tr.express || g.express.includes(x);

/** The stop a train makes after `from` (express trains skip stations they don't stop at) and the timetable seconds to get there. */
function nextStop(g: Graph, tr: LiveTrain, from: string, times: Times): { to: string; sec: number } | null {
  let cur = from, sec = 0;
  for (let i = 0; i < MAX_WALK; i++) {
    const to = g.next[`${cur}|${tr.updn}`]?.[0];
    if (!to) return null;
    sec += times.run[`${cur}>${to}`] ?? DEFAULT_RUN_SEC;
    if (stops(g, tr)(to) || to === tr.term) return { to, sec };
    cur = to;
  }
  return null;
}

/** The stop a train made before `st`, walking back inside the drawn stations. */
function prevStop(g: Graph, tr: LiveTrain, st: string, ids: string[]): string | null {
  for (let i = ids.indexOf(st) - 1; i >= 0; i--) if (stops(g, tr)(ids[i])) return ids[i];
  return null;
}

/** What the screen needs to draw a train every second without the graph: on a row (at), or leaving row a for row b at t over sec. */
export type Leg = { at: number } | { a: number; b: number; t: number; sec: number };

export function trainLeg(tr: LiveTrain, ids: string[], g: Graph, times: Times): Leg | null {
  const i = ids.indexOf(tr.st);
  if (i < 0) return null;
  // 0/1: at st. The Korail stretch never sends 출발 (the 도착 row stays until the next station), so after the dwell it is on its way.
  const atSt = tr.sttus === '0' || tr.sttus === '1';
  if (atSt && tr.st === tr.term) return { at: i };
  const from = tr.sttus === '3' ? prevStop(g, tr, tr.st, ids) : tr.st; // 3 = heading to st, left the stop before it
  if (!from) return null;
  const leg = nextStop(g, tr, from, times);
  const wait = atSt ? ((tr.sttus === '0' ? ENTER_SEC : 0) + (times.dwell[`${tr.st}|${tr.updn}`] ?? DEFAULT_DWELL_SEC)) * 1000 : 0;
  const a = ids.indexOf(from), b = leg ? ids.indexOf(leg.to) : -1;
  return { a, b: b > a ? b : a + 1, t: tr.t + wait, sec: leg?.sec ?? DEFAULT_RUN_SEC }; // an express leg spans several rows
}

/** A leg in words for a train's status line, stops counted to my row: "평촌 출발", "3정거장 전 · 범계 도착", "도착".
 *  A leaving leg still inside its dwell (t ahead) is at its station. null = past mine or outside the rows. */
export function legStatus(l: Leg, rows: string[], mine: number, now: number): string | null {
  const i = 'at' in l ? l.at : l.a;
  const verb = 'at' in l || now < l.t ? '도착' : '출발';
  const name = rows[i]?.replace(/\(.*\)$/, '');
  const n = mine - i;
  if (!name || n < 0 || (n === 0 && verb === '출발')) return null;
  return n === 0 ? '도착' : n === 1 ? `${name} ${verb}` : `${n}정거장 전 · ${name} ${verb}`;
}

/** Row position of a leg now (fractions between stations). */
export const legPoint = (l: Leg, now: number): number =>
  'at' in l ? l.at : l.a + Math.min(WAIT_AT, Math.max(0, (now - l.t) / 1000 / l.sec)) * (l.b - l.a);

const LOOP_ROWS = 5; // 6호선 응암순환, the smallest loop
/** The row a train is shown at next: never back (a poll can land on a server whose state is older), except where a loop (2호선, 6호선 응암)
 *  brings it back to a row above mine: a step of the loop's length or more. */
export const forward = (was: number | undefined, to: number): number =>
  (was !== undefined && was > to && was - to < LOOP_ROWS ? was : to);

/** The next `n` stations after mine, past where lineView stops on a loop. */
export const stationsAfter = (g: Graph, id: string, updn: string, n: number): string[] => walk(g, id, updn, 'next', n, []);

/** Where a train is drawn, in station rows from the top of `ids`. null = outside the drawn stations. */
export function trainPoint(tr: LiveTrain, ids: string[], g: Graph, times: Times, now: number): number | null {
  const l = trainLeg(tr, ids, g, times);
  return l && legPoint(l, now);
}

/** Line-sheet trains on a station card's track: stations before mine (0 = at mine), nearest first. Trains past mine are dropped
 *  (a hair past still counts as here); beyond `stops` only the next one is kept, for the track's left end. */
export function cardTrack<T>(trains: { t: T; p: number }[], mine: number, stops: number): { t: T; pos: number }[] {
  const near = trains.filter(x => x.p <= mine + 0.1).map(x => ({ t: x.t, pos: Math.max(0, mine - x.p) })).sort((a, b) => a.pos - b.pos);
  const beyond = near.findIndex(x => x.pos > stops);
  return beyond < 0 ? near : near.slice(0, beyond + 1);
}

/** Rows past my station from which a train counts as gone. The position feed knows it left; the 도착 row of the arrival feed can stay
 *  a minute longer (and the Korail stretch never sends 출발), so the card would say "곧" for a train that's already gone. */
export const PASSED_AT = 0.25;

/** Numbers of the trains (by position) that have left my station. */
export const passedMine = <T extends { no: string }>(trains: { t: T; p: number }[], mine: number): string[] =>
  trains.filter(x => x.p >= mine + PASSED_AT).map(x => x.t.no);

/** The train that left my station last, while it is at most 2 rows on: 탔어요 for it after it pulled out (방금 떠난 열차). */
export const justPassed = <T extends { no: string }>(trains: { t: T; p: number }[], mine: number): { t: T; p: number } | null =>
  trains.filter(x => x.p >= mine + PASSED_AT && x.p <= mine + 2).sort((a, b) => a.p - b.p)[0] ?? null;

/** The train I'm on when 길찾기's 탔어요 names only the line (2026-11-29, user: 노선은 정해져 있으니 그 노선 탔다고 하면 되지): the one at my
 *  station or pulling in, else one that left it under a row ago. An earlier train further on is somebody else's: null, pick by hand. */
export const boardedTrain = <T extends { no: string }>(trains: { t: T; p: number }[], mine: number): { t: T; p: number } | null =>
  trains.filter(x => x.p > mine - 0.2 && x.p < mine + PASSED_AT).sort((a, b) => b.p - a.p)[0]
  ?? trains.filter(x => x.p >= mine + PASSED_AT && x.p <= mine + 1).sort((a, b) => a.p - b.p)[0] ?? null;
