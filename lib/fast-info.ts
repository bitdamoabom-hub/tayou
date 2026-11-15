// 서울교통공사 빠른하차정보 (data.go.kr getFstExit): the car and door nearest a lift, escalator or stairs when getting off.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §6.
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
  return (cands.find(s => s.lines.includes(line)) ?? cands.find(s => s.name === stn) ?? [...cands].sort((a, b) => a.name.length - b.name.length)[0])?.name ?? null;
}
