// Buses an arrivals row leaves out, for alerts (recorded 2026-12-25, docs/PROJECT_SUMMARY.md 3-69): the one still at the first stop, the one before
// Seoul's turnaround, the ones behind the last slot (Daejeon has one). Pure: the Worker brings the route's positions and timetable.
import { daySec, decide, HOP_SEC, LAST_MIN, nearStart, needSec, NO_BUS, routesOf, rowAt, slots, type AlertRow, type Arrival, type Bus } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { isDaejeonId } from './region.ts';

const TURN_SEC = 60; // a bus rests at the turnaround before it comes back
const QUICK_HOP = 30; // 마을버스 stops close together: 30 s apart

/** Seconds a stop from the first to the ord-th, metres apart in all: 20 at each and 6 m a second between (recorded 2026-12-25, 23 routes:
 *  off by 19% at the median, a flat 75 s by 27% and more than double on a 마을버스). null = no places in the DB. */
export const hopSec = (metres: number | null, ord: number) => (metres && ord > 1 ? Math.round(20 + metres / (ord - 1) / 6) : HOP_SEC);

/** Rows that can leave out a bus on the road. */
const hides = (arr: Arrival) => !!arr.turning || arr.locationNo2 !== null || isDaejeonId(arr.routeId);

/** The row has no bus for this alert but may leave one out: worth asking where the route's buses are. ord = the stop's order on the route. */
export function isBlind(a: AlertRow, arr: Arrival, ord: number): boolean {
  const d = decide(a, arr);
  return !d.notify && d.diff === null && ((a.kind === 'last' ? !!arr.turning : hides(arr)) || nearStart(ord, needSec(a), QUICK_HOP));
}

/** A route's day in bus_routes: headway in minutes, first and last departure "0430". hop: hopSec to the stop asked about. */
export type Service = { term: number | null; first: string | null; last: string | null; hop: number };

/** The row with the buses it leaves out: on the road behind its slots, and the next to leave the first stop by the headway. was = `left` from the look
 *  before: a bus can rest on the way (마포15 stands 8 minutes at its 3rd stop), so where it is now says too little about when it left. */
export function withUnseen(arr: Arrival, ord: number, buses: BusPos[], day: Service, time: string, was?: Arrival['left']): Arrival {
  const shown = slots(arr), on = shown.filter(b => b.loc !== null), far = on.at(-1), hop = day.hop, ride = (ord - 1) * hop;
  const same = (p: BusPos, b: Bus) => p.plate === b.plate || (!!p.veh && p.veh === b.veh);
  const road = buses.filter(p => p.seq > 1); // at stop 1 Seoul also lists the ones parked in the depot for hours
  const hidden: Bus[] = !hides(arr) ? [] : road // the two feeds can be a stop apart: right behind the last slot is that bus again
    .filter(p => ord - p.seq > (far?.loc ?? 0) + (arr.turning ? 0 : 1) && !same(p, shown[0])).sort((x, y) => y.seq - x.seq).map(p => {
      const loc = ord - p.seq, sec = far?.sec != null ? far.sec + (loc - far.loc!) * hop : loc * hop + (arr.turning ? TURN_SEC : 0);
      return { loc, sec, seat: p.seats, plate: p.plate, ...(p.veh && { veh: p.veh }), last: shown.some(b => b.last && same(p, b)) };
    });
  const standing = arr.more ?? [];
  // The next one leaves a headway after the last one left: the timetable's, or the average of the first three gaps on the road when that is shorter
  // (early costs a wait, late misses the bus). Without a timetable, whatever gaps there are.
  const gone = [...new Set([...road.map(p => p.seq), ...on.map(b => ord - b.loc!), ...standing.map(() => 1)])].filter(s => s >= 1).sort((x, y) => x - y);
  const k = Math.min(3, gone.length - 1), gap = k > 0 ? ((gone[k] - gone[0]) / k) * HOP_SEC : 0, term = (day.term ?? 0) * 60 || gap;
  const now = daySec(time), last = day.last ? daySec(day.last) : Infinity;
  const newest = standing.length ? undefined : [...road].sort((x, y) => x.seq - y.seq).find(p => p.seq - gone[0] <= 1);
  const ago = Math.max(((newest?.seq ?? gone[0]) - 1) * HOP_SEC, was && was.plate === newest?.plate && was.seq <= newest.seq ? now - was.at : 0);
  const go = gone.length ? (k === 3 ? Math.min(term, gap) : term) - ago : day.first ? daySec(day.first) - now : Infinity;
  const due: Bus[] = go > -term && go < Infinity && now + go <= last + term / 2 ? [{ loc: ord - 1, sec: Math.max(0, go) + ride, seat: null, plate: null, waiting: true }] : [];
  const lastSec = (arr.lastAt ?? last + ride) - now;
  return { ...arr, hop, ...(newest && { left: { plate: newest.plate, seq: newest.seq, at: now - ago } }), more: [...hidden, ...standing, ...due], ...(lastSec > 0 && lastSec < Infinity && nearStart(ord, LAST_MIN * 60, hop) && { lastSec }) };
}

/** A stop's rows with what they leave out, for the alerts that see no bus in them. ask: where the route's buses are (when wanted) and its day; null = not read, the row stays.
 *  was: `left` of each route from the look before. */
export async function fillUnseen(watch: { row: AlertRow; staOrder: number }[], arrivals: Arrival[], time: string,
  ask: (routeId: number, ord: number, buses: boolean) => Promise<{ buses: BusPos[]; day: Service } | null>, was: Record<string, Arrival['left']> = {}): Promise<Arrival[]> {
  const out = [...arrivals], done = new Set<Arrival>();
  // 막차 after the others: near the first stop it needs the timetable alone, and a row is filled once.
  for (const w of [...watch].sort((x, y) => Number(x.row.kind === 'last') - Number(y.row.kind === 'last'))) for (const r of routesOf(w.row)) {
    const ord = r.staOrder ?? w.staOrder, own = rowAt(out, { routeId: r.routeId, staOrder: ord });
    const row = own ?? { ...NO_BUS, routeId: r.routeId, routeName: r.routeName, routeDestName: '', staOrder: ord }; // a feed may leave out a route with no bus coming
    if (!(ord > 0) || done.has(row) || !isBlind(w.row, row, ord)) continue;
    const got = await ask(r.routeId, ord, w.row.kind !== 'last' || !!row.turning);
    if (!got) continue;
    const full = withUnseen(row, ord, got.buses, got.day, time, was[r.routeId]);
    out[own ? out.indexOf(own) : out.length] = full;
    done.add(full);
  }
  return out;
}
