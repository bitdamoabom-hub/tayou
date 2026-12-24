// The 역 화면's track panel (components/SubwaySign.tsx): the panel's colours from the line's one colour, where a train is drawn beside
// my station and the word it gets (진입·도착·출발). Design: docs/design/subway-samples-2026-12-24/night.html
import type { Leg } from './subway-motion.ts';
import type { LiveTrain } from './subway-live.ts';

type Rgb = number[];
const NIGHT: Rgb = [8, 16, 30], WHITE: Rgb = [255, 255, 255], INK: Rgb = [11, 22, 38];
const rgb = (h: string): Rgb => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
const lum = (c: Rgb) => c.map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
/** WCAG contrast of two colours. */
export const contrast = (a: Rgb, b: Rgb): number => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** Panel colours: as much of the line's colour as white station names stay readable on; a dark line's rail is lightened (1호선, 경강). */
export function lineTone(hex: string, strong = 0.68) {
  const line = rgb(hex);
  let k = strong;
  while (contrast(WHITE, mix(line, NIGHT, k)) < 6.2) k -= 0.02;
  const mid = mix(line, NIGHT, k * 0.75);
  let rail = line, t = 1;
  while (contrast(rail, mid) < 3 && t > 0.1) rail = mix(line, WHITE, t -= 0.05);
  return { line, top: mix(line, NIGHT, k), mid, low: mix(line, NIGHT, k * 0.42), rail, on: contrast(WHITE, line) >= 3 ? WHITE : INK };
}
const css = (c: Rgb) => `rgb(${c.join(' ')})`;
export function toneVars(hex: string, strong?: number): Record<`--${string}`, string> {
  const t = lineTone(hex, strong);
  return { '--lc': hex, '--top': css(t.top), '--low': css(t.low), '--rail': css(t.rail), '--on': css(t.on) };
}

const WORD = /입구|역사|문화|공원|디지털|미디어|시티|단지|종합|운동장|사거리|삼거리|경기장|터미널|\d터미널|로데오|시민의숲|병원|병무청|벤처|타운|보국문|화물|청사|국제|도시|인더스|파크|민주묘지|\d가$/g;
/** A Korean station name in lines of at most `max` letters, cut between words: 동대문역사문화공원 → 동대문 / 역사문화 / 공원. */
export function nameLines(name: string, max: number): string[] {
  if (name.length <= max) return [name];
  const words = name.replace(WORD, ' $& ').split(' ').filter(Boolean)
    .flatMap(w => (w.length > max ? [w.slice(0, Math.ceil(w.length / 2)), w.slice(Math.ceil(w.length / 2))] : [w]));
  const out = [''];
  for (const w of words) if (out[out.length - 1].length + w.length <= max) out[out.length - 1] += w; else out.push(w);
  return out.filter(Boolean);
}

/** Stations drawn each side of mine. */
export const SIDE = 3;
const AT = [0, 17.5, 31, 43, 56, 69]; // % from the middle: the stretch beside my station is the longest
/** Left offset (%) of a spot `rel` stations right of mine. */
export function signX(rel: number): number {
  const a = Math.min(Math.abs(rel), AT.length - 1), i = Math.min(AT.length - 2, Math.floor(a));
  return 50 + Math.sign(rel) * (AT[i] + (AT[i + 1] - AT[i]) * (a - i));
}

/** The loop's trains start over at the top of the rows once they have left the last one: `loop` = rows[0] comes right after mine. */
export type SignView = { rows: string[]; mine: number; loop?: boolean; after?: string[] };
export const pastMine = (v: SignView, p: number) => (v.loop && p < v.mine / 2 ? p + v.mine + 1 : p) - v.mine;

export type SignState = '진입' | '도착' | '출발' | null;
/** Where a train is drawn (stations past mine, minus = still coming) and its word. `p` is its row now (useLineView place).
 *  진입 stops short of the platform and 출발 starts beyond it, so the three never look alike. The position feed's own status decides;
 *  the Korail stretch never sends 출발, so there it is the dwell running out. */
export function signSpot(leg: Leg, sttus: LiveTrain['sttus'] | undefined, p: number, v: SignView, now: number): { rel: number; state: SignState; moving: boolean } {
  const moving = !('at' in leg) && now >= leg.t;
  const rel = pastMine(v, p);
  if (('at' in leg ? leg.at : leg.a) === v.mine) {
    if (moving) return { rel: 0.25 + 0.75 * Math.max(0, rel), state: '출발', moving };
    return sttus === '0' ? { rel: -0.25, state: '진입', moving: true } : { rel: 0, state: '도착', moving };
  }
  if (rel > -1 && rel < 0) return { rel: -0.55 - 0.45 * Math.max(0, (-rel - 0.15) / 0.85), state: null, moving };
  return { rel, state: null, moving };
}

/** Rows past mine for the "has it left" checks (passedMine, justPassed): a train the feed says 출발 has left, however little it has moved. */
export const leftRow = (t: { leg: Leg; st?: LiveTrain['sttus'] }, p: number, mine: number, passedAt: number): number =>
  (t.st === '2' && 'a' in t.leg && t.leg.a === mine ? Math.max(p, mine + passedAt) : p);

/** The names beside my station, nearest first: from the direction whose trains come that way, else where the other's trains go next. */
export function sideNames(coming: SignView | null, going: SignView | null): string[] | null {
  if (!coming && !going) return null;
  const up = coming ? coming.rows.slice(Math.max(0, coming.mine - SIDE), coming.mine).reverse() : [];
  return up.length ? up : going?.after ?? [];
}
