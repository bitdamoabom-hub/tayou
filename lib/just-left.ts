// 방금 떠난 버스: a stop's arrival list drops a bus the moment it leaves, so the screen remembers the one that was at the door for a
// few minutes and still offers 탔어요 for it. Plan: docs/superpowers/plans/2026-11-19-late-ride.md §1. Pure.
import type { Arrival } from './alert-logic.ts';

export const JUST_LEFT_MS = 3 * 60_000; // the server finds a known plate up to LATE_STOPS (3) past the stop: about this long
const PREV_MAX_MS = 90_000; // an older previous poll (page hidden, poll paused) can't tell when the bus left
const DOOR_SEC = 120;

export type LeftBus = { a: Arrival; at: number };

const atDoor = (a: Arrival) => a.locationNo1 !== null && a.locationNo1 <= 1 && a.predictTimeSec1 !== null && a.predictTimeSec1 < DOOR_SEC;

/** After a poll: each route's door bus of the previous poll that is not its first bus now (by plate) is kept, newest per route,
 *  for JUST_LEFT_MS. Buses without a plate are never kept: the server could only guess which one I'm on. */
export function busesJustLeft(kept: LeftBus[], prev: Arrival[], prevAt: number, next: Arrival[], now: number): LeftBus[] {
  const firstPlate = new Map(next.map(a => [a.routeId, a.plateNo1]));
  const out = new Map(kept.filter(k => now - k.at <= JUST_LEFT_MS && firstPlate.get(k.a.routeId) !== k.a.plateNo1).map(k => [k.a.routeId, k]));
  if (now - prevAt <= PREV_MAX_MS) {
    for (const a of prev) if (a.plateNo1 && atDoor(a) && firstPlate.get(a.routeId) !== a.plateNo1) out.set(a.routeId, { a, at: now });
  }
  return [...out.values()];
}
