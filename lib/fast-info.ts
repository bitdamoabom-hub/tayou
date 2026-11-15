// 서울교통공사 빠른하차정보 (data.go.kr getFstExit): the car and door nearest a lift, escalator or stairs when getting off.
// 국토교통부 빠른 환승 정보 (CSV, fileData 15151816): the car and door nearest the passage to another line.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §6.
import { LINES } from './subway.ts';
import { matchKey } from './subway-stations.ts';

export const FACILITIES = ['엘리베이터', '에스컬레이터', '계단'] as const;
export type Facility = (typeof FACILITIES)[number];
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

export type FastTransfer = { stn: string; line: string; end: string; toLine: string; toNext: string; car: number; door: number };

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
