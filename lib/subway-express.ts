// Stations where express trains (급행·특급) stop, per line, from the weekday timetable: trains that skip stations
// (scripts/import-subway-express.ts → lib/subway-express.json). Only 9호선 so far (1호선's timetable can't give it); other lines keep the stops seen
// in the arrival feed (Graph.express), which are wrong for 공항철도·경춘, so screens offer express features on listed lines only.
// Plan: docs/superpowers/plans/2026-11-17-subway-express.md
import { directionsAt, route, stationIds, type Graph } from './subway-graph.ts';
import type { Times } from './subway-segments.ts';
import { eta, type LiveTrain } from './subway-live.ts';
import { matchKey } from './subway-stations.ts';
import type { SubwayLine } from './subway.ts';

/** lineId (subwayId) → station names (subway_stations.name). */
export type ExpressStops = Record<string, string[]>;

/** true/false on a listed line; null = no list for this line (don't offer express features). */
export const isExpressStop = (ex: ExpressStops, lineId: string, name: string): boolean | null =>
  ex[lineId] ? ex[lineId].includes(name) : null;

/** Rows of a drawn line (station names top → bottom) where express trains stop; null = no list for this line. */
export const expressRows = (ex: ExpressStops, lineId: string, names: string[]): number[] | null =>
  ex[lineId] ? names.flatMap((n, i) => (ex[lineId].includes(n) ? [i] : [])) : null;

/** The graph with the listed lines' express stops taken from the timetable instead of the feed. */
export function withExpress(g: Graph, ex: ExpressStops): Graph {
  const listed = Object.entries(ex).flatMap(([line, names]) => names.flatMap(n => stationIds(g, n).filter(id => g.stations[id].line === line)));
  return { ...g, express: [...new Set([...g.express.filter(id => !ex[g.stations[id]?.line]), ...listed])].sort() };
}

export type TtTrain = { no: string; stops: { name: string; t: string }[] }; // t: "HH:MM:SS", may pass 24:00

/** Station names where express trains stop: a train is express when the line between its first and last stop has stations it
 *  isn't timetabled at. known = stations whose timetable came back (others can't count as skipped). (The timetable's EXPRESS_YN can't be used: on 1호선 it marks local trains at local-only stations.) */
export function expressStopsFromTrains(g: Graph, line: string, trains: TtTrain[], known?: Set<string>): string[] {
  const idOf = (name: string) => stationIds(g, name).find(id => g.stations[id].line === line);
  const out = new Set<string>();
  for (const tr of trains) {
    const stops = [...tr.stops].sort((a, b) => a.t.localeCompare(b.t));
    if (stops.length < 2) continue;
    const from = idOf(stops[0].name), to = idOf(stops.at(-1)!.name);
    if (!from || !to) continue;
    const path = directionsAt(g, from).map(updn => route(g, from, to, updn, to)).find(p => p && p.length > 1);
    const passes = path?.filter(id => !known || known.has(g.stations[id].name)).length ?? 0; // stations with no timetable aren't skips
    if (passes > new Set(stops.map(s => s.name)).size) for (const s of stops) out.add(s.name);
  }
  return [...out];
}

/** The next express trains (at most 2) coming to station meId going updn, from the position feed: seconds left now, from each
 *  train's last report plus timetable segment times (eta). For "급행만" when the arrival API lists no express train. */
export function nextExpress(trains: LiveTrain[], meId: string, updn: string, g: Graph, times: Times, now: number): { no: string; dest: string; sec: number }[] {
  return trains.filter(t => t.express && !t.itx && t.updn === updn)
    .flatMap(t => { const e = eta(t, meId, g, times); return e ? [{ no: t.no, dest: t.dest, sec: Math.max(0, Math.round((t.t + e.sec * 1000 - now) / 1000)) }] : []; })
    .sort((a, b) => a.sec - b.sec || a.no.localeCompare(b.no))
    .slice(0, 2);
}

/** Arrival-feed train kinds that count as express. ITX (경춘, separate fare) and 일반 don't. */
export const isExpressKind = (kind: string): boolean => kind === '급행' || kind === '특급';

/** Lines with 특급, which stops at fewer stations than 급행 (the list is their union). */
export const SPECIAL_LINES = ['1001'];

/** One express service (국토교통부 급행명) and its stops by name; special = 특급. lib/subway-express-services.json, 1호선 only. */
export type ExpressService = { name: string; special: boolean; stops: string[] };
export type ExpressServices = Record<string, ExpressService[]>;

/** The services a train may be running: its kind (null = either, the position feed can't tell 특급) and stopping at every name.
 *  null = no per-service list for this line (use the union in Graph.express). */
export const servicesFor = (svc: ExpressServices, lineId: string, special: boolean | null, names: string[]): ExpressService[] | null =>
  svc[lineId]?.filter(s => (special === null || s.special === special) && names.every(n => s.stops.includes(n))) ?? null;

/** 국토교통부 급행노선 rows → stops per line. services: 급행명 → lineId ('' = left out). unknown = 급행명 not in services,
 *  unmatched = "급행명 역명" with no station of that name on the line (matchKey). */
export function expressStopsFromRows(rows: { 급행명: string; 역명: string }[], services: Record<string, string>, namesOf: (lineId: string) => string[]):
  { stops: ExpressStops; unknown: string[]; unmatched: string[] } {
  const stops: Record<string, Set<string>> = {}, unknown = new Set<string>(), unmatched: string[] = [];
  for (const r of rows) {
    const line = services[r.급행명];
    if (line === undefined) { unknown.add(r.급행명); continue; }
    if (!line) continue;
    const name = namesOf(line).find(n => matchKey(n) === matchKey(r.역명));
    if (name) (stops[line] ??= new Set()).add(name); else unmatched.push(`${r.급행명} ${r.역명}`);
  }
  return { stops: Object.fromEntries(Object.entries(stops).map(([l, s]) => [l, [...s]])), unknown: [...unknown], unmatched };
}

/** Whether an express bound for `dest` stops at a station: by the services that end there (1호선 오류동: 용산–동인천 ones pass, 동두천–인천 ones
 *  stop), else by the line's list. null = no list for this line. */
export function expressStopsAt(ex: ExpressStops, svc: ExpressServices, lineId: string, name: string, dest: string): boolean | null {
  const can = svc[lineId]?.filter(s => s.name.replace(/\(.*\)$/, '').split('-').includes(dest)) ?? [];
  return can.length ? can.some(s => s.stops.includes(name)) : isExpressStop(ex, lineId, name);
}

/** The arrival API also lists express trains at stations they pass through (seen: a 수인분당 급행 at 보정): drops those 급행·특급 rows. */
export function dropPassingExpress(lines: SubwayLine[], name: string, ex: ExpressStops, svc: ExpressServices = {}): SubwayLine[] {
  return lines.map(l => ({ ...l, directions: l.directions.map(d => ({ ...d,
    trains: d.trains.filter(t => !isExpressKind(t.kind) || expressStopsAt(ex, svc, l.id, name, t.dest) !== false) })) }));
}
