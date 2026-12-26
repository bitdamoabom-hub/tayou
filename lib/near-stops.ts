// 외출 홈 "가까운 정류장" (docs/superpowers/specs/2026-12-04-outing-home-design.md): the stops within 500 m with every bus that stops
// there. Pure; /api/places/stops feeds it. Distances, order and sides are worked out on the phone: the API's near is snapped to ~100 m.
import { walkSec } from './direct-route.ts';
import { distM, type LatLng } from './geo.ts';
import type { Region } from './region.ts';
import type { Reach } from './directions.ts';

/** toward: the next stop's name. */
export type NearStop = LatLng & { id: string; name: string; region: Region; mobile_no: string | null; toward: string | null;
  routes: NearRoute[] };
/** to: the big places it goes to from this stop, in order (absent in an answer cached before 12-22). */
export type NearRoute = { id: string; no: string; tone?: Tone; to?: string[] };
/** The station near me; to: "<line id>|<updn>" → the big places that way; heads: its next station (absent in an answer cached before 12-24).
 *  lines: every line's id, those with only a timetable too, which have no way in `to` (absent before 12-26). */
export type NearStation = LatLng & { name: string; exits: (LatLng & { no: string })[]; to: Record<string, string[]>; heads?: Record<string, string>; lines?: string[] };
export type Tone = 'blue' | 'green' | 'red';
/** d: metres from me. */
export type StopCard = NearStop & { d: number; fav: boolean };
/** One row of the home. sides: a stop and the one across the road (nearer first), each with the signs standing side by side there; empty for the
 *  station (st). far: one side is surely nearer than the other. at: where to walk to. */
export type NearPlace = { key: string; at: LatLng; d: number; fav: boolean; sides: StopCard[][]; far: boolean; st: NearStation | null };

export const HOME_M = 500; // the home shows what is this near (user 12-23)
const LONE_STATION_M = 800; // with no stops at all, a station this near still counts
export const STATION = 'station';
const POLE_M = 15; // same name, no bus in common, this close: two signs at one stop (강남역9번출구)

export const PAIR_M = 150; // two sides of a road are no farther apart
const SIDE_MIN_M = 15; // a phone's position is no surer than this
type Named = LatLng & { id: string; name: string };
const facing = (a: Named, b: Named) => a.id !== b.id && a.name === b.name && distM(a, b) < PAIR_M;

const shareBus = (a: NearStop, b: NearStop) => a.routes.some(r => b.routes.some(o => o.id === r.id));

const LOOP_HOPS = 6; // a turn round the block (강남역 146: 5 stops, then back past the other side) is still the way there; more is the way back
const PLACES = 4, HERE_M = 700; // a place closer than HERE_M to me says nothing about where the bus goes

/** Up to 4 places that tell where a route goes: its way cut in 4, the station with the most lines in each part. */
export function bigPlaces(list: { name: string; hops: number; lines: number }[]): string[] {
  const way = [...list].sort((a, b) => a.hops - b.hops), n = Math.min(PLACES, way.length);
  return Array.from({ length: n }, (_, i) => way.slice(Math.floor(i * way.length / n), Math.floor((i + 1) * way.length / n))
    .reduce((a, b) => (b.lines > a.lines ? b : a)).name);
}

/** "<stop id>:<route id>" → where that bus goes from that stop. A place the same bus reaches
 *  sooner from across the road, or much sooner from any stop near me, comes after it has turned back: another stop is the one for it. */
export function routeHubs(me: LatLng, reach: Reach[]): Map<string, string[]> {
  const byRoute = new Map<string, Reach[]>();
  for (const r of reach) if (distM(me, r.hubAt) >= HERE_M) (byRoute.get(r.routeId) ?? byRoute.set(r.routeId, []).get(r.routeId)!).push(r);
  const out = new Map<string, Reach[]>();
  for (const rows of byRoute.values()) for (const r of rows) {
    if (rows.some(o => o.hub === r.hub && (r.hops - o.hops > LOOP_HOPS || (o.hops < r.hops && facing(o.stop, r.stop))))) continue;
    const k = `${r.stop.id}:${r.routeId}`;
    (out.get(k) ?? out.set(k, []).get(k)!).push(r);
  }
  return new Map([...out].map(([k, rs]) => [k, bigPlaces(rs.map(r => ({ name: r.hub, hops: r.hops, lines: r.hubLines ?? 1 })))]));
}

/** The bus's body colour. route_tp holds TAGO names or Seoul codes ("2" 마을, "4" 지선, "6" 광역), like lib/direct-route.ts. */
export const busTone = (tp: string | null): Tone => (tp === '6' || /좌석|광역|급행/.test(tp ?? '') ? 'red' : tp === '2' || tp === '4' || /일반|마을|외곽/.test(tp ?? '') ? 'green' : 'blue');

/** The stops with buses, favorites first, then nearest. favIds: stop ids only (one shared by 서울 and 경기 is the same stop). */
export function stopCards(me: LatLng, stops: NearStop[], favIds: Set<string>): StopCard[] {
  return stops.filter(s => s.routes.length).map(s => ({ ...s, d: distM(me, s), fav: favIds.has(s.id) }))
    .sort((a, b) => Number(b.fav) - Number(a.fav) || a.d - b.d);
}

export const walkMin = (m: number) => Math.max(1, Math.round(walkSec(m) / 60));

/** The home's list: favorites first, then by minutes on foot; within a minute the station, then the stop with the most buses.
 *  Same-name stops go together: sharing a bus = the two sides of the road, else side by side = one side. A place counts when one of its stops is
 *  within HOME_M: the other side comes with it, or the place would look like a stop one way only. */
export function nearPlaces(me: LatLng, stops: NearStop[], station: NearStation | null, favIds: Set<string>): NearPlace[] {
  const cards = stopCards(me, stops, favIds), used = new Set<string>(), out: NearPlace[] = [];
  const take = (s: StopCard): StopCard[] => {
    used.add(s.id);
    const poles = cards.filter(o => !used.has(o.id) && o.name === s.name && distM(o, s) < POLE_M && !shareBus(o, s));
    poles.forEach(o => used.add(o.id));
    return [s, ...poles];
  };
  for (const s of cards) {
    if (used.has(s.id) || s.d > HOME_M) continue;
    const side = take(s), other = cards.filter(o => !used.has(o.id) && facing(o, s) && side.some(x => shareBus(o, x))).sort((a, b) => distM(s, a) - distM(s, b))[0];
    const sides = (other ? [side, take(other)] : [side]).sort((a, b) => a[0].d - b[0].d), all = sides.flat();
    out.push({ key: all.map(x => x.id).sort().join('+'), at: sides[0][0], d: sides[0][0].d, fav: all.some(x => x.fav), sides, st: null,
      far: sides.length > 1 && sides[1][0].d - sides[0][0].d >= SIDE_MIN_M });
  }
  if (station) {
    const at = station.exits.reduce<LatLng>((a, b) => (distM(b, me) < distM(a, me) ? b : a), station.exits[0] ?? station), d = distM(me, at);
    if (d <= (out.length ? HOME_M : LONE_STATION_M)) out.push({ key: STATION, at, d, fav: false, sides: [], far: false, st: station });
  }
  const buses = (p: NearPlace) => (p.st ? Infinity : new Set(p.sides.flat().flatMap(s => s.routes.map(r => r.id))).size);
  return out.sort((a, b) => Number(b.fav) - Number(a.fav) || walkMin(a.d) - walkMin(b.d) || Number(buses(b) > buses(a)) - Number(buses(a) > buses(b)) || a.d - b.d);
}

/** The two places most of a side's buses go to, in the order they pass them: "정부과천청사, 사당 쪽". */
export function headed(side: NearStop[]): string[] {
  const seen = new Map<string, { n: number; at: number }>();
  for (const s of side) for (const r of s.routes) (r.to ?? []).forEach((name, i) => { const x = seen.get(name) ?? seen.set(name, { n: 0, at: 0 }).get(name)!; x.n++; x.at += i; });
  const avg = (x: { n: number; at: number }) => x.at / x.n;
  return [...seen].sort(([, a], [, b]) => b.n - a.n || avg(a) - avg(b)).slice(0, 2).sort(([, a], [, b]) => avg(a) - avg(b)).map(([name]) => name);
}

/** "11-3안양" → "11-3" and the town, shown small; "2호선", "M6405" whole. */
export const routeParts = (no: string): [string, string] => {
  const m = /호선$/.test(no) ? null : /^(.*[^가-힣])([가-힣]+)$/.exec(no);
  return m ? [m[1], m[2]] : [no, ''];
};
/** The line in its round sign: "2호선" → "2", "신분당선" → "신분당". */
export const lineBadge = (name: string): string => /^(\d+)호선$/.exec(name)?.[1] ?? name.replace(/선$/, '');
