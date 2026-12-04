// 외출 홈 "여기서 갈 수 있는 방면" (docs/tayou-ux-redesign-plan.md §3-1, 시안 "홈 · 외출 모드"): the subway hubs the buses from the
// stops around me reach, grouped into up to 3 ways that point in different directions, each with the stop to board at. Pure;
// /api/places/directions feeds it from the DB (routes and stops, no upstream calls).
import { bearing } from './stop-heading.ts';
import { distM, type LatLng } from './geo.ts';
import type { Region } from './region.ts';

/** d: metres from me; across: the same-name stop on my side is nearer, so this one is across the road (null = no pair found). */
export type DirStop = LatLng & { id: string; name: string; region: Region; d: number; across?: boolean | null };
/** A station near me, one line and way: ahead = the stations that way, in order (lib/subway-ride.ts stationsAhead). */
export type SubCand = LatLng & { name: string; line: string; updn: string; heading: string; d: number; exit: string | null; ahead: string[] };
/** The train for a way: heading = the next station's name (as the arrivals' directions name it); stops = to the way's hub. */
export type DirSubway = Omit<SubCand, 'ahead'> & { stops: number; hub: string };
/** One bus route from one stop near me reaching one hub (a subway station by a later stop of that route). */
export type Reach = { routeId: string; routeNo: string; stop: DirStop; hub: string; hubAt: LatLng; hops: number; hubLines?: number }; // hubLines: subway lines there
/** hubs: 1–2 names for the chip ("사당·이수 방면"); to: where 길찾기 goes; routes: from stop, soonest-reaching first. */
export type Direction = { key: string; hubs: string[]; to: LatLng & { name: string }; stop: DirStop; routes: { id: string; no: string; hops: number }[];
  subway: DirSubway | null };

export const MIN_HUB_M = 1500; // a hub closer than this is where I already am
export const MAX_WAYS = 12;
export const SPREAD_DEG = 40;   // hubs this close in bearing are one way
export const MAX_SUB_STOPS = 25;
const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** The ways from all the stops, then again from the (stop, bus) pairs no way has used yet (the stop across the road, the one round the
 *  corner). A way already there is not repeated from another stop: five "과천 방면" buttons of one bus told nobody apart (12-04, user). */
export function directions(me: LatLng, reach: Reach[], subs: SubCand[] = []): Direction[] {
  const out: Direction[] = [];
  for (let left = reach; left.length && out.length < MAX_WAYS;) {
    const got = waysOnce(me, left, subs);
    if (!got.length) break;
    for (const w of got) if (out.length < MAX_WAYS && !out.some(o => o.key === w.key)) out.push(w);
    const shown = new Set(got.flatMap(w => w.routes.map(r => `${w.stop.id}:${r.id}`)));
    left = left.filter(r => !shown.has(`${r.stop.id}:${r.routeId}`));
  }
  return out;
}

function waysOnce(me: LatLng, reach: Reach[], subs: SubCand[]): Direction[] {
  const hubs = new Map<string, { at: LatLng; routes: Set<string>; deg: number; dist: number; lines: number }>();
  for (const r of reach) {
    const dist = distM(me, r.hubAt);
    if (dist < MIN_HUB_M) continue;
    const h = hubs.get(r.hub) ?? hubs.set(r.hub, { at: r.hubAt, routes: new Set(), deg: bearing(me, r.hubAt), dist, lines: Math.max(1, r.hubLines ?? 1) }).get(r.hub)!;
    h.routes.add(r.routeId);
  }
  // Buses × lines first (a transfer hub many buses go to names the way best); a second hub joins a way only if two routes or more go there.
  const score = (h: { routes: Set<string>; lines: number }) => h.routes.size * h.lines;
  const ranked = [...hubs].sort((a, b) => score(b[1]) - score(a[1]) || a[1].dist - b[1].dist);
  const ways: { deg: number; hubs: string[] }[] = [];
  for (const [name, h] of ranked) {
    const w = ways.find(x => gap(x.deg, h.deg) < SPREAD_DEG);
    if (w) { if (w.hubs.length < 2 && h.routes.size >= 2) w.hubs.push(name); continue; }
    ways.push({ deg: h.deg, hubs: [name] });
  }
  return ways.map(w => {
    const rows = reach.filter(r => w.hubs.includes(r.hub));
    const byStop = new Map<string, Reach[]>();
    for (const r of rows) (byStop.get(r.stop.id) ?? byStop.set(r.stop.id, []).get(r.stop.id)!).push(r);
    const routesOf = (l: Reach[]) => new Set(l.map(r => r.routeId)).size;
    // The stop with the most of those buses, the nearer on a tie: the one across the road going the other way never wins.
    const [, best] = [...byStop].sort((a, b) => routesOf(b[1]) - routesOf(a[1]) || a[1][0].stop.d - b[1][0].stop.d)[0];
    const routes = new Map<string, { id: string; no: string; hops: number }>();
    for (const r of best) {
      const x = routes.get(r.routeId);
      if (!x || r.hops < x.hops) routes.set(r.routeId, { id: r.routeId, no: r.routeNo, hops: r.hops });
    }
    const named = w.hubs.filter(h => best.some(r => r.hub === h)); // only the hubs this stop's buses reach
    const top = hubs.get(named[0])!;
    return { key: named[0], hubs: named, to: { ...top.at, name: named[0] }, stop: best[0].stop,
      routes: [...routes.values()].sort((a, b) => a.hops - b.hops), subway: pickSubway(named, subs) };
  });
}

/** The nearest station with a train toward one of the hubs (fewest stations on a tie, so line 2 goes the short way round). */
export function pickSubway(hubs: string[], subs: SubCand[]): DirSubway | null {
  let best: DirSubway | null = null;
  for (const { ahead, ...c } of subs) {
    const at = hubs.map(h => ({ h, i: ahead.indexOf(h) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
    if (!at || at.i + 1 > MAX_SUB_STOPS) continue;
    const x = { ...c, stops: at.i + 1, hub: at.h };
    if (!best || x.d < best.d || (x.d === best.d && x.stops < best.stops)) best = x;
  }
  return best;
}
