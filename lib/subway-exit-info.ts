// What each exit of a station leads to (탑승 페이지, 내린 뒤): places from TAGO 지하철정보, buses from our own stops and routes.
// Built by scripts/import-subway-exit-info.ts into lib/subway-exit-info.json, read by /api/subway/exits.
import { compareExitNo } from './escalators.ts';
import { distM, type LatLng } from './geo.ts';
import type { Tone } from './near-stops.ts';

export type StationExit = { no: string; lines: string[]; at: string[] }; // lines: LINES ids whose side of the station has it
export type ExitBus = { no: string; tone: Tone; exits: string[] };
export type ExitInfo = { exits: StationExit[]; buses: ExitBus[] };

const EXIT_NO = /^\d{1,2}(-\d{1,2})?$/;
const BIG = /대학교|병원|시장|공원|시청|구청|군청|도서관|박물관|미술관|백화점|아울렛|극장|CGV|메가박스|롯데시네마|몰$|거리|타워|법원|터미널|경기장|체육관|아트센터|예술|궁$|호텔|이마트|홈플러스/;
const SMALL = /은행|농협|신협|금고|아파트|APT|오피스텔|빌라|빌딩|주차장|치안센터|지구대|출장소|대리점/;
const rank = (p: string) => (SMALL.test(p) ? 2 : BIG.test(p) ? 0 : 1);

/** The two places people know best at an exit: "기업은행(이수역지점)" loses its bracket, banks and flats go last. */
export function exitPlaces(raw: string[]): string[] {
  const clean = raw.map(p => p.replace(/\([^)]*\)?/g, '').replace(/\s+/g, ' ').trim()).filter(p => p && p.length <= 18);
  return [...new Set(clean)].map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).slice(0, 2).map(x => x.p);
}

export type BusStop = LatLng & { routes: { no: string; tone: Tone }[] };
type ExitAt = LatLng & { no: string };
export const EXIT_STOP_M = 250;
/** TAGO's own list says where a bus stops, but a third of it is out of date (2026-12-26: 6,300 of 18,900 no longer come near the station). */
const LISTED_M = 300;

/** Every bus at the station with its exits: TAGO's exits where one of the bus's stops is still by them, else the exit nearest to each stop.
 *  shortcut: nearest is a straight line and may be across the road (right for 90% of the buses TAGO also lists); use walking distance if people say so. */
export function busesByExit(exits: ExitAt[], stops: BusStop[], listed: { exit: string; bus: string }[]): ExitBus[] {
  const near = new Map<string, { tone: Tone; exits: Set<string>; stops: LatLng[] }>();
  for (const s of stops) {
    const [e] = exits.map(x => ({ no: x.no, d: distM(x, s) })).sort((a, b) => a.d - b.d);
    if (!e || e.d > LISTED_M) continue;
    for (const r of s.routes) {
      const b = near.get(r.no) ?? near.set(r.no, { tone: r.tone, exits: new Set(), stops: [] }).get(r.no)!;
      b.stops.push(s);
      if (e.d <= EXIT_STOP_M) b.exits.add(e.no);
    }
  }
  return [...near].flatMap(([no, b]) => {
    const said = listed.filter(l => l.bus.replace(/\(.*\)$/, '').trim() === no).map(l => l.exit)
      .filter(x => exits.some(e => e.no === x && b.stops.some(s => distM(e, s) <= LISTED_M)));
    const by = [...new Set(said.length ? said : b.exits)].sort(compareExitNo);
    return by.length ? [{ no, tone: b.tone, exits: by }] : [];
  }).sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
}

/** Exits on my line's side first; the others only when asked for. A station whose sides TAGO doesn't tell apart shows all. */
export function mySide(info: ExitInfo, lineId: string): { near: StationExit[]; far: StationExit[] } {
  const near = info.exits.filter(e => e.lines.includes(lineId));
  return near.length ? { near, far: info.exits.filter(e => !e.lines.includes(lineId)) } : { near: info.exits, far: [] };
}

/** TAGO rows of one station's lines → its exits with places, in number order. */
export function exitsOf(rows: { lineId: string; places: [exit: string, place: string][] }[]): StationExit[] {
  const by = new Map<string, { lines: Set<string>; at: string[] }>();
  for (const r of rows) for (const [no, place] of r.places) {
    if (!EXIT_NO.test(no)) continue;
    const e = by.get(no) ?? by.set(no, { lines: new Set(), at: [] }).get(no)!;
    e.lines.add(r.lineId); e.at.push(place);
  }
  return [...by].map(([no, e]) => ({ no, lines: [...e.lines], at: exitPlaces(e.at) })).sort((a, b) => compareExitNo(a.no, b.no));
}
