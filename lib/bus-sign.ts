// The bus stop screen's road (components/BusSign.tsx): where a bus is drawn between two readings of the position feed, its word
// (진입·도착·출발) and the stops named under it. Design: docs/design/bus-samples-2026-12-24 (1. 내 버스 노선)
import type { BusPos, RouteStop } from './bus-position.ts';
import { PER_STOP_SEC } from './eta.ts';

/** A bus of the feed: the row (stop number, .5 = halfway to the next) it was at when read, and when that was. */
export type Track = BusPos & { p0: number; t0: number };
const DWELL_SEC = 15; // standing at a stop, then off again
const AHEAD = 0.9; // never drawn past a stop the feed hasn't said it reached
const rowOf = (b: BusPos) => b.seq + (b.at ? 0 : b.frac ?? 0.3);

/** Seconds per stop, from the bus's arrival time; kept within what a city bus can do. */
export const pace = (sec: number | null, loc: number | null) => (sec !== null && loc ? Math.min(240, Math.max(40, sec / loc)) : PER_STOP_SEC);

/** The row now. At my stop it stays until the feed says it left. */
export function rowAt(t: Track, now: number, perStop: number, mine: number): number {
  if (t.at && t.seq === mine) return mine;
  const sec = Math.max(0, (now - t.t0) / 1000 - (t.at ? DWELL_SEC : 0));
  return Math.max(t.p0, Math.min(t.seq + AHEAD, t.p0 + sec / perStop));
}

/** The next reading. A bus still in the same stretch goes on from where it is drawn: it never slides back. */
export function follow(prev: Track[], buses: BusPos[], now: number, perStop: number, mine: number): Track[] {
  return buses.map(b => {
    const was = prev.find(t => t.plate === b.plate && t.seq === b.seq);
    return { ...b, t0: now, p0: was ? Math.max(rowOf(b), rowAt(was, now, perStop, mine)) : rowOf(b) };
  });
}

export type BusWord = '진입' | '도착' | '출발' | null;
/** Stops past mine (minus = still coming) and the word. 진입 stops short of my stop's mark, so it never looks like 도착. */
export function busSpot(row: number, mine: number): { rel: number; state: BusWord } {
  const rel = row - mine;
  if (rel === 0) return { rel, state: '도착' };
  if (rel > 0) return { rel, state: rel < 1 ? '출발' : null };
  return { rel: Math.min(rel, -0.25), state: rel > -0.45 ? '진입' : null };
}

export const roadStops = (rel: number | null) => Math.min(10, Math.max(4, Math.ceil(-(rel ?? 0))));
const MINE = 76; // % across: my stop
/** Left offset (%) of a spot `rel` stops past mine, on a road showing `n` stops before it. */
export const roadX = (rel: number, n: number) => (rel <= 0 ? MINE * (1 + rel / (n + 0.35)) : MINE + (100 - MINE) * 0.62 * rel);

/** The stops drawn: `n` before mine and the next one. Up to 4 are all named; more, every few of them. */
export function roadNames(stops: RouteStop[], mine: number, n: number): { rel: number; name: string | null }[] {
  const every = Math.ceil(n / 3);
  return stops.filter(s => s.seq >= mine - n && s.seq <= mine + 1 && s.seq !== mine)
    .map(s => { const rel = s.seq - mine; return { rel, name: rel < 0 && (n <= 4 || (-rel % every === 0 && -rel < n)) ? s.name : null }; });
}

/** A Korean stop name in two short lines: 강남역12번출구 → 강남역 / 12번출구. */
export function stopLines(name: string): string[] {
  const s = name.replace(/\(.*?\)/g, '').split('.')[0], m = /^(.{2,6}역)(.{2,})$/.exec(s);
  if (m) return [m[1], m[2].slice(0, 6)];
  if (s.length <= 5) return [s];
  const h = Math.min(6, Math.ceil(s.length / 2));
  return [s.slice(0, h), s.slice(h, h + 6)];
}
