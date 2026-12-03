// 출퇴근 루틴: in a routine's days + time window the home header shows that favorite. Plan: docs/superpowers/plans/2026-11-18-commute-routine.md
import type { KstNow } from './alert-logic.ts';
import type { LegDest, Transfer } from './routine-transfer.ts';
import type { Tr } from './i18n/index.ts';

/** target = the favorite's key: bus 'region:id', subway the station name. */
export type Routine = { id: string; label: string; days: number; startTime: string; endTime: string; skipHolidays: boolean; kind: 'bus' | 'subway'; target: string;
  pausedOn?: string | null; transfer?: Transfer | null; // 오늘만 쉬기 (commute sets); transfer: where this leg changes (lib/routine-transfer.ts)
  routeId?: string | null; lineId?: string | null; updn?: string | null; dest?: LegDest | null;
  alsoRoutes?: { routeId: number }[] | null }; // a bus leg's extra buses at the same stop (탔어요 finds their get-off by distance) // dest: a straight leg's end // the first ride (/api/routines), for 탔어요's rideDests
/** One screen open, kept on this device only (localStorage). key = 'bus:region:id' | 'subway:name'. */
export type OpenEntry = { key: string; date: string; hour: number; weekday: boolean };

export const ROUTINE_LOG_KEY = 'tayou.openLog';
export const ROUTINE_NO_KEY = 'tayou.routineNo'; // keys the user said "괜찮아요" to

const today = (r: Routine, now: KstNow, holiday: boolean) => (r.days & now.dayBit) !== 0 && !(holiday && r.skipHolidays) && r.pausedOn !== now.date;

/** The routine in effect now (start inclusive, end exclusive), else null. */
export function activeRoutine(rs: Routine[], now: KstNow, holiday: boolean): Routine | null {
  const t = now.time.slice(0, 5);
  return rs.find(r => today(r, now, holiday) && r.startTime <= t && t < r.endTime) ?? null;
}

/** Today's next routine still to start (출근 card: "퇴근 18:30부터 자동으로"), else null. */
export function nextRoutine(rs: Routine[], now: KstNow, holiday: boolean): Routine | null {
  const t = now.time.slice(0, 5);
  return rs.filter(r => today(r, now, holiday) && r.startTime > t).sort((a, b) => a.startTime.localeCompare(b.startTime))[0] ?? null;
}

// 출근 모드 → 외출: the home shows what's around me instead of the routine, for that routine today only.
export const OUTING_KEY = 'tayou.outing';
export const outingMark = (r: Routine, now: KstNow) => `${r.id}:${now.date}`;

/** Two routines that could both be active at some moment (the API refuses the second). */
export const overlaps = (a: Pick<Routine, 'days' | 'startTime' | 'endTime'>, b: Pick<Routine, 'days' | 'startTime' | 'endTime'>) =>
  (a.days & b.days) !== 0 && a.startTime < b.endTime && b.startTime < a.endTime;

const daysAgo = (date: string, n: number) => new Date(Date.parse(date) - n * 86400_000).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');

/** Same place on 3+ different weekdays in the last 14 days within ±1 hour → offer a routine around that hour. */
export function suggestRoutine(log: OpenEntry[], today: string, skip: string[]): { key: string; label: string; startTime: string; endTime: string } | null {
  const from = daysAgo(today, 13);
  const recent = log.filter(e => e.weekday && e.date >= from && !skip.includes(e.key));
  let best: { key: string; hour: number; n: number } | null = null;
  for (const e of recent) {
    const n = new Set(recent.filter(x => x.key === e.key && Math.abs(x.hour - e.hour) <= 1).map(x => x.date)).size;
    if (n >= 3 && (!best || n > best.n)) best = { key: e.key, hour: e.hour, n };
  }
  if (!best || best.hour < 1 || best.hour > 22) return null;
  return { key: best.key, label: best.hour < 12 ? '출근' : '퇴근', startTime: `${pad(best.hour - 1)}:30`, endTime: `${pad(best.hour + 1)}:00` };
}

/** The log with this open added; only the last 30 days are kept. */
export function logOpen(log: OpenEntry[], key: string, now: KstNow): OpenEntry[] {
  const from = daysAgo(now.date, 29), hour = Number(now.time.slice(0, 2));
  const kept = log.filter(e => e.date >= from);
  if (kept.some(e => e.key === key && e.date === now.date && e.hour === hour)) return kept;
  return [...kept, { key, date: now.date, hour, weekday: now.dayBit < 32 }];
}

/** Browser only: note that this place's screen was opened (for suggestRoutine). Never leaves the device. */
export function recordOpen(key: string, now: KstNow) {
  try {
    const log = JSON.parse(localStorage.getItem(ROUTINE_LOG_KEY) ?? '[]');
    localStorage.setItem(ROUTINE_LOG_KEY, JSON.stringify(logOpen(Array.isArray(log) ? log : [], key, now)));
  } catch { /* private mode */ }
}

// 환승 단계: 탔어요 on a ride that ends at my routine's transfer stop marks this device; for a while the home header shows the next ride.
export const XFER_KEY = 'tayou.xfer';
const XFER_MS = 2 * 3600_000; // a commute leg's ride, then the walk

/** Browser only: I boarded the ride that ends at off (the ride POST said so). */
export function markTransfer(off: string, now = Date.now()) {
  try { localStorage.setItem(XFER_KEY, JSON.stringify({ off, at: now })); } catch { /* private mode */ }
}

/** The routine's transfer when its first ride was boarded lately (mark = the stored XFER_KEY value), else null. */
export function transferStage(r: Routine | null, mark: { off?: unknown; at?: unknown } | null, now: number): Transfer | null {
  const t = r?.transfer;
  return t && mark && mark.off === t.off.name && typeof mark.at === 'number' && now - mark.at >= 0 && now - mark.at < XFER_MS ? t : null;
}

// 탔어요 sheets read my routine legs to pick where I get off: one /api/routines read a minute on this page, dropped on save.
let mine: { at: number; p: Promise<Routine[]> } | null = null;
export function myRoutines(now = Date.now()): Promise<Routine[]> {
  if (!mine || now - mine.at > 60_000)
    mine = { at: now, p: fetch('/api/routines').then(r => (r.ok ? r.json() : { routines: [] })).then(j => (j.routines ?? []) as Routine[], () => []) };
  return mine.p;
}
export const forgetMyRoutines = () => { mine = null; };

/** A routine's label as stored ('출근'/'퇴근', written by lib/routine-save.ts) in the screen's language. */
export const routineLabel = (label: string, t: Tr) => (label === '출근' ? t('alerts.routine.go') : label === '퇴근' ? t('alerts.routine.back') : label);
