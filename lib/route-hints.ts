// Server-side enrichment of route options with subway exit numbers and subway→subway fast-transfer car/doors.
// Pure so API routes and unit tests share the exact same logic.
import { distM, type LatLng } from './geo.ts';
import type { DirectOption } from './direct-route.ts';
import type { FastTransfer } from './fast-info.ts';
import { LINES } from './subway.ts';
import { nearestExit, type ExitsMap } from './subway-exits.ts';
import { matchKey } from './subway-stations.ts';
import type { Trip, TripLeg } from './transit-trips.ts';
import { transferDoor } from './trip-guide.ts';

type Ride = DirectOption | TripLeg;

/** Skip guessing an exit when the endpoint is essentially the station's own centre pin. */
const MIN_BOARD_M = 10;
const MIN_DEST_M = 40;

/** True when consecutive rides change between two subway lines inside the same station. */
export function isSameStationTransfer(prev: Ride, next: Ride): boolean {
  return prev.board.kind === 'subway' && next.board.kind === 'subway' && matchKey(prev.off.name) === matchKey(next.board.name);
}

/** Unique subway station names where any trip in `trips` transfers between two subway lines at the same station. */
export function transferStationNames(trips: Trip[]): string[] {
  const names = new Set<string>();
  for (const t of trips) {
    for (let i = 0; i + 1 < t.legs.length; i++) {
      const a = t.legs[i], b = t.legs[i + 1];
      if (isSameStationTransfer(a, b) && b.board.kind === 'subway') {
        names.add(b.board.name);
        names.add(a.off.name);
      }
    }
  }
  return [...names];
}

/** Attach nearest boarding/alighting exit numbers to direct subway options. */
export function attachDirectExits(options: DirectOption[], from: LatLng, to: LatLng, exits: ExitsMap): DirectOption[] {
  return options.map(o => {
    if (o.board.kind !== 'subway') return o;
    const boardPt = o.path[0] ? { lng: o.path[0][0], lat: o.path[0][1] } : null;
    const boardExit = o.walkIn > 0 && boardPt && distM(boardPt, from) >= MIN_BOARD_M
      ? nearestExit(exits, o.board.name, from) : null;
    const offExit = o.walkOut > 0 && distM(o.off, to) >= MIN_DEST_M
      ? nearestExit(exits, o.off.name, to) : null;
    if (!boardExit && !offExit) return o;
    return { ...o, ...(boardExit && { boardExit }), ...(offExit && { offExit }) };
  });
}

/** Attach exit numbers (street/bus ↔ subway, out-of-station transfers) and fast-transfer car/doors (in-station subway ↔ subway). */
export function attachTripHints(
  trips: Trip[],
  from: LatLng,
  to: LatLng,
  exits: ExitsMap,
  transfersByKey: Map<string, Omit<FastTransfer, 'stn'>[]>,
): Trip[] {
  return trips.map(trip => ({
    ...trip,
    legs: trip.legs.map((leg, i) => {
      if (leg.board.kind !== 'subway') return leg;
      const prev = i > 0 ? trip.legs[i - 1] : null;
      const next = i + 1 < trip.legs.length ? trip.legs[i + 1] : null;

      let boardExit: string | null = null;
      if (!prev) {
        const boardPt = leg.path[0] ? { lng: leg.path[0][0], lat: leg.path[0][1] } : null;
        if (trip.walkIn > 0 && boardPt && distM(boardPt, from) >= MIN_BOARD_M) {
          boardExit = nearestExit(exits, leg.board.name, from);
        }
      } else if (!isSameStationTransfer(prev, leg)) {
        boardExit = nearestExit(exits, leg.board.name, prev.off);
      }

      let offExit: string | null = null;
      let xferDoor: { car: number; door: number } | null = null;
      if (next) {
        if (isSameStationTransfer(leg, next) && next.board.kind === 'subway') {
          const rows = transfersByKey.get(matchKey(next.board.name)) ?? [];
          xferDoor = transferDoor(
            rows,
            LINES[leg.board.lineId]?.name ?? '',
            LINES[next.board.lineId]?.name ?? '',
            next.board.heading,
            leg.board.updn,
          );
        } else if (next.path[0]) {
          offExit = nearestExit(exits, leg.off.name, { lng: next.path[0][0], lat: next.path[0][1] });
        }
      } else if (leg.walkAfter > 0 && distM(leg.off, to) >= MIN_DEST_M) {
        offExit = nearestExit(exits, leg.off.name, to);
      }

      if (!boardExit && !offExit && !xferDoor) return leg;
      return {
        ...leg,
        ...(boardExit && { boardExit }),
        ...(offExit && { offExit }),
        ...(xferDoor && { xferDoor }),
      };
    }),
  }));
}

export type WalkHint = {
  /** Same-station subway→subway transfer: target line id and optional fast-transfer car/door. */
  xfer?: { toLineId: string; door: { car: number; door: number } | null };
  /** Subway exit number to leave after the previous ride. */
  leaveExit?: string;
  /** Subway exit number to enter before the next ride. */
  enterExit?: string;
};

/** Exit / transfer hints for the walk leading to ride `nextIdx` (or `null` for the final walk after the last ride).
 *  destIsSubway: suppress guessing an exit when the destination itself is a subway station pin. */
export function walkHint(rides: Ride[], nextIdx: number | null, destIsSubway = false): WalkHint {
  const prev = nextIdx === null ? rides[rides.length - 1] ?? null : nextIdx > 0 ? rides[nextIdx - 1] : null;
  const next = nextIdx === null ? null : rides[nextIdx] ?? null;
  if (prev && next && isSameStationTransfer(prev, next) && next.board.kind === 'subway') {
    const door = 'xferDoor' in prev ? prev.xferDoor ?? null : null;
    return { xfer: { toLineId: next.board.lineId, door } };
  }
  const leaveExit = prev && (next !== null || !destIsSubway) ? prev.offExit : undefined;
  const enterExit = next?.boardExit;
  return { ...(leaveExit && { leaveExit }), ...(enterExit && { enterExit }) };
}
