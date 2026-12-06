// 길찾기 단계별 안내 (2026-11-29, user: 처음 쓰는 외국인도 내비게이션처럼): one way as steps — walk, get on, ride, …, there — and
// when GPS says a step is done. Pure. Spec: docs/superpowers/specs/2026-11-29-trip-guide-design.md
import { distM } from './geo.ts';
import type { Place } from './attractions.ts';
import type { FastTransfer } from './fast-info.ts';
import { matchKey } from './subway-stations.ts';
import type { TripOption } from './trip-options.ts';
import type { DirectOption } from './direct-route.ts';
import type { TripLeg } from './transit-trips.ts';
import type { TransferNext } from './routine-transfer.ts';

type Ride = DirectOption | TripLeg;
/** station: a subway station (its point is the middle of the station, the exits far: a wider circle). */
export type GuidePoint = { name: string; lng: number; lat: number; station: boolean };
/** walk.next: the ride the walk goes to (an index into o.rides), null for the last walk; ride: an index into o.rides. */
export type GuideStep =
  | { kind: 'walk'; to: GuidePoint; sec: number; next: number | null }
  | { kind: 'board'; ride: number }
  | { kind: 'ride'; ride: number; off: GuidePoint }
  | { kind: 'end'; to: GuidePoint };

/** Where a ride is boarded: the first point of its path (board → off). */
const boardPoint = (r: Ride): GuidePoint => ({ name: r.board.kind === 'bus' ? r.board.stationName : r.board.name,
  lng: r.path[0][0], lat: r.path[0][1], station: r.board.kind === 'subway' });

/** The way's steps in order; a walk of 0 s (a change at the same stop) is left out. */
export function guideSteps(o: TripOption, to: Place): GuideStep[] {
  const rides = o.rides;
  const walks = o.kind === 'direct' ? [o.o.walkIn, o.o.walkOut] : [o.trip.walkIn, ...o.trip.legs.map(l => l.walkAfter)];
  const end: GuidePoint = { name: to.name, lng: to.lng, lat: to.lat, station: false };
  const steps: GuideStep[] = [];
  rides.forEach((r, i) => {
    if (walks[i] > 0) steps.push({ kind: 'walk', to: boardPoint(r), sec: walks[i], next: i });
    steps.push({ kind: 'board', ride: i }, { kind: 'ride', ride: i, off: { ...r.off, station: r.board.kind === 'subway' } });
  });
  if (walks[rides.length] > 0) steps.push({ kind: 'walk', to: end, sec: walks[rides.length], next: null });
  steps.push({ kind: 'end', to: end });
  return steps;
}

/** How near counts as there: 50 m for a stop or the destination, 150 m for a station. */
export const radiusOf = (p: GuidePoint) => (p.station ? 150 : 50);

/** A walk or a ride is done when I'm inside its point's circle — never on a fix less sure than the circle (it would skip a step). */
export function arrivedAt(step: GuideStep, pos: { lng: number; lat: number; accuracy: number }): boolean {
  const p = step.kind === 'walk' ? step.to : step.kind === 'ride' ? step.off : null;
  return !!p && pos.accuracy <= radiusOf(p) && distM(pos, p) <= radiusOf(p);
}

/** The car and door nearest the change from fromLine to toLine (toward toNext). When fromUpdn is given, matches rows for
 *  that arrival direction (or blank-end rows valid for the unnamed/both directions) before falling back to unique-door agreement. */
export function transferDoor(
  rows: Omit<FastTransfer, 'stn'>[],
  fromLine: string,
  toLine: string,
  toNext: string,
  fromUpdn?: string,
): { car: number; door: number } | null {
  const nextKey = matchKey(toNext);
  const base = rows.filter(r => r.line === fromLine && r.toLine === toLine && matchKey(r.toNext) === nextKey);
  if (!base.length) return null;
  if (fromUpdn) {
    const exact = base.filter(r => r.updn === fromUpdn);
    if (exact.length) return { car: exact[0].car, door: exact[0].door };
    const blank = base.filter(r => !r.end && !r.updn);
    if (blank.length) return { car: blank[0].car, door: blank[0].door };
    // Don't guess a door from rows explicitly tagged for the opposite direction.
    const unknown = base.filter(r => !r.updn);
    if (!unknown.length) return null;
    const uDoors = new Set(unknown.map(r => `${r.car}-${r.door}`));
    if (uDoors.size !== 1) return null;
    const [car, door] = [...uDoors][0].split('-').map(Number);
    return { car, door };
  }
  const doors = new Set(base.map(r => `${r.car}-${r.door}`));
  if (doors.size !== 1) return null;
  const [car, door] = [...doors][0].split('-').map(Number);
  return { car, door };
}

/** What a 탔어요 on leg i sends so the 하차 알림 names the next ride (subscribers only, the server checks): none after the last leg.
 *  A bus off.seq stays null here: BusRideSheet fills it with the stop the rider picked. */
export function tripTransfer(legs: TripLeg[], i: number): { off: { name: string; seq: number | null; lng: number; lat: number }; walk: number; next: TransferNext } | null {
  if (i >= legs.length - 1) return null;
  return { off: { ...legs[i].off, seq: null }, walk: Math.min(30, Math.max(1, Math.ceil(legs[i].walkAfter / 60))), next: legs[i + 1].board };
}

export const TRIP_KEY = 'tayou:tripTransfer';
/** The way's next ride, stashed in sessionStorage by 탔어요 on a subway leg before the station screen opens: only for that train
 *  (same line, direction, station) — another train's 탔어요 must not carry it. */
export function takeStashed(raw: string | null, ride: { lineId: string; updn: string; board: string }): object | null {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return v && v.lineId === ride.lineId && v.updn === ride.updn && v.board === ride.board ? v.transfer ?? null : null;
  } catch { return null; }
}
