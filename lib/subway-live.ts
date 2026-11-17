// Live train positions for the whole network (Seoul realtimePosition, one call per line) → trains that never step back →
// arrive/depart events. Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4-2.
import { route, prevOf, type Graph, type PositionRow } from './subway-graph.ts';
import { STALE_SEC } from './subway.ts';

export { POSITION_LINES, positionUrl } from './subway-graph.ts';

/** The collector polls every line this often (user decision, 2026-11-17). */
export const POLL_MS = 5_000;
/** Successful fetches a train may be absent from before it is dropped (one-off gaps in the feed). */
export const MISSING_DROP = 3;

/** st: the station of the row. sttus 0 진입 · 1 도착 · 2 출발 at st; 3 = heading to st (left the station before it). */
export type LiveTrain = { line: string; no: string; updn: string; st: string; sttus: '0' | '1' | '2' | '3'; t: number; term: string; dest: string; express: boolean; last: boolean; miss: number };
export type LiveEvent = { id: string; line: string; updn: string; express: boolean; kind: 'arrive' | 'depart'; st: string; t: number };

export const trainId = (t: Pick<LiveTrain, 'line' | 'no' | 'updn'>) => `${t.line}|${t.no}|${t.updn}`;
const RANK = { '3': 0, '0': 1, '1': 2, '2': 3 } as const;
const atStation = (s: LiveTrain['sttus']) => s === '0' || s === '1';
const kst = (s: string) => Date.parse(`${(s ?? '').replace(' ', 'T')}+09:00`);

/** a is further along than b on b's way (same station: a later status). */
export function ahead(a: LiveTrain, b: LiveTrain, g: Graph): boolean {
  if (a.st === b.st) return RANK[a.sttus] > RANK[b.sttus];
  return (route(g, b.st, a.st, b.updn, b.term)?.length ?? 0) >= 2;
}

/** INFO-200 → [], a line whose direction reading isn't known (no posUpdn) or any other error → null. One entry per train. */
export function parsePositions(json: unknown, g: Graph): LiveTrain[] | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as { errorMessage?: { code?: string }; code?: string; realtimePositionList?: PositionRow[] };
  const code = j.errorMessage?.code ?? j.code;
  if (code === 'INFO-200') return [];
  if (code !== 'INFO-000' || !Array.isArray(j.realtimePositionList)) return null;
  const best = new Map<string, LiveTrain>();
  for (const r of j.realtimePositionList) {
    const dirs = g.posUpdn[r.subwayId];
    if (!dirs) return null;
    const updn = dirs[r.updnLine as '0' | '1'], t = kst(r.recptnDt);
    if (!updn || !(r.trainSttus in RANK) || !r.trainNo || Number.isNaN(t)) continue;
    const tr: LiveTrain = {
      line: r.subwayId, no: r.trainNo, updn, st: r.statnId, sttus: r.trainSttus as LiveTrain['sttus'], t, term: r.statnTid,
      dest: (r.statnTnm ?? '').replace(/종착$/, ''), express: !!r.directAt && r.directAt !== '0', last: r.lstcarAt === '1', miss: 0,
    };
    // The feed sometimes lists a train twice (an old row and a new one): keep the newest, the one further along on a tie.
    const o = best.get(trainId(tr));
    if (!o || tr.t > o.t || (tr.t === o.t && ahead(tr, o, g))) best.set(trainId(tr), tr);
  }
  return [...best.values()];
}

/** One line's next state from its fresh rows: rows behind what we already saw are ignored, absent trains linger for MISSING_DROP fetches. */
export function advance(prev: Map<string, LiveTrain>, rows: LiveTrain[], g: Graph, now: number): { state: Map<string, LiveTrain>; events: LiveEvent[] } {
  const state = new Map<string, LiveTrain>();
  const events: LiveEvent[] = [];
  const ev = (r: LiveTrain, kind: LiveEvent['kind'], st: string) => events.push({ id: trainId(r), line: r.line, updn: r.updn, express: r.express, kind, st, t: r.t });
  for (const r of rows) {
    const id = trainId(r), p = prev.get(id);
    if (p && ahead(p, r, g)) { state.set(id, { ...p, miss: 0 }); continue; }
    if (atStation(r.sttus) && !(p && p.st === r.st && p.sttus !== '3')) ev(r, 'arrive', r.st);
    if (r.sttus === '2' && !(p && p.st === r.st && p.sttus === '2')) ev(r, 'depart', r.st);
    if (r.sttus === '3' && p && atStation(p.sttus) && p.st !== r.st && prevOf(g, r.st, r.updn).includes(p.st)) ev(r, 'depart', p.st);
    state.set(id, { ...r, miss: 0 });
  }
  for (const [id, p] of prev) if (!state.has(id) && p.miss + 1 < MISSING_DROP) state.set(id, { ...p, miss: p.miss + 1 });
  for (const [id, t] of state) if (now - t.t > STALE_SEC * 1000) state.delete(id);
  return { state, events };
}
