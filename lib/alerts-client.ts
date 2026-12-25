// Shapes of /api/me and /api/alerts as the screens use them.
import { alertStatus, kstNow, LAST_MIN, nightOf, type AlertStatus } from './alert-logic.ts';
import { isHoliday } from './holidays.ts';
import { isLeave } from './leave-time.ts';
import { FIRST_MIN, isSubwayDue } from './subway-alert-logic.ts';
import { serviceDay } from './subway-tt.ts';
import type { Lang, Tr } from './i18n/index.ts';
import type { Region } from './region.ts';
import { stationLabel, stationName } from './station-names.ts';

export type Me = { nickname: string | null; email: string | null; pausedUntil: string | null; subwayNotice?: boolean; plan?: 'free' | 'paid'; planUntil?: string | null;
  handle?: string | null; // 동네 닉네임: null = not chosen yet (HandleSheet asks once after login)
  left?: { regular: number; once: number; busLast: number; subwayLast: number }; // alerts still allowed (lib/subscription.ts alertsLeft)
  pass?: boolean } | null; // today's 쿠팡 패스, or a subscriber (lib/pass.ts)

export type AlertItem = {
  id: string; region: Region; station_id: string; station_name: string; route_id: string; route_name: string; sta_order: number;
  threshold: number; days: number; start_time: string; end_time: string; active: boolean; last_notified_on: string | null; once_on: string | null;
  lead_min: number | null; min_seats: number | null; skip_holidays: boolean; kind: 'arrival' | 'last';
  routine?: boolean; // owned by a 출퇴근 루틴 set (shown in its card, not the list)
  also_routes?: { routeId: number; routeName: string; staOrder: number }[]; // a routine leg's extra buses at the same stop
};

/** Weekday names as dictionary keys: bit i = 1 << i. */
/** "오후 6:40" for "18:40". */
export const ampm = (time: string, t: Tr) => {
  const h = Number(time.slice(0, 2));
  return t(h < 12 ? 'alerts.time.am' : 'alerts.time.pm', { t: `${h % 12 || 12}:${time.slice(3, 5)}` });
};

export const DAY_KEYS = ['alerts.day.mon', 'alerts.day.tue', 'alerts.day.wed', 'alerts.day.thu', 'alerts.day.fri', 'alerts.day.sat', 'alerts.day.sun'] as const;

export const dayText = (bits: number, t: Tr) =>
  bits === 31 ? t('alerts.days.weekdays') : bits === 96 ? t('alerts.days.weekends') : bits === 127 ? t('alerts.days.daily')
    : DAY_KEYS.filter((_, i) => bits & (1 << i)).map(k => t(k)).join('·');

/** "평일 07:30–08:30", or "한 번만 · 오늘 08:42까지" for a one-off. */
export const scheduleText = (a: AlertItem, t: Tr) => (a.once_on ? t('alerts.sched.once', { time: a.end_time }) : `${dayText(a.days, t)} ${a.start_time}–${a.end_time}`);

/** "3정거장 전", "걸어서 7분", "막차 20분 전", plus a seat condition. */
export const whenText = (a: AlertItem, t: Tr) => (a.kind === 'last' ? t('alerts.when.last', { n: LAST_MIN }) : a.lead_min ? t('alerts.when.walk', { n: a.lead_min }) : t('alerts.when.stops', { n: a.threshold }))
  + (a.min_seats ? ` · ${t('alerts.when.seats', { n: a.min_seats })}` : '');

export const statusOf = (a: AlertItem, pausedUntil: string | null = null): AlertStatus => alertStatus({
  id: Number(a.id), routeId: Number(a.route_id), routeName: a.route_name, stationName: a.station_name, threshold: a.threshold,
  days: a.days, startTime: a.start_time, endTime: a.end_time, active: a.active, lastNotifiedOn: a.last_notified_on, onceOn: a.once_on, skipHolidays: a.skip_holidays,
}, kstNow(new Date()), pausedUntil);


// A failed load throws, so the screen can say so and offer 다시 시도. Until 11-23 a failure looked like "logged out" or "no alerts".
async function getJson(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}

/** null = logged out (the API answers 200 with no user); throws when it can't tell. */
export async function loadMe(): Promise<Me> {
  return (await getJson('/api/me')).user ?? null;
}

export async function loadAlerts(): Promise<AlertItem[]> {
  return (await getJson('/api/alerts')).alerts ?? [];
}

export type SubwayAlertItem = {
  id: string; name: string; line_id: string; updn: string; heading: string; kind: 'arrival' | 'last' | 'first';
  threshold: number | null; lead_min: number | null; days: number; start_time: string | null; end_time: string | null;
  active: boolean; last_notified_on: string | null; skip_holidays: boolean; express_only: boolean;
  once_on?: string | null; routine?: boolean;
};

export async function loadSubwayAlerts(): Promise<SubwayAlertItem[]> {
  return (await getJson('/api/subway/alerts')).alerts ?? [];
}

/** "막차 20분 전", "3정거장 전", "걸어서 7분". */
export const subwayWhenText = (a: SubwayAlertItem, t: Tr) => (a.kind === 'last' ? t('alerts.when.lastTrain', { n: LAST_MIN })
  : a.kind === 'first' ? (a.lead_min ? `${t('alerts.when.first')} · ${t('alerts.when.walk', { n: a.lead_min })}` : t('alerts.when.firstMin', { n: FIRST_MIN }))
  : `${a.express_only ? `${t('alerts.when.express')} · ` : ''}${a.lead_min ? t('alerts.when.walk', { n: a.lead_min }) : t('alerts.when.stopsSubway', { n: a.threshold ?? 0 })}`);

/** "매일", "평일 07:30–09:00". */
export const subwayScheduleText = (a: SubwayAlertItem, t: Tr) => (a.kind !== 'arrival' ? dayText(a.days, t) : a.once_on ? t('alerts.sched.once', { time: a.end_time ?? '' })
  : isLeave(a) ? t('subway.lv.sched', { day: dayText(a.days, t), time: ampm(a.start_time!, t) }) : `${dayText(a.days, t)} ${a.start_time}–${a.end_time}`);

/** Like statusOf, on the service day. A last-train alert has no window: it waits until it is sent. */
export function subwayStatusOf(a: SubwayAlertItem, pausedUntil: string | null = null): AlertStatus {
  const now = new Date(), day = serviceDay(now);
  if (a.once_on) { // sent (and turned off), checking, or over unsent
    if (a.last_notified_on === a.once_on) return 'sent';
    const k = kstNow(now), hour = (x: string) => nightOf({ ...k, time: `${x.slice(0, 5)}:00` }).time; // 00:10 comes after 23:50
    return a.active && a.once_on === day.date && hour(k.time) < hour(a.end_time!) ? 'watching' : 'ended';
  }
  if (!a.active) return 'off';
  if (a.last_notified_on === day.date) return 'sent';
  if ((pausedUntil && day.date <= pausedUntil) || (a.kind === 'arrival' && a.skip_holidays && isHoliday(day.date))) return 'rest';
  if (a.kind !== 'arrival') return 'waiting';
  return isSubwayDue({ id: Number(a.id), name: a.name, lineId: a.line_id, updn: a.updn, heading: a.heading, kind: a.kind, threshold: a.threshold,
    leadMin: a.lead_min, days: a.days, startTime: a.start_time, endTime: a.end_time, active: a.active, lastNotifiedOn: a.last_notified_on,
    skipHolidays: a.skip_holidays, expressOnly: a.express_only }, day, kstNow(now).time) ? 'watching' : 'waiting';
}

/** "🚇 강남역 · 역삼 방면". */
export const subwayTitle = (a: SubwayAlertItem, t: Tr, lang: Lang = 'ko') =>
  `🚇 ${stationLabel(a.name, lang)} · ${t('alerts.toward', { name: stationName(a.heading, lang) })}`;
