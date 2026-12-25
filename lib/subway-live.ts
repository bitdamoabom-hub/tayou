// Live train positions for the whole network (Seoul realtimePosition, one call per line) → trains that never step back →
// arrive/depart events. Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4-2.
import { route, roundRoute, prevOf, stationIds, directionsAt, headingOf, type Graph, type PositionRow } from './subway-graph.ts';
import { LINES, STALE_SEC, SUBWAY_PER_STOP_SEC, type SubwayLine, type SubwayTrain } from './subway.ts';
import type { Times } from './subway-segments.ts';

export { POSITION_LINES, positionUrl } from './subway-graph.ts';

/** The collector polls every line this often (user decision, 2026-11-17). */
export const POLL_MS = 5_000;
/** Successful fetches a train may be absent from before it is dropped (one-off gaps in the feed). */
export const MISSING_DROP = 3;

/** st: the station of the row. sttus 0 진입 · 1 도착 · 2 출발 at st; 3 = heading to st (left the station before it). */
export type LiveTrain = { line: string; no: string; updn: string; st: string; sttus: '0' | '1' | '2' | '3'; t: number; term: string; dest: string; express: boolean; last: boolean; miss: number; itx?: true; left?: true };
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

/** 2호선 성수지선 (성수–신설동): these rows carry the opposite direction of the arrival feed and the graph, both ways (2026-12-25: #1602 for 성수 is 외선
 *  there, '0' here). Told by the terminus: the circle's own trains for 성수 say 성수종착. */
const reversed = (r: PositionRow) => r.subwayId === '1002' && (r.statnTnm === '성수지선' || r.statnTid === '1002002114');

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
    const updn = dirs[(reversed(r) ? 1 - Number(r.updnLine) : r.updnLine) as '0' | '1'], t = kst(r.recptnDt);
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
/** A scheduled stop this long = locals wait here for an express to pass (9호선 가양·동작·송파나루). */
export const WAITS_SEC = 100;
/** Scheduled stop at a station; an express doesn't take the long ones. */
export function dwellSec(times: Times, id: string, updn: string, express: boolean): number {
  const sec = times.dwell[`${id}|${updn}`] ?? DEFAULT_DWELL_SEC;
  return express && sec > WAITS_SEC ? DEFAULT_DWELL_SEC : sec;
}
/** What the feed's stamps mean, measured 2026-12-25 on 19 lines: 도착 agrees with the timetable, 진입 comes about ENTER_SEC before it, and 출발 and
 *  전역출발 about LEFT_LATE_SEC after the train really left (the wait at the platform looks that much longer, the run shorter). */
export const LEFT_LATE_SEC = 40, ENTER_SEC = 20;
/** An express runs from a station it passes to the next one in about this share of a local train's time (measured 2026-12-25 on 9호선 and 1호선). */
export const passRun = (line: string) => (line === '1001' ? 0.7 : 0.55);
const RUN_SEC = [20, 900], DWELL_SEC = [5, 300];

const ewma = (o: Record<string, number>, k: string, v: number) => { o[k] = o[k] === undefined ? v : o[k] + ALPHA * (v - o[k]); };

/** depart A → arrive B one hop on: run A>B; arrive → depart at one station: dwell, both from when the train really left (LEFT_LATE_SEC).
 *  Express trains are skipped (they don't stop everywhere, so their hops aren't one segment). last: each train's previous event, kept by the caller. */
export function learn(times: Times, events: LiveEvent[], last: Map<string, LiveEvent>, g: Graph): void {
  for (const e of events) {
    const p = last.get(e.id);
    last.set(e.id, e);
    if (!p || e.express) continue;
    const dt = (e.t - p.t) / 1000 + (p.kind === 'depart' ? LEFT_LATE_SEC : 0) - (e.kind === 'depart' ? LEFT_LATE_SEC : 0);
    if (p.kind === 'depart' && e.kind === 'arrive' && g.next[`${p.st}|${e.updn}`]?.includes(e.st) && dt >= RUN_SEC[0] && dt <= RUN_SEC[1]) ewma(times.run, `${p.st}>${e.st}`, dt);
    if (p.kind === 'arrive' && e.kind === 'depart' && p.st === e.st && dt >= DWELL_SEC[0] && dt <= DWELL_SEC[1]) ewma(times.dwell, `${e.st}|${e.updn}`, dt);
  }
}

/** Stops and seconds from the train's last event (tr.t) until it is at target (도착); null if it won't stop there.
 *  stopsAt: where an express stops, when the caller knows more than the line's union (1호선 runs several services). */
export function eta(tr: LiveTrain, target: string, g: Graph, times: Times, stopsAt = (id: string) => g.express.includes(id)): { stops: number; sec: number } | null {
  const stops = (x: string) => !tr.express || stopsAt(x);
  if (!stops(target)) return null;
  // 2호선 trains for 성수 only change their number there and go on round (15 of 15, 2026-12-25).
  // shortcut: the last trains of the evening really end there but look as if they go on; use the timetable when someone waits for one.
  const path = route(g, tr.st, target, tr.updn, tr.term) ?? (tr.line === '1002' && tr.dest === '성수' ? roundRoute(g, tr.st, target, tr.updn, tr.term) : null);
  if (!path) return null;
  const hops = path.length - 1;
  const run = (a: string, b: string) => (times.run[`${a}>${b}`] ?? SUBWAY_PER_STOP_SEC) * (stops(a) ? 1 : passRun(tr.line));
  const dwell = (x: string) => (stops(x) ? dwellSec(times, x, tr.updn, tr.express) : 0);
  let travel = 0;
  for (let i = 0; i < hops; i++) travel += run(path[i], path[i + 1]) + (i > 0 ? dwell(path[i]) : 0);
  const fromHere = hops === 0 ? 0 : dwell(tr.st) + travel;
  if (tr.sttus === '2') return hops === 0 ? null : { stops: hops, sec: Math.round(Math.max(0, travel - (stops(tr.st) ? LEFT_LATE_SEC : 0))) };
  if (tr.sttus === '3') {
    const into = Math.max(0, ...prevOf(g, tr.st, tr.updn).map(p => times.run[`${p}>${tr.st}`] ?? 0)) || SUBWAY_PER_STOP_SEC;
    return { stops: hops + 1, sec: Math.round(Math.max(0, into - LEFT_LATE_SEC) + fromHere) };
  }
  return { stops: hops, sec: Math.round((hops && tr.sttus === '0' ? ENTER_SEC : 0) + fromHere) };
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

export function toTrain(t: LiveTrain, e: { stops: number; sec: number }, g: Graph): SubwayTrain {
  const at = g.stations[t.st]?.name ?? '';
  const arriving = e.stops === 0 && atStation(t.sttus);
  return {
    no: t.no, dest: t.dest, kind: t.itx ? 'ITX' : t.express ? '급행' : '일반', last: t.last, rawSec: e.sec, stops: e.stops, arriving,
    status: arriving ? (t.sttus === '0' ? '진입 중' : '도착') : t.sttus === '2' ? `${at} 출발` : t.sttus === '3' ? `${at} 가는 중` : `지금 ${at}`,
    now: at, at: t.t,
  };
}

/** Seconds until a row's train is here, by its own clock (the arrival API's or the position feed's). */
export const leftSec = (t: SubwayTrain, now: number) =>
  (t.arriving ? 0 : t.rawSec ?? t.sched ?? (t.stops ?? 99) * SUBWAY_PER_STOP_SEC) - (now - t.at) / 1000;
export const sameNo = (a: string, b: string) => a.replace(/^0+/, '') === b.replace(/^0+/, '');
