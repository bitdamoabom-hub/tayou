// Live train positions for the whole network (Seoul realtimePosition, one call per line) → trains that never step back →
// arrive/depart events. Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4-2.
import { route, prevOf, stationIds, directionsAt, headingOf, type Graph, type PositionRow } from './subway-graph.ts';
import { LINES, STALE_SEC, SUBWAY_PER_STOP_SEC, type SubwayLine, type SubwayTrain } from './subway.ts';
import type { Times } from './subway-segments.ts';

export { POSITION_LINES, positionUrl } from './subway-graph.ts';

/** The collector polls every line this often (user decision, 2026-11-17). */
export const POLL_MS = 5_000;
/** Successful fetches a train may be absent from before it is dropped (one-off gaps in the feed). */
export const MISSING_DROP = 3;

/** st: the station of the row. sttus 0 진입 · 1 도착 · 2 출발 at st; 3 = heading to st (left the station before it). */
export type LiveTrain = { line: string; no: string; updn: string; st: string; sttus: '0' | '1' | '2' | '3'; t: number; term: string; dest: string; express: boolean; last: boolean; miss: number; itx?: true };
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
      ...(r.directAt === '9' ? { itx: true as const } : {}), // 경춘 ITX: skips stations (express for timing), not an express for screens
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

// ── Segment times learned from real trains, on top of the timetable start values (spec §4-3) ──

/** Weight of a new sample: recent trains count more, one odd train doesn't swing it. */
export const ALPHA = 0.2;
/** Dwell when neither the timetable nor real trains gave one. */
export const DEFAULT_DWELL_SEC = 30;
const RUN_SEC = [20, 900], DWELL_SEC = [5, 300];

const ewma = (o: Record<string, number>, k: string, v: number) => { o[k] = o[k] === undefined ? v : o[k] + ALPHA * (v - o[k]); };

/** depart A → arrive B one hop on: run A>B; arrive → depart at one station: dwell. Express trains are skipped (they don't stop
 *  everywhere, so their hops aren't one segment). last: each train's previous event, kept by the caller. */
export function learn(times: Times, events: LiveEvent[], last: Map<string, LiveEvent>, g: Graph): void {
  for (const e of events) {
    const p = last.get(e.id);
    last.set(e.id, e);
    if (!p || e.express) continue;
    const dt = (e.t - p.t) / 1000;
    if (p.kind === 'depart' && e.kind === 'arrive' && g.next[`${p.st}|${e.updn}`]?.includes(e.st) && dt >= RUN_SEC[0] && dt <= RUN_SEC[1]) ewma(times.run, `${p.st}>${e.st}`, dt);
    if (p.kind === 'arrive' && e.kind === 'depart' && p.st === e.st && dt >= DWELL_SEC[0] && dt <= DWELL_SEC[1]) ewma(times.dwell, `${e.st}|${e.updn}`, dt);
  }
}

/** Stops and seconds from the train's last event (tr.t) until it is at target (진입/도착); null if it won't stop there. */
export function eta(tr: LiveTrain, target: string, g: Graph, times: Times): { stops: number; sec: number } | null {
  if (tr.express && !g.express.includes(target)) return null;
  const path = route(g, tr.st, target, tr.updn, tr.term);
  if (!path) return null;
  const hops = path.length - 1;
  const run = (a: string, b: string) => times.run[`${a}>${b}`] ?? SUBWAY_PER_STOP_SEC;
  const dwell = (x: string) => times.dwell[`${x}|${tr.updn}`] ?? DEFAULT_DWELL_SEC;
  let travel = 0;
  for (let i = 0; i < hops; i++) travel += run(path[i], path[i + 1]) + (i > 0 && !tr.express ? dwell(path[i]) : 0);
  const fromHere = hops === 0 ? 0 : dwell(tr.st) + travel;
  if (tr.sttus === '2') return hops === 0 ? null : { stops: hops, sec: Math.round(travel) };
  if (tr.sttus === '3') {
    const into = Math.max(0, ...prevOf(g, tr.st, tr.updn).map(p => times.run[`${p}>${tr.st}`] ?? 0)) || SUBWAY_PER_STOP_SEC;
    return { stops: hops + 1, sec: Math.round(into + fromHere) };
  }
  return { stops: hops, sec: Math.round(fromHere) };
}

export type StationView = { lines: SubwayLine[]; stale: string[] };
const PER_DIRECTION = 2;

/** One station's arrivals in the shape /api/subway/arrivals returns. No clock inside: the same trains give the same view,
 *  so it only changes when a train reaches or leaves a station. null = the name isn't in the graph. */
export function stationView(name: string, trains: Iterable<LiveTrain>, g: Graph, times: Times, stale: Set<string>): StationView | null {
  const ids = stationIds(g, name);
  if (!ids.length) return null;
  const all = [...trains];
  const lines: SubwayLine[] = [];
  const staleOut = new Set<string>();
  for (const id of ids.sort((a, b) => Number(g.stations[a].line) - Number(g.stations[b].line))) {
    const line = g.stations[id].line;
    if (stale.has(line)) { staleOut.add(line); continue; }
    const directions = directionsAt(g, id).map(updn => ({
      updn, heading: headingOf(g, id, updn).replace(/\(.*\)$/, ''), // "교대(법원.검찰청)" → "교대", as the arrival API writes it
      trains: all.filter(t => t.line === line && t.updn === updn)
        .map(t => ({ t, e: eta(t, id, g, times) }))
        .filter((x): x is { t: LiveTrain; e: { stops: number; sec: number } } => x.e !== null)
        .sort((a, b) => a.t.t + a.e.sec * 1000 - (b.t.t + b.e.sec * 1000) || a.t.no.localeCompare(b.t.no))
        .slice(0, PER_DIRECTION)
        .map(({ t, e }) => toTrain(t, e, g)),
    }));
    const same = lines.find(l => l.id === line);
    if (same) same.directions.push(...directions);
    else lines.push({ id: line, name: LINES[line]?.name ?? line, color: LINES[line]?.color ?? '#5f6570', directions });
  }
  return { lines, stale: [...staleOut] };
}

function toTrain(t: LiveTrain, e: { stops: number; sec: number }, g: Graph): SubwayTrain {
  const at = g.stations[t.st]?.name ?? '';
  const arriving = e.stops === 0 && atStation(t.sttus);
  return {
    no: t.no, dest: t.dest, kind: t.itx ? 'ITX' : t.express ? '급행' : '일반', last: t.last, rawSec: e.sec, stops: e.stops, arriving,
    status: arriving ? (t.sttus === '0' ? '진입 중' : '도착') : t.sttus === '2' ? `${at} 출발` : t.sttus === '3' ? `${at} 가는 중` : `지금 ${at}`,
    now: at, at: t.t,
  };
}

/** Seconds until a row's train is here, by its own clock (the arrival API's or the position feed's). */
const leftSec = (t: SubwayTrain, now: number) =>
  (t.arriving ? 0 : t.rawSec ?? t.sched ?? (t.stops ?? 99) * SUBWAY_PER_STOP_SEC) - (now - t.at) / 1000;
const sameNo = (a: string, b: string) => a.replace(/^0+/, '') === b.replace(/^0+/, '');
/** Rows per direction after filling: 2 to show, and room for a 도착 row that outlived its train (the screen hides it). */
const FILLED_MAX = 3;

/** The arrival API lists at most 2 trains per direction, and one is often a train that already left (its 도착 row outlives it),
 *  or it skips a train for another terminus — 사당 2026-11-20: a 진접 train 2 stops away was missing behind 불암산 ones.
 *  Adds the position feed's soonest trains a direction doesn't list (by number), soonest first. No position trains = unchanged. */
export function fillFromPositions(lines: SubwayLine[], name: string, pos: LiveTrain[], g: Graph, times: Times, now: number): SubwayLine[] {
  const view = stationView(name, pos.filter(t => t.miss === 0), g, times, new Set());
  if (!view) return lines;
  return lines.map(l => {
    const vl = view.lines.find(x => x.id === l.id);
    if (!vl) return l;
    return {
      ...l,
      directions: l.directions.map(d => {
        const extra = vl.directions.find(x => x.updn === d.updn)?.trains.filter(t => !d.trains.some(a => sameNo(a.no, t.no))) ?? [];
        if (!extra.length) return d;
        return { ...d, trains: [...d.trains, ...extra].sort((a, b) => leftSec(a, now) - leftSec(b, now)).slice(0, FILLED_MAX) };
      }),
    };
  });
}
