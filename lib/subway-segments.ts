// Scheduled stop-to-stop and dwell times from the Seoul timetable (SearchSTNTimeTableByIDService): the start values the
// live collector's ETA uses before it has learned from real trains. Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4-3.
import type { Graph } from './subway-graph.ts';

/** Seconds. run `${fromStatnId}>${toStatnId}`, dwell `${statnId}|${updn}`. */
export type Times = { run: Record<string, number>; dwell: Record<string, number> };
/** One timetable row: seconds of the service day, null when missing or broken. */
export type TtStop = { statnId: string; updn: string; trainNo: string; arrive: number | null; leave: number | null };

const MAX_RUN = 900, MAX_DWELL = 300;

/** "13:14:30" → 47670, "24:20:00" → 87600; "00:00:00" (no time) and broken strings ("12::4:1:") → null. */
export function ttSeconds(t: string): number | null {
  const m = /^(\d{2}):(\d{2}):(\d{2})$/.exec(t ?? '');
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return s === 0 ? null : s;
}

const median = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); return v[(v.length - 1) >> 1]; };

/** Medians over trains: run = B arrive − A leave for graph edges A→B, dwell = leave − arrive. */
export function segmentTimes(stops: TtStop[], g: Graph): Times {
  const trains = new Map<string, Map<string, TtStop>>(); // line|updn|trainNo → statnId → stop
  const runs: Record<string, number[]> = {}, dwells: Record<string, number[]> = {};
  for (const st of stops) {
    const key = `${g.stations[st.statnId]?.line}|${st.updn}|${st.trainNo}`;
    (trains.get(key) ?? trains.set(key, new Map()).get(key)!).set(st.statnId, st);
    if (st.arrive !== null && st.leave !== null && st.leave >= st.arrive && st.leave - st.arrive <= MAX_DWELL) (dwells[`${st.statnId}|${st.updn}`] ??= []).push(st.leave - st.arrive);
  }
  for (const byStation of trains.values()) {
    for (const a of byStation.values()) {
      if (a.leave === null) continue;
      for (const to of g.next[`${a.statnId}|${a.updn}`] ?? []) {
        const b = byStation.get(to);
        const d = b?.arrive != null ? b.arrive - a.leave : NaN;
        if (d > 0 && d <= MAX_RUN) (runs[`${a.statnId}>${to}`] ??= []).push(d);
      }
    }
  }
  const med = (o: Record<string, number[]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, median(v)]));
  return { run: med(runs), dwell: med(dwells) };
}

// TAGO 지하철정보 (data.go.kr, scripts/import-subway-segments-tago.ts): station timetables without train numbers, for the
// lines the Seoul timetable lacks. Plan: docs/superpowers/plans/2026-11-18-subway-scheduled-eta.md
const MIN_PAIRS = 10, MAX_SPREAD = 60;

/** TAGO "054330" → 20610; "" / "0" / anything not HHMMSS → null. */
export function tagoSeconds(t: string): number | null {
  const m = /^(\d{2})(\d{2})(\d{2})$/.exec(t ?? '');
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return s === 0 ? null : s;
}

/** A→B run without train numbers: each departure at A pairs with the first arrival at B after it. The median gap, or null with
 *  fewer than 10 pairs or a spread (25%–75%) over 60 s, which is what pairing the wrong direction or a non-adjacent stop gives. */
export function pairedRun(depsA: number[], arrsB: number[]): number | null {
  const arr = [...arrsB].sort((a, b) => a - b);
  const gaps = depsA.map(d => { const n = arr.find(t => t > d); return n === undefined ? NaN : n - d; }).filter(d => d > 0 && d <= MAX_RUN).sort((a, b) => a - b);
  if (gaps.length < MIN_PAIRS) return null;
  if (gaps[Math.floor(gaps.length * 0.75)] - gaps[Math.floor(gaps.length * 0.25)] > MAX_SPREAD) return null;
  return median(gaps);
}

/** Median of leave − arrive (0–300 s), null when no row has both. */
export function medianDwell(rows: { arr: number | null; dep: number | null }[]): number | null {
  const d = rows.flatMap(r => (r.arr !== null && r.dep !== null && r.dep >= r.arr && r.dep - r.arr <= MAX_DWELL ? [r.dep - r.arr] : []));
  return d.length ? median(d) : null;
}

/** "청량리(서울시립대입구)" / "문산역" → "청량리" / "문산": how TAGO and our graph names are compared. */
export const tagoName = (n: string) => n.replace(/\(.*$/, '').trim().replace(/역$/, '');

/** TAGO says U/D, our graph 상행/하행 per line: a TAGO direction is `updn` at `fromId` when one of its trains' terminals
 *  lies ahead of `fromId` going `updn`. */
export function tagoDirection(g: Graph, fromId: string, updn: string, terminals: string[]): boolean {
  const want = new Set(terminals.map(tagoName)), seen = new Set<string>(), todo = [fromId];
  while (todo.length) for (const n of g.next[`${todo.pop()}|${updn}`] ?? []) {
    if (seen.has(n)) continue;
    if (want.has(tagoName(g.stations[n]?.name ?? ''))) return true;
    seen.add(n); todo.push(n);
  }
  return false;
}

const OPPOSITE: Record<string, string> = { 상행: '하행', 하행: '상행', 내선: '외선', 외선: '내선' };
/** One TAGO row goes `updn` from `fromId` when its terminal is ahead that way and not the other way. Row by row, because on some
 *  lines (신분당, 신림 on 2026-11-18) TAGO's U and D lists each hold both directions. */
export const tagoToward = (g: Graph, fromId: string, updn: string, end: string): boolean =>
  tagoDirection(g, fromId, updn, [end]) && !tagoDirection(g, fromId, OPPOSITE[updn] ?? '', [end]);
