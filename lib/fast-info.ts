// 서울교통공사 빠른하차정보 (data.go.kr getFstExit): the car and door nearest a lift, escalator or stairs when getting off.
// 국토교통부 빠른 환승 정보 (CSV, fileData 15151816): the car and door nearest the passage to another line.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §6.
import { LINES } from './subway.ts';
import type { Key } from './i18n/index.ts';
import { matchKey } from './subway-stations.ts';
import type { Graph } from './subway-graph.ts';
import { idsOf, way } from './subway-eta.ts';

export const FACILITIES = ['엘리베이터', '에스컬레이터', '계단'] as const;
export type Facility = (typeof FACILITIES)[number];
/** Facility names stay Korean as data (rows, platform marks); this is how the screen says them. */
export const FACILITY_KEY: Record<Facility, Key> = { 엘리베이터: 'subway.fac.elevator', 에스컬레이터: 'subway.fac.escalator', 계단: 'subway.fac.stairs' };
export type FastExit = { stn: string; line: string; toward: string; facility: Facility; car: number; door: number };

export const fastExitUrl = (key: string, page: number) =>
  `https://apis.data.go.kr/B553766/inout/getFstExit?serviceKey=${key}&pageNo=${page}&numOfRows=1000&dataType=JSON`;

/** API items → rows; "NA-NA" doors, unknown facilities and repeats are dropped. */
export function exitsFromApi(items: unknown[]): FastExit[] {
  const out: FastExit[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const i = it as Record<string, unknown>;
    const m = /^(\d+)-(\d+)$/.exec(String(i.qckgffVhclDoorNo ?? ''));
    const facility = FACILITIES.find(f => f === i.plfmCmgFac);
    if (!m || !facility || typeof i.stnNm !== 'string' || typeof i.lineNm !== 'string' || typeof i.drtnInfo !== 'string') continue;
    const row = { stn: i.stnNm, line: i.lineNm, toward: i.drtnInfo, facility, car: Number(m[1]), door: Number(m[2]) };
    const k = Object.values(row).join('|');
    if (!seen.has(k)) { seen.add(k); out.push(row); }
  }
  return out;
}

/** API station → ours: a same-key station serving that line ("삼성" 2호선 = "삼성(무역센터)", not GTX "삼성"), else the exact name, else the shortest. */
export function matchStation(stn: string, line: string, stations: { name: string; lines: string[] }[]): string | null {
  const cands = stations.filter(s => matchKey(s.name) === matchKey(stn));
  const base = (l: string) => l.replace(/\(.*\)$/, '').replace(/선$/, ''); // "신분당선(연장)" and "신분당" are one line
  return (cands.find(s => s.lines.some(l => base(l) === base(line))) ?? cands.find(s => s.name === stn) ?? [...cands].sort((a, b) => a.name.length - b.name.length)[0])?.name ?? null;
}

// end = 종착역명; on loop line 2 it is a station in the travel direction, so the API adds toward = the next station that way.
// updn = resolved travel direction (상행/하행/내선/외선) when the subway graph agrees on one.
export type FastTransfer = { stn: string; line: string; end: string; toward?: string; updn?: string; toLine: string; toNext: string; car: number; door: number };

/** shortcut: no quoted fields (the 2025 file has none); use a real CSV parser if a field ever holds a comma. */
export const parseCsv = (text: string) => text.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean).map(l => l.split(','));

// Same line numbers exist outside Seoul (부산 1호선 서면); those operators are dropped.
const OTHER_CITY = /부산|대구|대전|광주/;
const lineName = (csv: string) => Object.values(LINES).find(l => l.name === csv || `${l.name}선` === csv)?.name;

/** CSV rows (header first) → rows on our lines: the train's 종착역 (end), the line to change to and its next stop (direction). */
export function transfersFromCsv(rows: string[][]): FastTransfer[] {
  const col = (n: string) => rows[0]?.indexOf(n) ?? -1;
  const [op, ln, st, end, to, next, car, door] = ['철도운영기관명', '노선명', '역명', '종착역명', '환승선', '환승이후역명', '차량순서', '차량출입문번호'].map(col);
  const out: FastTransfer[] = [];
  const seen = new Set<string>();
  for (const r of rows.slice(1)) {
    const line = lineName(r[ln] ?? '');
    const c = Number(r[car]), d = Number(r[door]);
    if (!line || OTHER_CITY.test(r[op] ?? '') || !r[st] || !r[to] || !(c > 0) || !(d > 0)) continue;
    const row = { stn: r[st], line, end: r[end] ?? '', toLine: r[to], toNext: r[next] ?? '', car: c, door: d };
    const k = Object.values(row).join('|');
    if (!seen.has(k)) { seen.add(k); out.push(row); }
  }
  return out;
}

type ExitRow = Omit<FastExit, 'stn'>;
type TransferRow = Omit<FastTransfer, 'stn'>;
export type FastSet = { exits: ExitRow[]; transfers: TransferRow[] };

/** Puts each row in the direction card it belongs to: an exit by its direction (= the card's heading), a transfer by the
 *  종착역 of the card's trains (first card wins). Rows no card takes (no train that way right now, unnamed ends) go to rest. */
export function fastForCards(cards: { heading: string; dests: string[] }[], exits: ExitRow[], transfers: TransferRow[]): { cards: FastSet[]; rest: FastSet } {
  const exitCard = (r: ExitRow) => cards.findIndex(c => matchKey(c.heading) === matchKey(r.toward));
  const endCard = (r: TransferRow) => (r.toward ? cards.findIndex(c => matchKey(c.heading) === matchKey(r.toward!))
    : r.end ? cards.findIndex(c => c.dests.some(d => matchKey(d) === matchKey(r.end))) : -1);
  // The file leaves 종착역 blank either for "same doors both ways" (only blank rows) or for the one direction it didn't name
  // (beside named rows): both mean "the cards no named row went to".
  // shortcut: a named row whose direction has no train right now leaves its card open to the blank rows too; fix with station order if it shows up.
  const blank = (r: TransferRow) => !r.toward && !r.end;
  const named = cards.map((_, i) => transfers.filter(r => endCard(r) === i));
  const open = named.map(ts => !ts.length);
  return {
    cards: cards.map((_, i) => ({ exits: exits.filter(r => exitCard(r) === i), transfers: open[i] ? transfers.filter(blank) : named[i] })),
    rest: { exits: exits.filter(r => exitCard(r) < 0), transfers: transfers.filter(r => endCard(r) < 0 && !(blank(r) && open.some(Boolean))) },
  };
}

/** Loop line 2: the station next to `here` on the shorter way round towards `end` (loop = stations in code order). */
export function loopToward(here: string, end: string, loop: string[]): string | null {
  const i = loop.findIndex(s => matchKey(s) === matchKey(here)), j = loop.findIndex(s => matchKey(s) === matchKey(end));
  if (i < 0 || j < 0 || i === j) return null;
  const n = loop.length, fwd = (j - i + n) % n;
  return loop[(i + (fwd <= n - fwd ? 1 : n - 1)) % n];
}

const UPDNS = ['상행', '하행', '내선', '외선'] as const;

const lineIds = (g: Graph, lineId: string, name: string): string[] => {
  const exact = idsOf(g, lineId, name);
  if (exact.length) return exact;
  const k = matchKey(name);
  return k ? Object.entries(g.stations).filter(([, s]) => s.line === lineId && matchKey(s.name) === k).map(([id]) => id) : [];
};

/** Maps a fast_transfers row's terminal (`end`, or Line 2's `toward`) to the graph's `updn` at `stationName`. */
export function transferUpdn(g: Graph, stationName: string, lineName: string, end: string, toward?: string): string | undefined {
  const lineId = Object.entries(LINES).find(([, l]) => l.name === lineName)?.[0];
  if (!lineId) return undefined;
  const here = lineIds(g, lineId, stationName);
  if (!here.length) return undefined;
  if (toward) {
    const tKey = matchKey(toward);
    const hits = UPDNS.filter(u => here.some(id => (g.next[`${id}|${u}`] ?? []).some(n => matchKey(g.stations[n]?.name ?? '') === tKey)));
    if (hits.length === 1) return hits[0];
  }
  if (!end) return undefined;
  const target = lineIds(g, lineId, end);
  if (!target.length) return undefined;
  const hits = UPDNS.filter(u => way(g, here, target, u) !== null);
  return hits.length === 1 ? hits[0] : undefined;
}
