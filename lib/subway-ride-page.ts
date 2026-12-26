// The 탑승 화면 (components/RidePage.tsx): the ride kept on this phone, which of its three states shows, and the doors near each way out.
// Kept here because the Worker deletes the server's row with the 하차 push, a minute before the door and the exit are needed.
import { FACILITIES, type Facility, type FastExit, type FastTransfer } from './fast-info.ts';
import { CARS } from './platform-view.ts';
import { matchKey } from './subway-stations.ts';
import { ARRIVE_LEAD_SEC, type Before, type RideLook } from './subway-ride.ts';

type ServerRide = { lineId: string; updn: string; trainNo: string; destName: string; before: Before };
/** due: when my station was last expected; done: when I got off; car: the one I said I'm in; term: where the train ends;
 *  out: the way out picked and its door, ["계단", "9-2"], for the band (RideBand.tsx). */
export type RideKept = ServerRide & { at: number; term?: string; due?: number; done?: number; car?: number; out?: [string, string] };

const KEY = 'tayou.ride', MIN = 60_000;
/** Fired on window when the kept ride changes. */
export const RIDE_EVENT = 'tayou:ride';
/** The exits stay up this long after getting off. */
const AFTER_MS = 15 * MIN;
/** A train the feed lost counts as arrived this long after it was due. */
const LOST_MS = MIN;
/** Due this much later than last seen: a loop train (2호선, 85 min a lap) that passed my station while the screen was off. */
const LAP_MS = 45 * MIN;
const LONGEST_MS = 180 * MIN; // the server's ride lasts as long

export const alive = (r: RideKept, now: number): boolean =>
  (r.done ? now - r.done < AFTER_MS : r.due ? now - r.due < AFTER_MS + LOST_MS : now - r.at < LONGEST_MS);
export function readRide(now = Date.now()): RideKept | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as RideKept | null;
    return r && alive(r, now) ? r : null;
  } catch { return null; }
}
export function keepRide(r: RideKept | null): void {
  try { if (r) localStorage.setItem(KEY, JSON.stringify(r)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  dispatchEvent(new Event(RIDE_EVENT));
}
/** How much of the ride is behind me, by the clock (0 to 1): from 탔어요 to when my station is due. */
export const rideShare = (r: Pick<RideKept, 'at' | 'due'>, now: number): number => (r.due && r.due > r.at ? Math.min(1, Math.max(0, (now - r.at) / (r.due - r.at))) : 0);
/** "불암산(당고개)" → "불암산": beside its own line the name in brackets isn't needed. */
export const bareName = (n: string): string => n.replace(/\(.*\)$/, '');
/** The server's ride with what this phone knows of it; one started on another phone starts blank here. */
export const joinRide = (s: ServerRide, kept: RideKept | null, now = Date.now()): RideKept => {
  const same = kept && (['lineId', 'updn', 'trainNo', 'destName'] as const).every(k => kept[k] === s[k]);
  const { lineId, updn, trainNo, destName, before } = s;
  return { ...(same ? kept : { at: now }), lineId, updn, trainNo, destName, before };
};

export type Phase = 'ride' | 'near' | 'after';
/** look: the feed's word on my train (null = it isn't in there now: the last due time counts on); asked: the first answer (or error) is in. */
export function ridePhase(r: Pick<RideKept, 'due' | 'done'>, look: RideLook | null, now: number, asked = true): Phase {
  if (r.done || look?.there || (look && r.due && look.due - r.due > LAP_MS)) return 'after';
  if (look) return !look.waiting && look.due - now <= ARRIVE_LEAD_SEC * 1000 ? 'near' : 'ride';
  if (!r.due || r.due - now > ARRIVE_LEAD_SEC * 1000) return 'ride';
  return asked && now > r.due + LOST_MS ? 'after' : 'near';
}
/** Minutes to say: never under a minute a stop while the train stands at a platform (its due time slips). */
export const leftMin = (r: Pick<RideKept, 'due'>, look: RideLook | null, now: number): number | null => {
  const due = look && !look.there ? look.due : r.due;
  if (!due) return null;
  return Math.max(1, Math.round(Math.max(due - now, look && !look.there && look.waiting ? (look.stops - 1) * MIN : 0) / MIN));
};

export type Door = { car: number; door: number };
/** One way out of the train: a facility, or a line to change to (toward: its next stations, when its directions use different doors). */
export type Goal = { key: string; facility?: Facility; line?: string; toward?: string[]; doors: Door[] };
const byDoor = (a: Door, b: Door) => a.car - b.car || a.door - b.door;
const uniqDoors = (rows: Door[]): Door[] => [...new Map(rows.map(r => [`${r.car}-${r.door}`, { car: r.car, door: r.door }])).values()].sort(byDoor);

/** The doors for getting off a train of this line going updn: next / prev = the stations after and before mine on its way (next undefined at a terminus). */
export function rideGoals(exits: Omit<FastExit, 'stn'>[], transfers: Omit<FastTransfer, 'stn'>[], at: { line: string; updn: string; next?: string; prev?: string }): Goal[] {
  const same = (a: string, b?: string) => !!b && matchKey(a) === matchKey(b);
  const here = exits.filter(r => r.line === at.line), named = here.filter(r => same(r.toward, at.next));
  const mine = named.length ? named : here.filter(r => !same(r.toward, at.prev)); // a branch or a terminus: any way but back
  const trs = transfers.filter(r => r.line === at.line), told = trs.filter(r => r.updn === at.updn);
  const change = told.length ? told : trs.filter(r => !r.updn && !r.end && !r.toward); // the file leaves one direction's 종착역 blank
  return [
    ...(['계단', '에스컬레이터', '엘리베이터'] as const satisfies readonly Facility[]).flatMap(f => { const doors = uniqDoors(mine.filter(r => r.facility === f)); return doors.length ? [{ key: f, facility: f, doors }] : []; }),
    ...[...new Set(change.map(r => r.toLine))].flatMap((line): Goal[] => {
      const rows = change.filter(r => r.toLine === line), ways = [...new Set(rows.map(r => r.toNext))];
      const doorsOf = (n: string) => uniqDoors(rows.filter(r => r.toNext === n)), id = (n: string) => doorsOf(n).map(d => `${d.car}-${d.door}`).join();
      const sets = [...new Set(ways.map(id))];
      return sets.map(s => { const to = ways.filter(n => id(n) === s); return { key: `${line} ${s}`, line, doors: doorsOf(to[0]), ...(sets.length > 1 && { toward: to.filter(Boolean) }) }; });
    }),
  ];
}
/** Of several doors, the one nearest to the car I'm in. */
export const nearestDoor = (doors: Door[], car?: number): Door => (car ? [...doors].sort((a, b) => Math.abs(a.car - car) - Math.abs(b.car - car) || byDoor(a, b))[0] : doors[0]);

const BRANCH = /^(용답|신답|용두|신설동|도림천|양천구청|신정네거리|까치산)/; // 2호선 지선: 4 and 6 cars
/** Cars of the train, on the lines where door numbers count from the front whichever way it goes (1~8호선: the numbers mirror between the two directions
 *  at 289 of 309 station lines, and the transfer doors lie on the side of the other line's exits). null = say the door's number only. */
export const carsOf = (line: string, station: string, doors: Door[] = []): number | null => {
  const n = /^[1-8]호선$/.test(line) && !(line === '2호선' && BRANCH.test(station)) ? CARS[line] : null;
  return n && doors.every(d => d.car <= n) ? n : null;
};
const NTH = ['', '첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
/** "뒤에서 두 번째 칸, 두 번째 문" (a phrase never breaks inside), or "9번 칸 2번 문" where the front isn't known. */
export function doorWords(d: Door, cars: number | null): string {
  if (!cars) return `${d.car}번 칸 ${d.door}번 문`;
  const car = d.car === 1 ? '맨 앞 칸' : d.car === cars ? '맨 뒤 칸' : d.car > cars / 2 ? `뒤에서 ${NTH[cars + 1 - d.car]} 번째 칸` : `앞에서 ${NTH[d.car]} 번째 칸`;
  const door = d.door === 1 ? '맨 앞 문' : d.door === 4 ? '맨 뒤 문' : `${NTH[d.door]} 번째 문`;
  return [car, door].map(x => x.replaceAll(' ', '\u00a0')).join(', ');
}
