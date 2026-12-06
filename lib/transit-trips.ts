// 길찾기 2단계: a computed way (lib/transit-route.ts Journey) as the screen shows it. Boards use the routine types, so the screen
// reads each leg's live arrivals with nextUrl / nextSecs like step 1. Plan: docs/superpowers/plans/2026-11-27-transfer-routing.md
import type { TransferNext } from './routine-transfer.ts';
import { pathPoint, regionFor, type Path } from './direct-route.ts';
import type { Net } from './transit-graph.ts';
import { sameLegRoutes, type Journey } from './transit-route.ts';

export type TripLeg = {
  board: TransferNext; off: { name: string; lng: number; lat: number };
  ride: number; stops: number; headway: number; walkAfter: number; // seconds
  path: Path; // board → off, every stop ridden
  color?: string; routes?: { routeId: string; routeName: string }[]; // bus: every route between the same two stops
  boardExit?: string; // subway: nearest exit number to enter (from street, bus stop, or out-of-station transfer)
  offExit?: string; // subway: nearest exit number to leave (toward bus stop, out-of-station transfer, or destination)
  xferDoor?: { car: number; door: number }; // subway→subway same-station transfer: car and door nearest the passage
};
export type Trip = { key: string; walkIn: number; legs: TripLeg[] };

/** names: bus stop id → name from the DB; a trip through a stop it doesn't know (gone since the graph was built) is dropped. */
export function toTrips(net: Net, js: Journey[], names: Map<string, string>, minuteOfDay: number): Trip[] {
  return js.flatMap(j => {
    const legs: TripLeg[] = [];
    for (const l of j.legs) {
      const R = net.routes[l.route], on = net.stops[l.board], off = net.stops[l.off];
      const offName = off.bus ? names.get(off.bus.id) : off.sub?.name;
      if (!offName) return [];
      const base = { off: { name: offName, lng: off.lng, lat: off.lat }, ride: R.cum[l.offPos] - R.cum[l.boardPos], stops: l.offPos - l.boardPos,
        headway: R.headway, walkAfter: l.walkAfter, path: R.stops.slice(l.boardPos, l.offPos + 1).map(i => pathPoint(net.stops[i])) };
      if (on.bus) {
        const name = names.get(on.bus.id);
        if (!name) return [];
        const regions = [...(on.bus.rg & 1 ? ['gg'] : []), ...(on.bus.rg & 2 ? ['seoul'] : []), ...(on.bus.rg & 4 ? ['dj'] : [])];
        const routes = [l.route, ...sameLegRoutes(net, l, minuteOfDay).filter(r => r !== l.route)]
          .map(r => ({ routeId: net.routes[r].id, routeName: net.routes[r].name }));
        legs.push({ ...base, routes, board: { kind: 'bus', region: regionFor({ regions }, R.inSeoul), stationId: on.bus.id, stationName: name, routeId: R.id, routeName: R.name } });
      } else if (on.sub) {
        // heading: the next station on this train's path, like headingOf in step 1
        const heading = net.stops[R.stops[l.boardPos + 1]]?.sub?.name ?? off.sub?.name ?? '';
        legs.push({ ...base, color: R.color, board: { kind: 'subway', name: on.sub.name, lineId: on.sub.line, updn: R.updn!, heading: heading.replace(/\(.*\)$/, '') } });
      }
    }
    return [{ key: `trip:${j.legs.map(l => `${net.routes[l.route].id}@${l.board}`).join('>')}`, walkIn: j.walkIn, legs }];
  });
}
