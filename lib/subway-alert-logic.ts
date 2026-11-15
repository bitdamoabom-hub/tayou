// Subway alerts: when one is due, and whether to send it now. Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §5.
import { LAST_MIN, type Decision } from './alert-logic.ts';
import { isHoliday } from './holidays.ts';
import { minutesUntil } from './subway-tt.ts';
import { LINES, stationTitle } from './subway.ts';

export type SubwayAlertRow = {
  id: number; name: string; lineId: string; updn: string; heading: string; kind: 'arrival' | 'last';
  threshold: number | null; leadMin: number | null; days: number; startTime: string | null; endTime: string | null;
  active: boolean; lastNotifiedOn: string | null; skipHolidays: boolean;
};

const hms = (t: string) => (t.length === 5 ? t + ':00' : t);
export const lineName = (id: string) => LINES[id]?.name ?? id;

/** day = the service day (serviceDay). Last trains run on holidays too, so only arrival alerts rest then. */
export function isSubwayDue(a: SubwayAlertRow, day: { date: string; dayBit: number }, nowTime: string): boolean {
  if (!a.active || (a.days & day.dayBit) === 0 || a.lastNotifiedOn === day.date) return false;
  if (a.kind === 'last') return true;
  if (a.skipHolidays && isHoliday(day.date)) return false;
  return !!a.startTime && !!a.endTime && hms(a.startTime) <= nowTime && nowTime < hms(a.endTime);
}

/** "24:20:00" → "00:20". */
const clock = (t: string) => `${String(Number(t.slice(0, 2)) % 24).padStart(2, '0')}${t.slice(2, 5)}`;

export function decideSubwayLast(a: SubwayAlertRow, last: { time: string; dest: string } | null, nowTime: string): Decision {
  if (!last) return { notify: false, diff: null };
  const m = minutesUntil(last.time, nowTime);
  // +2: the cron looks once a minute and may run late; a little early beats missing it.
  if (m > 0 && m <= LAST_MIN + 2) {
    return { notify: true, plate: null,
      message: `🌙 ${lineName(a.lineId)} 막차가 ${Math.round(m)}분 뒤 떠나요 · ${clock(last.time)} ${last.dest}행\n${stationTitle(a.name)} · ${a.heading} 방면` };
  }
  return { notify: false, diff: m > 0 ? Math.ceil(m - LAST_MIN) : null };
}
