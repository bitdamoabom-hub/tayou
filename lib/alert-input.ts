// Validates the alert form body at the API boundary.
import { isRegion, type Region } from './arrivals.ts';
import { MAX_ALSO, MAX_STOPS, MIN_STOPS } from './alert-logic.ts';
import { tFor, type Lang } from './i18n/index.ts';

export type AlertInput = {
  region: Region; stationId: number; stationName: string; routeId: number; routeName: string; staOrder: number;
  threshold: number; days: number; startTime: string; endTime: string;
  leadMin: number | null; minSeats: number | null; skipHolidays: boolean; kind: 'arrival' | 'last';
  alsoRoutes: AlsoRoute[]; // 출퇴근 루틴: more buses at the same stop, any of which may come first
};
/** A route watched with the alert's own (same stop); staOrder = the stop's order on that route. */
export type AlsoRoute = { routeId: number; routeName: string; staOrder: number };

const optInt = (v: unknown, min: number, max: number) => v == null || (Number.isInteger(v) && (v as number) >= min && (v as number) <= max);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const shortText = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const int = (v: unknown) => (typeof v === 'number' || typeof v === 'string') && /^\d{1,12}$/.test(String(v));

export function parseAlertInput(b: any, lang: Lang = 'ko'): { ok: true; value: AlertInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  const fail = (error: string) => ({ ok: false as const, error });
  if (!b || typeof b !== 'object' || !isRegion(b.region)) return fail(tr('err.bad'));
  if (!int(b.stationId) || !int(b.routeId) || !int(b.staOrder)) return fail(tr('err.stopBusInfo'));
  if (!shortText(b.stationName, 100) || !shortText(b.routeName, 20)) return fail(tr('err.stopBusName'));
  if (!Number.isInteger(b.threshold) || b.threshold < MIN_STOPS || b.threshold > MAX_STOPS) return fail(tr('err.stopsRange', { min: MIN_STOPS, max: MAX_STOPS }));
  if (!Number.isInteger(b.days) || b.days < 1 || b.days > 127) return fail(tr('err.days'));
  if (!TIME.test(b.startTime) || !TIME.test(b.endTime)) return fail(tr('err.timeFormat'));
  if (b.startTime >= b.endTime) return fail(tr('err.timeOrder'));
  if (!optInt(b.leadMin, 1, 30)) return fail(tr('err.walkRange'));
  if (!optInt(b.minSeats, 1, 60)) return fail(tr('err.seats'));
  if (b.kind != null && b.kind !== 'arrival' && b.kind !== 'last') return fail(tr('err.bad'));
  const kind = b.kind ?? 'arrival';
  const also = b.alsoRoutes ?? [];
  if (!Array.isArray(also) || also.length > MAX_ALSO
    || !also.every(r => r && typeof r === 'object' && int(r.routeId) && shortText(r.routeName, 20) && int(r.staOrder))
    || new Set([Number(b.routeId), ...also.map(r => Number(r.routeId))]).size !== also.length + 1) return fail(tr('err.alsoBus'));
  return { ok: true, value: {
    region: b.region, stationId: Number(b.stationId), stationName: b.stationName, routeId: Number(b.routeId), routeName: b.routeName,
    staOrder: Number(b.staOrder), threshold: b.threshold, days: b.days, startTime: b.startTime, endTime: b.endTime,
    leadMin: kind === 'last' ? null : b.leadMin ?? null, minSeats: kind === 'last' ? null : b.minSeats ?? null,
    skipHolidays: b.skipHolidays !== false, kind,
    alsoRoutes: kind === 'last' ? [] : also.map(r => ({ routeId: Number(r.routeId), routeName: r.routeName, staOrder: Number(r.staOrder) })),
  } };
}

/** PATCH body check for "오늘은 쉬기": 'rest' = { restToday: true } alone, 'bad' = restToday mixed with anything else or not true, null = a different request. */
export function restTodayRequest(b: Record<string, unknown>): 'rest' | 'bad' | null {
  if (!('restToday' in b)) return null;
  return b.restToday === true && Object.keys(b).length === 1 ? 'rest' : 'bad';
}
