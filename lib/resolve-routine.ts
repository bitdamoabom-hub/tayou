// Resolves bus stop orders for a 1–2 leg TripOption and builds a RoutineBuilder 'go' prefill.
import { MAX_ALSO } from './alert-logic.ts';
import { findMySeq, type RouteStop } from './bus-position.ts';
import { wayStopSeq } from './bus-ride.ts';
import type { SetLeg } from './routine-set.ts';
import type { TripOption } from './trip-options.ts';
import { tripToRoutinePrefill, type BusLegSeqs } from './trip-routine.ts';

async function fetchStops(routeId: string): Promise<RouteStop[] | null> {
  const r = await fetch(`/api/routes/${routeId}/stops`).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json().catch(() => null);
  return Array.isArray(d?.data) ? (d.data as RouteStop[]) : null;
}

export async function resolveTripToRoutine(o: TripOption): Promise<SetLeg | null> {
  const busSeqs = new Map<number, BusLegSeqs>();
  for (const [idx, r] of o.rides.entries()) {
    if (r.board.kind !== 'bus') continue;
    const b = r.board;
    const stops = await fetchStops(b.routeId);
    if (!stops) return null;
    const boardSeq = findMySeq(stops, b.stationId, null);
    if (boardSeq === null) return null;
    const ahead = stops.filter(s => s.seq > boardSeq);
    const offSeq = wayStopSeq(ahead, r.off.name, r.off) ?? null;
    let also: BusLegSeqs['also'];
    if (idx === 0 && (r.routes?.length ?? 0) > 1) {
      const extras = r.routes!.filter(x => x.routeId !== b.routeId).slice(0, MAX_ALSO);
      const resolved = await Promise.all(extras.map(async x => {
        const xs = await fetchStops(x.routeId);
        const seq = xs ? findMySeq(xs, b.stationId, null) : null;
        return seq !== null ? { routeId: x.routeId, routeName: x.routeName, staOrder: seq } : null;
      }));
      also = resolved.filter((x): x is NonNullable<typeof x> => x !== null);
    }
    busSeqs.set(idx, { boardSeq, offSeq, also });
  }
  return tripToRoutinePrefill(o, busSeqs);
}
