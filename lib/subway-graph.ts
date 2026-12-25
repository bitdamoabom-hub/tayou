import { FEED_NAME, OPPOSITE } from './subway.ts';
// The subway network as a graph of real-time station ids (statnId, one per line), built from the arrival feed's
// previous/next station ids and checked into lib/subway-graph.json. Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4-1.

export type Graph = {
  stations: Record<string, { name: string; api: string; line: string }>; // statnId → our station name (subway_stations.name), real-time name, subwayId
  next: Record<string, string[]>; // `${statnId}|${updn}` → next statnIds (updn = 상행/하행/내선/외선)
  express: string[]; // statnIds where 급행/특급/직통 trains were seen (they stop there)
  posUpdn: Record<string, { '0': string; '1': string }>; // subwayId → position updnLine → arrival updn
};
export type ArrivalRow = Record<'subwayId' | 'updnLine' | 'statnId' | 'statnFid' | 'statnTid' | 'statnNm' | 'btrainNo' | 'btrainSttus', string>;
export type PositionRow = Record<'subwayId' | 'statnId' | 'statnNm' | 'trainNo' | 'recptnDt' | 'updnLine' | 'statnTid' | 'statnTnm' | 'trainSttus' | 'directAt' | 'lstcarAt', string>;

const DIR_ORDER = ['상행', '하행', '내선', '외선'];
const MAX_HOPS = 120;
/** Lines whose arrival rows carry the next station in statnFid and the previous one in statnTid (checked 2026-11-17 against
 *  the "○○방면" text: 공항철도 79/79 rows, every other line 0). */
const FID_IS_NEXT = new Set(['1065']);
const uniqSorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

export function buildGraph(rows: ArrivalRow[], positions: PositionRow[], nameOf: (api: string) => string | undefined): Graph {
  const stations: Graph['stations'] = {};
  const next: Record<string, Set<string>> = {};
  const express = new Set<string>();
  const add = (from: string, to: string, updn: string) => {
    if (!from || !to || from === to) return;
    (next[`${from}|${updn}`] ??= new Set()).add(to);
  };
  const dirsOf = new Map<string, Set<string>>(); // `${line}|${trainNo}` → arrival updn seen
  for (const row of rows) {
    if (!row.statnId) continue;
    const r = FID_IS_NEXT.has(row.subwayId) ? { ...row, statnFid: row.statnTid, statnTid: row.statnFid } : row;
    stations[r.statnId] = { name: nameOf(r.statnNm) ?? r.statnNm, api: r.statnNm, line: r.subwayId };
    add(r.statnFid, r.statnId, r.updnLine);
    add(r.statnId, r.statnTid, r.updnLine);
    if (r.btrainSttus && r.btrainSttus !== '일반') express.add(r.statnId);
    if (r.btrainNo) (dirsOf.get(`${r.subwayId}|${r.btrainNo}`) ?? dirsOf.set(`${r.subwayId}|${r.btrainNo}`, new Set()).get(`${r.subwayId}|${r.btrainNo}`)!).add(r.updnLine);
  }
  // Per line, the reading of '0' that agrees with the most trains seen in both feeds ('1' is then the other way).
  const votes: Record<string, Record<string, number>> = {}; // line → `${pos}|${updn}` → count
  for (const p of positions) {
    for (const d of dirsOf.get(`${p.subwayId}|${p.trainNo}`) ?? []) {
      const v = (votes[p.subwayId] ??= {});
      v[`${p.updnLine}|${d}`] = (v[`${p.updnLine}|${d}`] ?? 0) + 1;
    }
  }
  const posUpdn: Graph['posUpdn'] = {};
  for (const [line, v] of Object.entries(votes)) {
    let best: string | null = null, score = 0;
    for (const x of Object.keys(OPPOSITE)) {
      const s = (v[`0|${x}`] ?? 0) + (v[`1|${OPPOSITE[x]}`] ?? 0);
      if (s > score) { best = x; score = s; }
    }
    if (best) posUpdn[line] = { '0': best, '1': OPPOSITE[best] };
  }
  return {
    stations,
    next: Object.fromEntries(Object.entries(next).map(([k, s]) => [k, uniqSorted(s)])),
    express: uniqSorted(express),
    posUpdn,
  };
}

export function mergeGraphs(a: Graph, b: Graph): Graph {
  const next: Graph['next'] = { ...a.next };
  for (const [k, v] of Object.entries(b.next)) next[k] = uniqSorted([...(next[k] ?? []), ...v]);
  return { stations: { ...a.stations, ...b.stations }, next, express: uniqSorted([...a.express, ...b.express]), posUpdn: { ...a.posUpdn, ...b.posUpdn } };
}

/** Shortest path from → goal along updn, or null. */
function bfs(g: Graph, from: string, goal: string, updn: string): string[] | null {
  const parent = new Map<string, string | null>([[from, null]]);
  let frontier = [from];
  for (let hop = 0; hop <= MAX_HOPS && frontier.length; hop++) {
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      if (id === goal) {
        const path = [id];
        for (let p = parent.get(id); p; p = parent.get(p)) path.push(p);
        return path.reverse();
      }
      for (const n of g.next[`${id}|${updn}`] ?? []) if (!parent.has(n)) { parent.set(n, id); nextFrontier.push(n); }
    }
    frontier = nextFrontier;
  }
  return null;
}

/** Stations [from … to] a train passes on its way to terminal; null if to is not on that way (other branch, behind it, past the end).
 *  A terminal the graph can't reach (missing edges, unknown id) falls back to the shortest path to `to`. */
export function route(g: Graph, from: string, to: string, updn: string, terminal: string): string[] | null {
  // The graph never changes once built, so each (from, terminal) way is searched once: every station view asks for the same trains.
  const ways = wayCache.get(g) ?? wayCache.set(g, new Map()).get(g)!;
  const wk = `${from}|${terminal}|${updn}`;
  if (!ways.has(wk)) ways.set(wk, g.stations[terminal] ? bfs(g, from, terminal, updn) : null);
  const way = ways.get(wk)!;
  if (!way) return bfs(g, from, to, updn);
  const i = way.indexOf(to);
  return i < 0 ? null : way.slice(0, i + 1);
}

const wayCache = new WeakMap<Graph, Map<string, string[] | null>>();

/** route for a circle train past its terminal, once more round: [from … terminal … to]; null if `to` isn't on the circle. */
export function roundRoute(g: Graph, from: string, to: string, updn: string, terminal: string): string[] | null {
  const first = route(g, from, terminal, updn, terminal);
  for (const n of g.next[`${terminal}|${updn}`] ?? []) {
    const lap = route(g, n, terminal, updn, terminal), i = lap ? lap.indexOf(to) : -1;
    if (first && i >= 0) return [...first, ...lap!.slice(0, i + 1)];
  }
  return null;
}

type Index = { prev: Map<string, string[]>; dirs: Map<string, Set<string>>; byName: Map<string, string[]> };
const indexes = new WeakMap<Graph, Index>();
function index(g: Graph): Index {
  let ix = indexes.get(g);
  if (ix) return ix;
  ix = { prev: new Map(), dirs: new Map(), byName: new Map() };
  for (const [k, tos] of Object.entries(g.next)) {
    const [from, updn] = k.split('|');
    (ix.dirs.get(from) ?? ix.dirs.set(from, new Set()).get(from)!).add(updn);
    for (const to of tos) {
      (ix.prev.get(`${to}|${updn}`) ?? ix.prev.set(`${to}|${updn}`, []).get(`${to}|${updn}`)!).push(from);
      (ix.dirs.get(to) ?? ix.dirs.set(to, new Set()).get(to)!).add(updn);
    }
  }
  for (const [id, s] of Object.entries(g.stations)) (ix.byName.get(s.name) ?? ix.byName.set(s.name, []).get(s.name)!).push(id);
  indexes.set(g, ix);
  return ix;
}

export const prevOf = (g: Graph, id: string, updn: string): string[] => [...(index(g).prev.get(`${id}|${updn}`) ?? [])].sort();
export const directionsAt = (g: Graph, id: string): string[] => [...(index(g).dirs.get(id) ?? [])].sort((x, y) => DIR_ORDER.indexOf(x) - DIR_ORDER.indexOf(y));
export const stationIds = (g: Graph, name: string): string[] => [...(index(g).byName.get(FEED_NAME[name] ?? name) ?? [])].sort();
/** Name of the station after id going updn ("○○ 방면"); at a terminal the station itself, as the arrival API writes it ("서울방면" at 서울). */
export const headingOf = (g: Graph, id: string, updn: string): string => g.stations[g.next[`${id}|${updn}`]?.[0] ?? id]?.name ?? '';

/** subwayId → line name in the position feed (realtimePosition/0/999/<name>). 19 lines answer (2026-11-17); "중앙선" gives INFO-200. */
/** 진접선 (4호선 불암산–진접, opened 2022): the Seoul arrival and position feeds send nothing there, so its stations and runs are
 *  fixed here and merged by import-subway-graph / import-subway-segments. Ids follow 불암산 1004000409 (역번호 405·406·408; 407 풍양
 *  not open). Runs: TAGO weekday timetable 2026-11-27 (불암산→별내별가람 taken the same as the way back). Added 2026-11-27 (user). */
const JJ = { 불암산: '1004000409', 별내별가람: '1004000408', 오남: '1004000406', 진접: '1004000405' };
export const JINJEOP: Graph = {
  stations: Object.fromEntries((['별내별가람', '오남', '진접'] as const).map(n => [JJ[n], { name: n, api: n, line: '1004' }])),
  next: {
    [`${JJ.불암산}|상행`]: [JJ.별내별가람], [`${JJ.별내별가람}|상행`]: [JJ.오남], [`${JJ.오남}|상행`]: [JJ.진접],
    [`${JJ.진접}|하행`]: [JJ.오남], [`${JJ.오남}|하행`]: [JJ.별내별가람], [`${JJ.별내별가람}|하행`]: [JJ.불암산],
  },
  express: [], posUpdn: {},
};
export const JINJEOP_RUN: Record<string, number> = Object.fromEntries(([['불암산', '별내별가람', 300], ['별내별가람', '오남', 390], ['오남', '진접', 150]] as const)
  .flatMap(([a, b, sec]) => [[`${JJ[a]}>${JJ[b]}`, sec], [`${JJ[b]}>${JJ[a]}`, sec]]));

export const POSITION_LINES: Record<string, string> = {
  '1001': '1호선', '1002': '2호선', '1003': '3호선', '1004': '4호선', '1005': '5호선', '1006': '6호선', '1007': '7호선', '1008': '8호선', '1009': '9호선',
  '1063': '경의중앙선', '1065': '공항철도', '1067': '경춘선', '1075': '수인분당선', '1077': '신분당선', '1092': '우이신설선', '1093': '서해선',
  '1081': '경강선', '1032': 'GTX-A', '1094': '신림선',
};
export const positionUrl = (key: string, line: string) => `http://swopenapi.seoul.go.kr/api/subway/${key}/json/realtimePosition/0/999/${encodeURIComponent(line)}`;
