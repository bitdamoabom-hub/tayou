// Home's "내 버스": which bus at a stop the user most likely needs now, and which stop to open on.
// Pure. Spec: docs/superpowers/specs/2026-11-15-home-my-bus-design.md §1–2, §8.
import { sameBus, type Arrival } from './alert-logic.ts';
import type { AlertItem } from './alerts-client.ts';
import { parseLngLat } from './geo.ts';
import { stopKeyOf, type Region } from './region.ts';

export type MyBusPick = { arrival: Arrival; reason: 'alert' | 'pinned' | 'soonest' | 'picked'; alert?: AlertItem };

export const hasInfo = (a: Arrival) => a.locationNo1 !== null || a.predictTimeSec1 !== null;

const at = (a: AlertItem, s: { region: string; id: string }) => a.kind !== 'last' && a.region === s.region && a.station_id === s.id;
const soonest = (list: Arrival[]) => {
  const timed = list.filter(a => a.predictTimeSec1 !== null);
  const pool = timed.length ? timed : list.filter(a => a.locationNo1 !== null);
  const key = (a: Arrival) => (timed.length ? a.predictTimeSec1! : a.locationNo1!);
  return pool.reduce<Arrival | null>((best, a) => (!best || key(a) < key(best) ? a : best), null);
};

/** The alert watches this bus: its own, or one of a routine leg's extra buses. */
export const watches = (a: AlertItem, bus: Arrival) => sameBus(bus, { routeId: a.route_id, staOrder: a.sta_order }) || !!a.also_routes?.some(x => sameBus(bus, x));

/** One bus at one stop: a route can pass the same stop twice. */
export const busKey = (a: Arrival) => `${a.routeId}-${a.staOrder}`;

/** watching = the user's alerts already filtered to status 'watching'. Order: the bus just tapped (busKey) → alert now → ★ pinned → soonest. */
export function pickMyBus(arrivals: Arrival[], stop: { region: string; id: string; pinned?: number }, watching: AlertItem[], tapped?: string | null): MyBusPick | null {
  const usual = usualBus(arrivals, stop, watching);
  const mine = tapped ? arrivals.find(a => busKey(a) === tapped) : undefined;
  return mine && mine !== usual?.arrival ? { arrival: mine, reason: 'picked' } : usual;
}

function usualBus(arrivals: Arrival[], stop: { region: string; id: string; pinned?: number }, watching: AlertItem[]): MyBusPick | null {
  const live = arrivals.filter(hasInfo);
  const alerted = watching.filter(a => at(a, stop));
  const byAlert = soonest(live.filter(r => alerted.some(a => watches(a, r))));
  if (byAlert) return { arrival: byAlert, reason: 'alert', alert: alerted.find(a => watches(a, byAlert)) };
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

export function splitNoInfo(arrivals: Arrival[]): { live: Arrival[]; noInfo: Arrival[] } {
  return { live: arrivals.filter(hasInfo), noInfo: arrivals.filter(a => !hasInfo(a)) };
}

/** The bus the panel follows: the arrival's plate; else (plate formats differ) the one as many stops away as the arrival says; else the nearest. */
export function heroBus<T extends { plate: string | null; left: number }>(coming: T[], plate: string | null, loc: number | null): T | null {
  const byPlate = plate ? coming.find(b => b.plate === plate) : undefined;
  if (byPlate) return byPlate;
  if (loc === null) return coming[0] ?? null;
  return coming.reduce<T | null>((best, b) => (!best || Math.abs(b.left - loc) < Math.abs(best.left - loc) ? b : best), null);
}

export const SOON_COUNT = 5;

/** "곧 오는 5" on the stop screen: the ★ route first, then the soonest; routes with an alert stay even past 5 (their status shows on the card). */
export function soonBuses(live: Arrival[], pinned: number | undefined, alertRoutes: Set<number>, n = SOON_COUNT): Arrival[] {
  const sorted = [...live].sort((a, b) => Number(b.routeId === pinned) - Number(a.routeId === pinned) || (a.predictTimeSec1 ?? Infinity) - (b.predictTimeSec1 ?? Infinity));
  const top = sorted.slice(0, n);
  return [...top, ...sorted.slice(n).filter(a => alertRoutes.has(a.routeId))];
}

type LinkStop = { region: Region; id: string; name: string; mobile_no: string | null; lng: number; lat: number; toward?: string | null };

/** The stop screen on any stop, with the tapped bus on top: it knows only favorites and the 5 nearest, so the link carries the stop. */
export const stopHref = (s: LinkStop, a?: Arrival) => `/buses?${new URLSearchParams({ stop: `${s.region}:${s.id}`, ...(a ? { bus: busKey(a) } : {}), name: s.name, at: `${s.lng},${s.lat}`,
  ...(s.mobile_no ? { no: s.mobile_no.trim() } : {}), ...(s.toward ? { to: s.toward } : {}) })}`;

/** The stop a stopHref link carries; null = a link with only ?stop= (a favorite), or a broken one. */
export function linkedStop(q: URLSearchParams): LinkStop | null {
  const key = stopKeyOf(q.get('stop'));
  const at = parseLngLat(q.get('at')), name = q.get('name');
  return key && at && name ? { ...key, name: name.slice(0, 60), mobile_no: q.get('no'), lng: at.lng, lat: at.lat, toward: q.get('to')?.slice(0, 60) ?? null } : null;
}
