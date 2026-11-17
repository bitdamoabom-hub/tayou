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
