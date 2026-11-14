// Shapes of /api/me and /api/alerts as the screens use them.
import { alertStatus, kstNow, type AlertStatus } from './alert-logic.ts';

export type Me = { nickname: string | null; kakaoStatus: 'ok' | 'reauth' } | null;

export type AlertItem = {
  id: string; region: 'gg' | 'seoul'; station_id: string; station_name: string; route_id: string; route_name: string;
  threshold: 3 | 5; days: number; start_time: string; end_time: string; active: boolean; last_notified_on: string | null; once_on: string | null;
};

export const DAYS = ['월', '화', '수', '목', '금', '토', '일']; // bit i = 1 << i

export const dayText = (bits: number) =>
  bits === 31 ? '평일' : bits === 96 ? '주말' : bits === 127 ? '매일' : DAYS.filter((_, i) => bits & (1 << i)).join('·');

/** "평일 07:30–08:30", or "한 번만 · 오늘 08:42까지" for a one-off. */
export const scheduleText = (a: AlertItem) => (a.once_on ? `한 번만 · 오늘 ${a.end_time}까지` : `${dayText(a.days)} ${a.start_time}–${a.end_time}`);

export const statusOf = (a: AlertItem): AlertStatus => alertStatus({
  id: Number(a.id), routeId: Number(a.route_id), routeName: a.route_name, stationName: a.station_name, threshold: a.threshold,
  days: a.days, startTime: a.start_time, endTime: a.end_time, active: a.active, lastNotifiedOn: a.last_notified_on, onceOn: a.once_on,
}, kstNow(new Date()));

export const STATUS_TEXT: Record<AlertStatus, string> = { watching: '감시 중', sent: '오늘 보냄', waiting: '대기', off: '꺼짐', ended: '종료' };

export async function loadMe(): Promise<Me> {
  return (await fetch('/api/me').then(r => r.json()).catch(() => ({ user: null }))).user ?? null;
}

export async function loadAlerts(): Promise<AlertItem[]> {
  return (await fetch('/api/alerts').then(r => r.json()).catch(() => ({ alerts: [] }))).alerts ?? [];
}
