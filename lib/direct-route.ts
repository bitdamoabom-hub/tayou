// 길찾기 1단계 (2026-11-27, user): buses and subway lines that go straight from near me to near the destination, no change.
// Stops within 500 m (bus) / stations within 800 m (subway) of both ends that one route passes in order, ranked by walk + ride.
// The wait for the first bus or train is added on the screen from the arrival APIs it already uses (routine-transfer nextSecs).
// Spec: docs/superpowers/specs/2026-11-23-transfer-routing-design.md (round 0 of A; changes come in step 2).
import { distM, type LatLng } from './geo.ts';
import { regionOf, type Region } from './region.ts';
import { nextSecs, type TransferNext } from './routine-transfer.ts';
import type { Arrival } from './alert-logic.ts';
import { directionsAt, headingOf, stationIds, type Graph } from './subway-graph.ts';
import { idsOf, scheduledSec, way } from './subway-eta.ts';
import type { Times } from './subway-segments.ts';
import type { ExpressServices, ExpressStops } from './subway-express.ts';
import { LINES, SUBWAY_PER_STOP_SEC, type SubwayLine } from './subway.ts';

export const BUS_RADIUS_M = 500, SUBWAY_RADIUS_M = 800, WALK_ONLY_M = 1500, MAX_OPTIONS = 6;
// 4.5 km/h along streets ~1.2× the straight line (user 2026-11-27: 4 km/h × 1.3 made 500 m a 10-minute walk)
const WALK_MPS = 4500 / 3600, DETOUR = 1.2;
// shortcut: street ↔ platform is a flat 1 min at each end (no exit positions); use 출구 coordinates if subway times feel off.
export const STATION_SEC = 60;
export const ROAD = 1.1; // road between neighbouring stops vs the straight line
const CATCH_SLACK_SEC = 30;
const UNKNOWN_WAIT_SEC = 600; // ranking only, when no arrival is known

export const walkSec = (m: number) => Math.round((m * DETOUR) / WALK_MPS);

/** Average bus speed with its stops, m/s. shortcut: by route type only, no traffic; calibrate from arrival records later (spec 한계 1).
 *  route_tp holds TAGO names ("직행좌석버스") or Seoul codes ("1" 공항, "2" 마을, "6" 광역). */
/** 광역·직행·좌석 (TAGO names) or Seoul's 공항 "1" / 광역 "6": fewer stops, longer gaps. */
export const isExpressBus = (tp: string | null) => !!tp && (/광역|직행|좌석/.test(tp) || tp === '1' || tp === '6');

// An express bus's stop-less gap this long is an expressway (3000번 runs 11.7 km between two stops): 60 km/h there (user 2026-11-27).
const HIGHWAY_GAP_M = 2000, HIGHWAY_MPS = 60 / 3.6;

/** Seconds along these stops in order: each gap's road length at the bus's speed, an express bus's expressway gap at 60 km/h. */
export function rideSec(stops: LatLng[], tp: string | null): number {
  const mps = busMps(tp), express = isExpressBus(tp);
  let sec = 0;
  for (let i = 1; i < stops.length; i++) {
    const d = distM(stops[i - 1], stops[i]);
    sec += (d * ROAD) / (express && d > HIGHWAY_GAP_M ? HIGHWAY_MPS : mps);
  }
  return sec;
}

export function busMps(tp: string | null): number {
  if (isExpressBus(tp)) return 30 / 3.6;
  if (tp === '2' || tp?.includes('마을')) return 15 / 3.6;
  return 18 / 3.6;
}

export type Near = { name: string; lng: number; lat: number; d: number }; // d: metres from the asked point
export type BusNear = Near & { id: string; regions: string[] };
export type BusPair = { routeId: string; routeNo: string; routeTp: string | null; inSeoul: boolean; s1: number; s2: number; from: BusNear; to: BusNear };
export type RouteStop = { seq: number; lng: number; lat: number };
/** A ride's stops in order as [lng, lat], for drawing it on the map (straight between stops). */
export type Path = [lng: number, lat: number][];
export const pathPoint = (p: LatLng): [number, number] => [Math.round(p.lng * 1e5) / 1e5, Math.round(p.lat * 1e5) / 1e5]; // ~1 m
export type DirectOption = {
  key: string;
  board: TransferNext; // where to get on: the routine types, so nextUrl / nextSecs read its arrivals
  off: { name: string; lng: number; lat: number };
  walkIn: number; ride: number; walkOut: number; // seconds
  stops: number;
  path: Path; // board → off
  color?: string; // subway line
  routes?: { routeId: string; routeName: string }[]; // bus: every route between the same two stops, whichever comes first
  boardExit?: string; // subway: nearest exit number to enter from the street
  offExit?: string; // subway: nearest exit number to leave toward the destination
};

const base = (o: DirectOption) => o.walkIn + o.ride + o.walkOut;

/** The stop's region for its arrivals: a Seoul route reads the Seoul copy when the stop has one (ids shared by both are one stop). */
export const regionFor = (n: Pick<BusNear, 'regions'>, inSeoul: boolean): Region =>
  regionOf(inSeoul || !n.regions.includes('gg') ? n.regions : ['gg']);

/** Best boarding and getting-off pair per route; ride time from the stops in between (missing coordinates are skipped). */
export function busOptions(pairs: BusPair[], stops: Map<string, RouteStop[]>): DirectOption[] {
  const best = new Map<string, DirectOption>();
  for (const p of pairs) {
    const path = (stops.get(p.routeId) ?? []).filter(s => s.seq >= p.s1 && s.seq <= p.s2).sort((a, b) => a.seq - b.seq);
    const along = path.length < 2 ? [p.from, p.to] : path; // no coordinates: the straight line
    const o: DirectOption = {
      key: `bus:${p.routeId}`,
      board: { kind: 'bus', region: regionFor(p.from, p.inSeoul), stationId: p.from.id, stationName: p.from.name, routeId: p.routeId, routeName: p.routeNo },
      off: { name: p.to.name, lng: p.to.lng, lat: p.to.lat },
      walkIn: walkSec(p.from.d), ride: Math.round(rideSec(along, p.routeTp)), walkOut: walkSec(p.to.d), stops: p.s2 - p.s1,
      path: along.map(pathPoint),
    };
    const had = best.get(o.key);
    if (!had || base(o) < base(had)) best.set(o.key, o);
  }
  // One card per (board stop, off stop): 1100 · 2000 · 8001 between the same stops are one choice, whichever comes first.
  const cards = new Map<string, DirectOption>();
  for (const o of [...best.values()].sort((a, b) => base(a) - base(b))) {
    if (o.board.kind !== 'bus') continue;
    const k = `bus:${o.board.stationId}>${o.off.name}`, route = { routeId: o.board.routeId, routeName: o.board.routeName };
    const had = cards.get(k);
    if (had) had.routes!.push(route); else cards.set(k, { ...o, key: k, routes: [route] });
  }
  return [...cards.values()];
}

/** Lines that join a station near me to one near the destination, one per line and direction (the quickest pair).
 *  coords: station name → coordinates, for the stations in between on the map (left out when missing). */
export function subwayOptions(g: Graph, times: Times, ex: ExpressStops, svc: ExpressServices, from: Near[], to: Near[],
  coords = new Map<string, LatLng>()): DirectOption[] {
  const best = new Map<string, DirectOption>();
  const lineIds = (name: string) => new Map(stationIds(g, name).map(id => [g.stations[id].line, id]));
  for (const o of from) {
    const at = lineIds(o.name);
    for (const d of to) {
      if (d.name === o.name) continue;
      const there = lineIds(d.name);
      for (const [line, id] of at) {
        if (!there.has(line)) continue;
        for (const updn of directionsAt(g, id)) {
          const p = way(g, idsOf(g, line, o.name), idsOf(g, line, d.name), updn);
          if (!p || p.length < 2) continue; // one station by two names (이수, 총신대입구(이수))
          const ride = scheduledSec(g, times, ex, line, updn, o.name, d.name, '일반', null, svc) ?? (p.length - 1) * SUBWAY_PER_STOP_SEC;
          const opt: DirectOption = {
            key: `subway:${line}:${updn}`,
            board: { kind: 'subway', name: o.name, lineId: line, updn, heading: headingOf(g, id, updn).replace(/\(.*\)$/, '') },
            off: { name: d.name, lng: d.lng, lat: d.lat },
            walkIn: walkSec(o.d) + STATION_SEC, ride: Math.round(ride), walkOut: walkSec(d.d) + STATION_SEC, stops: p.length - 1,
            path: [o, ...p.slice(1, -1).flatMap(id => coords.get(g.stations[id]?.name) ?? []), d].map(pathPoint),
            color: LINES[line]?.color,
          };
          const had = best.get(opt.key);
          if (!had || base(opt) < base(had)) best.set(opt.key, opt);
        }
      }
    }
  }
  return [...best.values()];
}

/** Quickest first; drops the ones far slower than the best (a ring line's long way round, a bus's loop) and keeps MAX_OPTIONS. */
export function rankOptions(opts: DirectOption[]): DirectOption[] {
  const sorted = [...opts].sort((a, b) => base(a) - base(b));
  const top = sorted[0] ? base(sorted[0]) : 0;
  return sorted.filter(o => base(o) <= top * 1.6 + 300).slice(0, MAX_OPTIONS);
}

/** Walking the whole way, when it's short enough to offer. */
export const walkOnly = (from: LatLng, to: LatLng): number | null => (distM(from, to) <= WALK_ONLY_M ? walkSec(distM(from, to)) : null);
/** So close that where it is matters, not how to get there: 10 min on foot. */
export const isClose = (from: LatLng, to: LatLng): boolean => walkSec(distM(from, to)) <= 600;

/** Seconds until the first bus or train I can still make: one that comes after I reach the stop (30 s slack). null: none known. */
export const catchSec = (secs: number[], walkIn: number): number | null => secs.find(s => s >= walkIn - CATCH_SLACK_SEC) ?? null;

/** Door to door, leaving now: walk, wait for the one I catch, ride, walk. null when no arrival is known. */
export const totalSec = (o: DirectOption, caught: number | null): number | null =>
  caught === null ? null : Math.max(caught, o.walkIn) + o.ride + o.walkOut;

/** Order on the screen: known totals, else the estimate plus a 10-minute wait. */
export const sortKey = (o: DirectOption, caught: number | null) => totalSec(o, caught) ?? base(o) + UNKNOWN_WAIT_SEC;

/** Arrival seconds at the boarding stop from its arrivals (/api/stations/…/arrivals or /api/subway/arrivals): every route of a bus card
 *  (or of a transfer leg, lib/transit-trips.ts TripLeg). */
export const optionSecs = (o: Pick<DirectOption, 'board' | 'routes'>, data: { arrivals?: Arrival[]; lines?: SubwayLine[] } | null, now: number): number[] =>
  o.board.kind === 'bus' && o.routes
    ? o.routes.flatMap(r => nextSecs({ ...(o.board as Extract<TransferNext, { kind: 'bus' }>), ...r }, data, now)).sort((a, b) => a - b)
    : nextSecs(o.board, data, now);
