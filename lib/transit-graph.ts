// 길찾기 2단계 (2026-11-27, user): the bus network as a file built monthly from the DB (scripts/build-transit-graph.ts, after
// import-bus-routes), loaded with the subway graph into one network in memory. Plan: docs/superpowers/plans/2026-11-27-transfer-routing.md
import { distM, type LatLng } from './geo.ts';
import { isExpressBus, rideSec } from './direct-route.ts';
import type { Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import { LINES, SUBWAY_PER_STOP_SEC } from './subway.ts';
import { DEFAULT_DWELL_SEC } from './subway-live.ts';

/** lib/transit-graph.json. Coordinates ×1e5 as integers; rg: 1 gg, 2 seoul, 3 both (ids shared by both are one stop), 4 dj. */
export type Rg = 1 | 2 | 3 | 4;
export type TransitFile = {
  built: string;
  stops: [id: string, lng5: number, lat5: number, rg: Rg][];
  routes: [routeId: string, no: string, tp: string | null, inSeoul: 0 | 1, termMin: number | null,
    firstTm: string | null, lastTm: string | null, stops: number[], cum: number[]][];
  subway: Record<string, [lng5: number, lat5: number]>; // subway_stations.name → coordinates
};

/** One route's stops in order with seconds from the first: stops without coordinates are left out (3% of rows, 11-27);
 *  the time across them is the straight line between their neighbours, like step 1's ride time. */
export function buildRoute(stops: { id: string; lng: number | null; lat: number | null }[], tp: string | null): { idx: string[]; cum: number[] } {
  const known = stops.filter((s): s is { id: string; lng: number; lat: number } => s.lng !== null && s.lat !== null);
  let sec = 0;
  return {
    idx: known.map(s => s.id),
    cum: known.map((s, i) => (i ? (sec += rideSec([known[i - 1], s], tp)) : 0)).map(Math.round),
  };
}

// ── The network in memory: bus stops and subway platforms (one per line) as one list, bus routes and subway train paths as routes.

export type NetStop = { lng: number; lat: number; bus?: { id: string; rg: Rg }; sub?: { statnId: string; name: string; line: string } };
export type NetRoute = {
  kind: 'bus' | 'subway'; id: string; name: string; tp: string | null; inSeoul: boolean; color?: string;
  updn?: string; headway: number; // subway id = the line ('1002'); each branch is a route of its own
  first: number | null; last: number | null; // service window, KST minute of the day
  stops: number[]; cum: number[]; // seconds from the first stop
};
export type Net = { stops: NetStop[]; routes: NetRoute[]; at: number[][]; pos: Map<number, number>[]; grid: Map<string, number[]> };

// shortcut: one headway per line all day, until timetables (SearchSTNTimeTableByIDService) give real gaps.
const SUBWAY_HEADWAY: Record<string, number> = { 1001: 360, 1002: 360, 1003: 360, 1004: 360, 1005: 360, 1006: 360, 1007: 360, 1008: 360, 1009: 360,
  1092: 420, 1094: 420, 1032: 900, 1067: 1200, 1081: 1200 };
const SUBWAY_FIRST = 5 * 60 + 30, SUBWAY_LAST = 24 * 60; // shortcut: no per-station first/last train
const SHUTTLE_BRANCH_LINES = new Set(['1002']); // 성수·신정지선 trains run to the junction only, not onto the ring

export const headwaySec = (r: Pick<NetRoute, 'kind' | 'tp' | 'id'>, termMin: number | null): number =>
  r.kind === 'subway' ? SUBWAY_HEADWAY[r.id] ?? 600
  : termMin ? termMin * 60
  : isExpressBus(r.tp) ? 900 : 600;

const minuteOf = (hhmm: string | null) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2)) : null);

type Seq = { line: string; updn: string; ids: string[]; cum: number[] };

/** Train paths per line and direction, with seconds from the first station (lib/subway-eta pathSec's rule: run, then dwell at
 *  each station passed). Branches give a path each; a loop closes once more round so any pair on it is reachable. */
export function subwaySequences(g: Graph, times: Times): Seq[] {
  const out: Seq[] = [];
  const groups = new Map<string, Set<string>>();
  for (const key of Object.keys(g.next)) {
    const [id, dir] = key.split('|');
    const k = `${g.stations[id]?.line}|${dir}`;
    (groups.get(k) ?? groups.set(k, new Set()).get(k)!).add(id);
  }
  for (const [k, from] of groups) {
    const [line, dir] = k.split('|');
    const nx = (u: string) => (g.next[`${u}|${dir}`] ?? []).filter(v => g.stations[v]?.line === line);
    const ids = new Set([...from, ...[...from].flatMap(nx)]);
    const hasPrev = new Set([...ids].flatMap(nx));
    const onLoop = (u: string) => {
      const seen = new Set<string>(), stack = nx(u);
      while (stack.length) {
        const v = stack.pop()!;
        if (v === u) return true;
        if (!seen.has(v)) { seen.add(v); stack.push(...nx(v)); }
      }
      return false;
    };
    const loop = new Set([...ids].filter(onLoop));
    const shuttle = SHUTTLE_BRANCH_LINES.has(line);
    const covered = new Set<string>();
    const emit = (path: string[]) => {
      if (path.length < 2) return;
      path.forEach(id => covered.add(id));
      let sec = 0;
      out.push({ line, updn: dir, ids: path, cum: path.map((id, i) => (i ? (sec += (times.run[`${path[i - 1]}>${id}`] ?? SUBWAY_PER_STOP_SEC)
        + (i > 1 ? times.dwell[`${path[i - 1]}|${dir}`] ?? DEFAULT_DWELL_SEC : 0)) : 0)) });
    };
    // 'free' from a terminal (on a shuttle line it stops at the loop); 'ring' keeps to the loop, 'branch' keeps off it
    const walk = (path: string[], mode: 'free' | 'ring' | 'branch'): void => {
      const u = path[path.length - 1];
      if (shuttle && mode === 'free' && path.length > 1 && loop.has(u)) return emit(path);
      const next = nx(u).filter(v => !shuttle || mode === 'free' || (mode === 'ring') === loop.has(v));
      if (!next.length) return emit(path);
      for (const v of next) {
        const at = path.indexOf(v);
        if (at === 0) emit([...path, ...path]); // round the whole loop once more (2호선)
        else if (at > 0) emit([...path, v]); // into a loop and round it (6호선 응암)
        else walk([...path, v], mode);
      }
    };
    for (const s of [...ids].filter(id => !hasPrev.has(id)).sort()) walk([s], 'free');
    if (shuttle) {
      const start = [...loop].sort()[0];
      if (start) walk([start], 'ring');
      for (const u of [...loop].sort()) for (const v of nx(u)) if (!loop.has(v)) walk([u, v], 'branch');
    } else {
      const left = [...loop].filter(id => !covered.has(id)).sort();
      if (left.length) walk([left[0]], 'free');
    }
  }
  return out;
}

const CELL = 0.003; // degrees: ~265 m east-west, ~333 m north-south here
const cellKey = (lng: number, lat: number) => `${Math.floor(lng / CELL)},${Math.floor(lat / CELL)}`;

export function buildNet(file: TransitFile, g: Graph, times: Times): Net {
  const stops: NetStop[] = file.stops.map(([id, lng, lat, rg]) => ({ lng: lng / 1e5, lat: lat / 1e5, bus: { id, rg } }));
  const routes: NetRoute[] = file.routes.map(([id, name, tp, inSeoul, term, first, last, s, cum]) => ({
    kind: 'bus', id, name, tp, inSeoul: inSeoul === 1, headway: headwaySec({ kind: 'bus', tp, id }, term),
    first: minuteOf(first), last: minuteOf(last), stops: s, cum,
  }));
  const platform = new Map<string, number>();
  const platformOf = (statnId: string) => {
    if (platform.has(statnId)) return platform.get(statnId)!;
    const st = g.stations[statnId], c = st && file.subway[st.name];
    const i = c ? stops.push({ lng: c[0] / 1e5, lat: c[1] / 1e5, sub: { statnId, name: st.name, line: st.line } }) - 1 : -1;
    platform.set(statnId, i);
    return i;
  };
  for (const q of subwaySequences(g, times)) {
    const keep = q.ids.map((id, i) => [platformOf(id), q.cum[i]]).filter(([i]) => i >= 0); // stations without coordinates
    if (keep.length < 2) continue;
    routes.push({ kind: 'subway', id: q.line, name: LINES[q.line]?.name ?? q.line, tp: null, inSeoul: true, color: LINES[q.line]?.color,
      updn: q.updn, headway: headwaySec({ kind: 'subway', tp: null, id: q.line }, null), first: SUBWAY_FIRST, last: SUBWAY_LAST,
      stops: keep.map(([i]) => i), cum: keep.map(([, c]) => c) });
  }
  const at: number[][] = stops.map(() => []);
  const pos = routes.map((r, ri) => {
    const m = new Map<number, number>();
    r.stops.forEach((s, p) => { if (!m.has(s)) { m.set(s, p); at[s].push(ri); } });
    return m;
  });
  const grid = new Map<string, number[]>();
  stops.forEach((s, i) => { const k = cellKey(s.lng, s.lat); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); });
  return { stops, routes, at, pos, grid };
}

/** Stops within radiusM of p, nearest first; kind keeps bus stops or subway platforms only. */
export function nearStops(net: Net, p: LatLng, radiusM: number, kind?: 'bus' | 'subway'): { stop: number; d: number }[] {
  const out: { stop: number; d: number }[] = [];
  const cx = Math.floor(p.lng / CELL), cy = Math.floor(p.lat / CELL), rx = Math.ceil(radiusM / 260), ry = Math.ceil(radiusM / 330);
  for (let x = cx - rx; x <= cx + rx; x++) for (let y = cy - ry; y <= cy + ry; y++) for (const i of net.grid.get(`${x},${y}`) ?? []) {
    const s = net.stops[i];
    if (kind && !(kind === 'bus' ? s.bus : s.sub)) continue;
    const d = distM(p, s);
    if (d <= radiusM) out.push({ stop: i, d });
  }
  return out.sort((a, b) => a.d - b.d);
}
