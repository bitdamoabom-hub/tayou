// 길찾기 cards in one order (2026-11-27): straight rides and ways with changes, soonest there first. Used by lib/use-trip.ts.
import { catchSec, sortKey, totalSec, type DirectOption } from './direct-route.ts';
import { tripTiming, type TripTiming } from './transit-route.ts';
import type { Trip, TripLeg } from './transit-trips.ts';

/** first: live seconds until the first ride I can catch (null = no live arrival); total: door to door (null = unknown, direct only). */
export type TripOption = { key: string; rides: (DirectOption | TripLeg)[]; first: number | null; total: number | null; estimated: boolean }
  & ({ kind: 'direct'; o: DirectOption } | { kind: 'trip'; trip: Trip; timing: TripTiming });

type Secs = (b: Pick<DirectOption, 'board' | 'routes'>) => number[] | null;

/** secsOf: live arrival seconds at a ride's boarding stop (null = none yet). */
export function rankOptions(direct: DirectOption[], trips: Trip[], secsOf: Secs): TripOption[] {
  const d = direct.map(o => {
    const caught = catchSec(secsOf(o) ?? [], o.walkIn);
    const opt: TripOption = { kind: 'direct', o, key: o.key, rides: [o], first: caught, total: totalSec(o, caught), estimated: false };
    return { opt, at: sortKey(o, caught) };
  });
  const t = trips.map(trip => {
    const timing = tripTiming(trip.walkIn, trip.legs, trip.legs.map(secsOf));
    const opt: TripOption = { kind: 'trip', trip, timing, key: trip.key, rides: trip.legs, first: timing.first, total: timing.total, estimated: timing.estimated };
    return { opt, at: timing.total };
  });
  return [...d, ...t].sort((a, b) => a.at - b.at).map(x => x.opt);
}
