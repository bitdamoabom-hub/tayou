// 길찾기 지도 (2026-11-27, user): a bus ride drawn on its road. The route's whole shape comes from /api/routes/[id]/line
// (CDN a day, one upstream call per route per day); this cuts out the ridden stops' part of it.
import { pathPoint, type Path } from './direct-route.ts';
import type { LatLng } from './geo.ts';

const M = 111_320; // metres per degree of latitude

/**
 * The route shape (flat [x, y, ...], x = longitude) from the first stop to the last, through every stop in order.
 * Each stop takes the closest segment of the first stretch ahead that passes within nearM. The first stop tries each
 * such stretch in turn (the way back runs ~20 m across the road), keeping the first cut not much longer than the stops'
 * own straight line. null when none fits.
 */
export function clipToLine(line: number[], stops: Path, nearM = 120): Path | null {
  if (line.length < 4 || stops.length < 2) return null;
  const pts: Path = [];
  for (let i = 0; i + 1 < line.length; i += 2) pts.push([line[i], line[i + 1]]);
  const kx = Math.cos((stops[0][1] * Math.PI) / 180) * M;
  const xy = ([x, y]: [number, number]) => [x * kx, y * M];
  const segDist = (s: [number, number], i: number) => {
    const [px, py] = xy(s), [ax, ay] = xy(pts[i]), [bx, by] = xy(pts[i + 1]);
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  const last = pts.length - 2; // segments are 0..last
  /** The closest segment of the first stretch at or after k within nearM, or -1. */
  const approach = (s: [number, number], k: number) => {
    while (k <= last && segDist(s, k) > nearM) k++;
    if (k > last) return -1;
    while (k < last && segDist(s, k + 1) <= nearM && segDist(s, k + 1) <= segDist(s, k)) k++;
    return k;
  };
  const step = (p: [number, number], q: [number, number]) => { const [a, b] = xy(p), [c, e] = xy(q); return Math.hypot(c - a, e - b); };
  const len = (p: Path) => p.slice(1).reduce((sum, q, i) => sum + step(p[i], q), 0);
  const most = len(stops) * 3 + 500; // longer than this: a wrong loop taken

  for (let start = approach(stops[0], 0); start >= 0; ) {
    let k = start;
    for (let n = 1; n < stops.length && k >= 0; n++) k = approach(stops[n], k);
    if (k >= 0) {
      const out: Path = [stops[0], ...pts.slice(start + 1, k + 1), stops[stops.length - 1]];
      if (len(out) <= most) return out;
    }
    // next stretch for the first stop: step past this one
    let e = start;
    while (e <= last && segDist(stops[0], e) <= nearM) e++;
    start = approach(stops[0], e);
  }
  return null;
}

/** A ride on the map; no colour = a bus (the map's bus colour). routes: its routes, the first one's shape drawn. */
export type MapRide = { path: Path; color?: string; routes?: { routeId: string }[] };
/** A way to draw: roads[i] is rides[i]'s route shape from /line, null when there is none. */
export type MapTrip = { from: LatLng; to: LatLng; rides: MapRide[]; roads: (number[] | null)[] };
export type TripLine = { path: Path; color: string | null; walk: boolean }; // color null: the bus colour, picked by the map

/** The first route's shape only: every route between the same two stops runs about the same road. Subway or failure → null. */
export const fetchRoad = (r: MapRide): Promise<number[] | null> => (r.color || !r.routes?.[0] ? Promise.resolve(null)
  : fetch(`/api/routes/${r.routes[0].routeId}/line`).then(res => (res.ok ? res.json() : null)).then(d => d?.data ?? null, () => null));

/** Walking dashed between me, each ride and the destination; a bus on its road when the shape cuts, else straight through its stops. */
export function tripLines({ from, to, rides, roads }: MapTrip): TripLine[] {
  const out: TripLine[] = [];
  let at = pathPoint(from);
  rides.forEach((r, i) => {
    const road = roads[i];
    out.push({ path: [at, r.path[0]], color: null, walk: true });
    out.push({ path: (road && clipToLine(road, r.path)) || r.path, color: r.color ?? null, walk: false });
    at = r.path[r.path.length - 1];
  });
  out.push({ path: [at, pathPoint(to)], color: null, walk: true });
  return out;
}
