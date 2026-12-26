// The 알림 tab's board (전광판): every alert and 출퇴근 leg with the next time it watches or rings, soonest first. Pure (the clock is passed in).
import { dayOf, kstNow, LAST_MIN, nightOf, nightTime, type KstNow } from './alert-logic.ts';
import type { AlertItem, SubwayAlertItem } from './alerts-client.ts';
import { isHoliday } from './holidays.ts';
import type { SetLeg } from './routine-set.ts';

/** min: minutes from now. today: on its own day (last trains: until 04:00). rings: that very minute, else watching starts then. word: 막차·첫차 whose minute isn't known. */
export type Next = { min: number; date: string; time: string; live: boolean; today: boolean; rings: boolean; word: 'last' | 'first' | null };
export type BoardItem = { key: string; on: boolean; next: Next | null } & ({ kind: 'bus'; a: AlertItem } | { kind: 'subway'; a: SubwayAlertItem } | { kind: 'leg'; leg: SetLeg });

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const two = (n: number) => String(n).padStart(2, '0');
const DAY = 86_400_000;

type Rule = { days: number; from: number; to: number; sentOn: string | null; onceOn?: string | null; skipHolidays: boolean; word?: Next['word']; rings?: boolean; vague?: boolean }; // vague: its minute isn't known, so it never says it is watched now

/** How many days ahead the rule next runs (0 = today); null = a one-off that is over. */
function daysAhead(r: Rule, k: KstNow, pausedUntil: string | null): number | null {
  const t = mins(k.time);
  if (r.onceOn) return r.onceOn === k.date && r.sentOn !== k.date && t < r.to ? 0 : null;
  const first = pausedUntil && pausedUntil >= k.date ? (Date.parse(pausedUntil) - Date.parse(k.date)) / DAY + 1 : 0;
  for (let d = first; d <= first + 30; d++) {
    const at = new Date(Date.parse(k.date) + d * DAY), date = at.toISOString().slice(0, 10), wd = at.getUTCDay();
    if ((r.days & (wd ? 1 << (wd - 1) : 64)) !== 0 && r.sentOn !== date && !(r.skipHolidays && isHoliday(date)) && (d > 0 || t < r.to)) return d;
  }
  return null;
}

function nextOf(r: Rule, k: KstNow, now: Date, pausedUntil: string | null): Next | null {
  const d = daysAhead(r, k, pausedUntil);
  if (d === null) return null;
  const left = d * 1440 + r.from - mins(k.time), live = d === 0 && left <= 0 && !r.vague, min = live ? left : Math.max(0, left);
  return { min, date: kstNow(new Date(now.getTime() + min * 60_000)).date, time: `${two(Math.floor(r.from / 60) % 24)}:${two(r.from % 60)}`,
    live, today: d === 0, rings: !!r.rings, word: r.word ?? null };
}

function busRule(a: AlertItem): Rule {
  const last = a.kind === 'last'; // set to the end of the day it watches until the buses stop, as alert-logic isDue
  return { days: a.days, from: mins(a.start_time), to: last && a.end_time >= '23:59' ? 28 * 60 : mins(a.end_time), sentOn: a.last_notified_on, onceOn: a.once_on, skipHolidays: a.skip_holidays, word: last ? 'last' : null };
}

/** last: today's last train "23:48:00" ("24:10:00" after midnight), null = not known. */
function subwayRule(a: SubwayAlertItem, last: string | null, k: KstNow, pausedUntil: string | null): Rule {
  const base = { days: a.days, sentOn: a.last_notified_on, skipHolidays: false };
  if (a.kind === 'last') {
    const r = { ...base, from: 1439, to: last ? mins(nightTime(last)) : 28 * 60, word: 'last' as const, vague: true };
    return last && daysAhead(r, k, pausedUntil) === 0 ? { ...r, from: r.to - LAST_MIN, word: null, rings: true, vague: false } : r;
  }
  if (a.kind === 'first') return { ...base, from: 5 * 60, to: 8 * 60, word: 'first', vague: true }; // shortcut: every first train is taken to have left by 08:00; look its time up if a line starts later
  return { ...base, from: mins(nightTime(a.start_time!)), to: mins(nightTime(a.end_time!)), onceOn: a.once_on, skipHolidays: a.skip_holidays };
}

/** The alert a leg owns: the API gives no id, but its place, line and start are the leg's. */
const ownerOf = (l: SetLeg, bus: AlertItem[], subway: SubwayAlertItem[]) => (l.kind === 'bus'
  ? bus.find(a => a.routine && a.station_id === l.stationId && a.route_id === l.routeId && a.start_time === l.startTime)
  : subway.find(a => a.routine && a.name === l.target && a.line_id === l.lineId && a.updn === l.updn && a.start_time === l.startTime));

/** rows: what is coming, soonest first (watched now on top). off: turned off, and one-offs that ended without a ring. Sent one-offs are only in 받은 알림. */
export function boardOf(x: { bus: AlertItem[]; subway: SubwayAlertItem[]; legs: SetLeg[]; pausedUntil: string | null; now: Date; lastTrain?: (a: SubwayAlertItem) => string | null }): { rows: BoardItem[]; off: BoardItem[] } {
  const kst = kstNow(x.now), night = nightOf(kst), all: BoardItem[] = [];
  const next = (on: boolean, r: Rule, k: KstNow) => (on ? nextOf(r, k, x.now, x.pausedUntil) : null);
  for (const leg of x.legs) {
    const own = ownerOf(leg, x.bus, x.subway), on = own?.active ?? true;
    all.push({ kind: 'leg', leg, key: `leg${leg.id}`, on, next: next(on, { days: leg.days, from: mins(leg.startTime), to: mins(leg.endTime), sentOn: own?.last_notified_on ?? leg.pausedOn, skipHolidays: leg.skipHolidays }, leg.kind === 'bus' ? kst : night) });
  }
  for (const a of x.bus) if (!a.routine && !(a.once_on && a.last_notified_on === a.once_on)) all.push({ kind: 'bus', a, key: `bus${a.id}`, on: a.active, next: next(a.active, busRule(a), dayOf(a.kind, kst)) });
  for (const a of x.subway) if (!a.routine && !(a.once_on && a.last_notified_on === a.once_on))
    all.push({ kind: 'subway', a, key: `sub${a.id}`, on: a.active, next: next(a.active, subwayRule(a, x.lastTrain?.(a) ?? null, night, x.pausedUntil), night) });
  return { rows: all.filter(i => i.next).sort((p, q) => Number(q.next!.live) - Number(p.next!.live) || p.next!.min - q.next!.min), off: all.filter(i => !i.next) };
}
