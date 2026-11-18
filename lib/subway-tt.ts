// Seoul subway timetable (SearchSTNTimeTableByIDService): service day, which timetable, which direction, the last train.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-2, §4-3.
import { kstNow } from './alert-logic.ts';
import { isHoliday } from './holidays.ts';

/** A service day runs 04:00–04:00 KST: a train at 00:30 belongs to the day before (timetables write it as 24:30). */
export function serviceDay(d: Date): { date: string; dayBit: number } {
  const { date, dayBit } = kstNow(new Date(d.getTime() - 4 * 3600_000));
  return { date, dayBit };
}

/** WEEK_TAG: 1 평일, 2 토요일, 3 일요일·공휴일. */
export function weekTag(date: string): 1 | 2 | 3 {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (day === 0 || isHoliday(date)) return 3;
  return day === 6 ? 2 : 1;
}

/** INOUT_TAG: 1 상행·내선, 2 하행·외선. */
export const inoutOf = (updn: string): 1 | 2 => (updn === '상행' || updn === '내선' ? 1 : 2);

export type TtRow = { LEFTTIME: string; SUBWAYENAME: string };

/** The latest departure; 00:00:00 rows are trains ending here (no departure). */
export function lastTrain(rows: TtRow[]): { time: string; dest: string } | null {
  let best: TtRow | null = null;
  for (const r of rows) {
    if (!r.LEFTTIME || r.LEFTTIME === '00:00:00') continue;
    if (!best || r.LEFTTIME > best.LEFTTIME) best = r;
  }
  return best && { time: best.LEFTTIME, dest: best.SUBWAYENAME };
}

/** The earliest departure (첫차); 00:00:00 rows are trains ending here. Same timetable call as the last train. */
export function firstTrain(rows: TtRow[]): { time: string; dest: string } | null {
  let best: TtRow | null = null;
  for (const r of rows) {
    if (!r.LEFTTIME || r.LEFTTIME === '00:00:00') continue;
    if (!best || r.LEFTTIME < best.LEFTTIME) best = r;
  }
  return best && { time: best.LEFTTIME, dest: best.SUBWAYENAME };
}

/** "24:20:00" → "00:20". */
export const clockText = (t: string) => `${String(Number(t.slice(0, 2)) % 24).padStart(2, '0')}${t.slice(2, 5)}`;

const sec = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

/** Minutes from now (KST HH:MM:SS) to a timetable time; before 04:00 "now" is 24:xx of the service day. */
export function minutesUntil(last: string, nowTime: string): number {
  const now = sec(nowTime) + (nowTime < '04:00' ? 86400 : 0);
  return (sec(last) - now) / 60;
}
