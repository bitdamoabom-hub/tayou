// Home's "내 버스": which bus at a stop the user most likely needs now, which stop to open on, and the mini strip's rows.
// Pure. Spec: docs/superpowers/specs/2026-11-15-home-my-bus-design.md §1–2, §8.
import type { Arrival } from './alert-logic.ts';
import type { AlertItem } from './alerts-client.ts';
import type { RouteStop } from './bus-position.ts';

export type MyBusPick = { arrival: Arrival; reason: 'alert' | 'pinned' | 'soonest'; alert?: AlertItem };

export const hasInfo = (a: Arrival) => a.locationNo1 !== null || a.predictTimeSec1 !== null;

const at = (a: AlertItem, s: { region: string; id: string }) => a.kind !== 'last' && a.region === s.region && a.station_id === s.id;
const soonest = (list: Arrival[]) => {
  const timed = list.filter(a => a.predictTimeSec1 !== null);
  const pool = timed.length ? timed : list.filter(a => a.locationNo1 !== null);
  const key = (a: Arrival) => (timed.length ? a.predictTimeSec1! : a.locationNo1!);
  return pool.reduce<Arrival | null>((best, a) => (!best || key(a) < key(best) ? a : best), null);
};

/** The alert watches this route: its own, or one of a routine leg's extra buses. */
export const watches = (a: AlertItem, routeId: number) => a.route_id === String(routeId) || !!a.also_routes?.some(x => x.routeId === routeId);

/** watching = the user's alerts already filtered to status 'watching'. Order: alert now → ★ pinned → soonest. */
export function pickMyBus(arrivals: Arrival[], stop: { region: string; id: string; pinned?: number }, watching: AlertItem[]): MyBusPick | null {
  const live = arrivals.filter(hasInfo);
  const alerted = watching.filter(a => at(a, stop));
  const byAlert = soonest(live.filter(r => alerted.some(a => watches(a, r.routeId))));
  if (byAlert) return { arrival: byAlert, reason: 'alert', alert: alerted.find(a => watches(a, byAlert.routeId)) };
  const pinned = live.find(r => r.routeId === stop.pinned);
  if (pinned) return { arrival: pinned, reason: 'pinned' };
  const first = soonest(live);
  return first && { arrival: first, reason: 'soonest' };
}

/** "region:id" of the first favorite with an alert being watched right now; null = keep the default. */
export function pickStartStop(favorites: { region: string; id: string }[], watching: AlertItem[]): string | null {
  const f = favorites.find(s => watching.some(a => at(a, s)));
  return f ? `${f.region}:${f.id}` : null;
}

export type StripRow = { kind: 'stop'; stop: RouteStop; mine: boolean } | { kind: 'gap'; count: number };

/** Bus stop → my stop, at most 6 rows: all of them when ≤ 5 apart, else the bus's stop, "… N", and my last 3. */
export function stripRows(stops: RouteStop[], busSeq: number, mySeq: number): StripRow[] {
  const row = (seq: number): StripRow[] => {
    const s = stops.find(x => x.seq === seq);
    return s ? [{ kind: 'stop', stop: s, mine: seq === mySeq }] : [];
  };
  if (mySeq - busSeq <= 5) return Array.from({ length: mySeq - busSeq + 1 }, (_, i) => row(busSeq + i)).flat();
  return [...row(busSeq), { kind: 'gap', count: mySeq - busSeq - 3 }, ...row(mySeq - 2), ...row(mySeq - 1), ...row(mySeq)];
}

/** The row kinds stripRows draws for a bus `loc` stops away: a placeholder of the same height while the strip loads. */
export function stripShape(loc: number): StripRow['kind'][] {
  return loc <= 5 ? Array.from({ length: loc + 1 }, () => 'stop') : ['stop', 'gap', 'stop', 'stop', 'stop'];
}

export function splitNoInfo(arrivals: Arrival[]): { live: Arrival[]; noInfo: Arrival[] } {
  return { live: arrivals.filter(hasInfo), noInfo: arrivals.filter(a => !hasInfo(a)) };
}

/** The bus the hero follows: the arrival's plate; else (plate formats differ) the one as many stops away as the arrival says; else the nearest. */
export function heroBus<T extends { plate: string | null; left: number }>(coming: T[], plate: string | null, loc: number | null): T | null {
  const byPlate = plate ? coming.find(b => b.plate === plate) : undefined;
  if (byPlate) return byPlate;
  if (loc === null) return coming[0] ?? null;
  return coming.reduce<T | null>((best, b) => (!best || Math.abs(b.left - loc) < Math.abs(best.left - loc) ? b : best), null);
}

/** The bus screen's road across the sky: one chip per stop count up to `max` stops away, nearest first. Buses as many stops away
 *  share a chip ("+more"), fronted by the picked route, else the first in list order (sooner). */
export function roadBuses(list: Arrival[], max: number, picked: number | null): { a: Arrival; n: number; more: number }[] {
  const groups = new Map<number, Arrival[]>();
  for (const a of list) {
    const n = a.locationNo1;
    if (n === null || a.predictTimeSec1 === null || n < 0 || n > max) continue;
    groups.set(n, [...(groups.get(n) ?? []), a]);
  }
  return [...groups].sort(([x], [y]) => x - y)
    .map(([n, g]) => ({ a: g.find(a => a.routeId === picked) ?? g[0], n, more: g.length - 1 }));
}

export const SOON_COUNT = 5;

/** "곧 오는 5" on the stop screen: the ★ route first, then the soonest; routes with an alert stay even past 5 (their status shows on the card). */
export function soonBuses(live: Arrival[], pinned: number | undefined, alertRoutes: Set<number>, n = SOON_COUNT): Arrival[] {
  const sorted = [...live].sort((a, b) => Number(b.routeId === pinned) - Number(a.routeId === pinned) || (a.predictTimeSec1 ?? Infinity) - (b.predictTimeSec1 ?? Infinity));
  const top = sorted.slice(0, n);
  return [...top, ...sorted.slice(n).filter(a => alertRoutes.has(a.routeId))];
}
