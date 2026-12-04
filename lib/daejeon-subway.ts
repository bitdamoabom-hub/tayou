// 대전 1호선: no real-time feed and not in Seoul's lists, so its stations, order and times are kept here. The import scripts merge them
// into subway_stations, lib/subway-graph.json, lib/subway-segments.json and lib/subway-tago-stations.json. Arrivals = timetable (lib/subway-tago.ts).
import type { Graph } from './subway-graph.ts';

/** 판암 → 반석, in order. A name Seoul also has ends in (대전). Coordinates: 레일포털 stationInfo; min = minutes from 판암 on the weekday last
 *  train (TAGO timetable), both 2026-12-04. */
const ROWS: [name: string, lat: number, lng: number, min: number][] = [
  ['판암', 36.316896, 127.458264, 0], ['신흥(대전)', 36.319652, 127.448792, 2], ['대동', 36.329532, 127.442848, 4], ['대전역', 36.331583, 127.433118, 6],
  ['중앙로', 36.328664, 127.425842, 8], ['중구청', 36.324831, 127.419627, 9], ['서대전네거리', 36.322416, 127.412518, 11], ['오룡', 36.328582, 127.405046, 13],
  ['용문(대전)', 36.338252, 127.393317, 15], ['탄방', 36.34544, 127.384603, 18], ['시청(대전)', 36.351673, 127.386739, 19], ['정부청사', 36.357661, 127.381047, 21],
  ['갈마', 36.357522, 127.372632, 23], ['월평', 36.358272, 127.364382, 25], ['갑천', 36.354578, 127.354467, 27], ['유성온천', 36.353689, 127.341524, 29],
  ['구암', 36.356605, 127.33083, 31], ['현충원', 36.359021, 127.321525, 32], ['월드컵경기장(대전)', 36.366825, 127.317859, 34], ['노은', 36.37415, 127.317835, 36],
  ['지족', 36.384106, 127.319501, 38], ['반석', 36.392128, 127.314581, 40],
];
export const DJ1_LINE = '대전1호선'; // in subway_stations.lines
/** tago: TAGO station id. */
export const DJ1_STATIONS = ROWS.map(([name, lat, lng], i) => ({ name, lat, lng, tago: `MTRDJ1${String(i + 1).padStart(4, '0')}` }));

const idAt = (i: number) => `D1${String(i + 1).padStart(2, '0')}`;
const legs = ROWS.slice(1).map((_, i) => [i, i + 1] as const);
export const DJ1_GRAPH: Graph = {
  stations: Object.fromEntries(ROWS.map(([name], i) => [idAt(i), { name, api: name, line: 'D1' }])),
  next: Object.fromEntries(legs.flatMap(([a, b]) => [[`${idAt(a)}|하행`, [idAt(b)]], [`${idAt(b)}|상행`, [idAt(a)]]])),
  express: [], posUpdn: {},
};
const DWELL = 30; // DEFAULT_DWELL_SEC (lib/subway-live.ts): the timetable's minutes hold the stop, route search adds it again
export const DJ1_RUN: Record<string, number> = Object.fromEntries(legs.flatMap(([a, b]) => {
  const sec = (ROWS[b][3] - ROWS[a][3]) * 60 - DWELL;
  return [[`${idAt(a)}>${idAt(b)}`, sec], [`${idAt(b)}>${idAt(a)}`, sec]];
}));
