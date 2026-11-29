// 길찾기 cards in one order (2026-11-27): straight rides and ways with changes, soonest there first. Used by lib/use-trip.ts.
import { catchSec, sortKey, totalSec, type DirectOption } from './direct-route.ts';
import { tripTiming, type TripTiming } from './transit-route.ts';
import type { Trip, TripLeg } from './transit-trips.ts';

export type WayTag = 'fast' | 'walk';
/** first: live seconds until the first ride I can catch (null = no live arrival); total: door to door (null = unknown, direct only);
 *  walk: seconds on foot in all; tags: 빠른 길 / 적게 걷기 (tagOptions). */
export type TripOption = { key: string; rides: (DirectOption | TripLeg)[]; first: number | null; total: number | null; estimated: boolean; walk: number; tags: WayTag[] }
  & ({ kind: 'direct'; o: DirectOption } | { kind: 'trip'; trip: Trip; timing: TripTiming });

type Secs = (b: Pick<DirectOption, 'board' | 'routes'>) => number[] | null;

/** secsOf: live arrival seconds at a ride's boarding stop (null = none yet). */
export function rankOptions(direct: DirectOption[], trips: Trip[], secsOf: Secs): TripOption[] {
  const d = direct.map(o => {
    const caught = catchSec(secsOf(o) ?? [], o.walkIn);
    const opt: TripOption = { kind: 'direct', o, key: o.key, rides: [o], first: caught, total: totalSec(o, caught), estimated: false, walk: o.walkIn + o.walkOut, tags: [] };
    return { opt, at: sortKey(o, caught) };
  });
  const t = trips.map(trip => {
    const timing = tripTiming(trip.walkIn, trip.legs, trip.legs.map(secsOf));
    const opt: TripOption = { kind: 'trip', trip, timing, key: trip.key, rides: trip.legs, first: timing.first, total: timing.total, estimated: timing.estimated,
      walk: trip.walkIn + trip.legs.reduce((s, l) => s + l.walkAfter, 0), tags: [] };
    return { opt, at: timing.total };
  });
  return tagOptions([...d, ...t].sort((a, b) => a.at - b.at).map(x => x.opt));
}

/** Cards in order, soonest first: the first is 빠른 길, the one walking least (the sooner on a tie) 적게 걷기. One card: no tags. */
export function tagOptions(opts: TripOption[]): TripOption[] {
  if (opts.length < 2) return opts;
  const least = opts.reduce((b, o, i) => (o.walk < opts[b].walk ? i : b), 0);
  return opts.map((o, i) => ({ ...o, tags: [...(i === 0 ? ['fast' as const] : []), ...(i === least ? ['walk' as const] : [])] }));
}
