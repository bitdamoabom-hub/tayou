// What the 받은 알림 screen says above the feed: the next (or current) 출퇴근 leg, and how many alerts are on.
// Pure (the clock is passed in). Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
import { kstNow } from './alert-logic.ts';
import { DAY_KEYS } from './alerts-client.ts';
import { isHoliday } from './holidays.ts';
import { activeLeg, nextLeg, type SetLeg } from './routine-set.ts';
import { LINES } from './subway.ts';
import { stopLabel } from './stop-names-client.ts';
import { tFor, type Tr } from './i18n/index.ts';

type On = { active: boolean; routine?: boolean };
export type Counts = { bus: number; subway: number; routine: number };

/** Alerts that are on, 출퇴근 legs counted on their own (their alerts aren't counted twice). */
export const alertCounts = (bus: On[], subway: On[], legs: SetLeg[]): Counts => ({
  bus: bus.filter(a => a.active && !a.routine).length, subway: subway.filter(a => a.active && !a.routine).length, routine: legs.length,
});

/** "버스 2 · 지하철 1 · 출퇴근 2"; null when nothing is on. */
export function countsText(c: Counts, t: Tr = tFor('ko')): string | null {
  const parts = [c.bus && t('alerts.count.bus', { n: c.bus }), c.subway && t('alerts.count.subway', { n: c.subway }), c.routine && t('alerts.count.routine', { n: c.routine })].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** "X 외 2" when there are more. */
const more = (s: string, n: number | undefined, t: Tr) => (n ? t('alerts.more', { s, n }) : s);
/** 출근 / 퇴근 in the screen's language (the stored label is Korean). */
export const legName = (l: Pick<SetLeg, 'leg'>, t: Tr) => t(l.leg === 'go' ? 'alerts.routine.go' : 'alerts.routine.back');

/** 🌅 출근, 🌙 퇴근 (RoutineSets). */
export const legEmoji = (l: SetLeg) => (l.leg === 'go' ? '🌅' : '🌙');
/** "염창역.서울도시가스 6716" / "사당 4호선 총신대입구 방면": a leg in one line (RoutineSets). */
export const legPlace = (l: SetLeg, t: Tr) => (l.kind === 'bus' ? `${stopLabel(l.stationName ?? '')} ${more(l.routeName ?? '', l.alsoRoutes?.length, t)}`
  : `${l.target} ${l.lineId ? LINES[l.lineId]?.name ?? '' : ''} ${l.heading ? t('alerts.toward', { name: l.heading }) : ''}`).trim();

/** "143번", or "143번 외 2" when a routine leg watches more buses at the stop. */
export const busNames = (main: string, also: { routeName: string }[] | null | undefined, t: Tr) => more(t('alerts.busNo', { n: main }), also?.length, t);

/** "버스 6716번", "버스 143번 외 2", "지하철 4호선". */
export const legWhat = (l: SetLeg, t: Tr) =>
  l.kind === 'bus' ? t('alerts.leg.bus', { name: busNames(l.routeName ?? '', l.alsoRoutes, t) }) : t('alerts.leg.subway', { line: l.lineId ? LINES[l.lineId]?.name ?? '' : '' }).trim();
/** "염창역.서울도시가스", "사당역 · 총신대입구 방면". */
export const legWhere = (l: SetLeg, t: Tr) =>
  l.kind === 'bus' ? stopLabel(l.stationName ?? '') : `${t('alerts.station', { name: l.target })}${l.heading ? ` · ${t('alerts.toward', { name: l.heading })}` : ''}`;

export type RoutineCardData = { state: 'now' | 'next'; leg: SetLeg; when: string; legs: SetLeg[] };

/** The leg running now, else the next one within a week, with its set's legs for the 출근·퇴근 boxes. null = no legs. */
export function routineCard(legs: SetLeg[], now: Date, t: Tr): RoutineCardData | null {
  if (!legs.length) return null;
  const k = kstNow(now);
  const sameSet = (l: SetLeg) => legs.filter(x => x.setNo === l.setNo).sort((a, b) => (a.leg === 'go' ? -1 : 1) - (b.leg === 'go' ? -1 : 1));
  const act = activeLeg(legs, k, isHoliday(k.date));
  if (act) return { state: 'now', leg: act, when: t('alerts.card.until', { time: act.endTime }), legs: sameSet(act) };
  const next = nextLeg(legs, now, isHoliday);
  if (!next) return null;
  const [, m, d] = next.date.split('-').map(Number);
  const day = next.days === 0 ? t('alerts.card.today') : next.days === 1 ? t('alerts.card.tomorrow')
    : `${m}/${d}(${t(DAY_KEYS[(new Date(`${next.date}T00:00:00Z`).getUTCDay() + 6) % 7])})`;
  return { state: 'next', leg: next.leg, when: `${day} ${next.leg.startTime}`, legs: sameSet(next.leg) };
}

// ---- 오늘 (알림 탭 C안): today's alert windows, the alerts that came, and the 출퇴근 legs still ahead, in time order ----

type Windowed = { active: boolean; routine?: boolean; days: number; start_time: string | null; skip_holidays: boolean; once_on?: string | null };
export type TimelineItem = { time: string; state: 'past' | 'got' | 'later'; cat: 'bus' | 'subway' | 'routine' | 'ride' | 'notice'; title: string; sub: string };

const hhmm = (t: string) => t.slice(0, 5);
/** Runs today: on, today's weekday (a one-off: today's date), not resting for a holiday. */
const runsToday = (a: Windowed, k: { date: string; dayBit: number }, holiday: boolean) =>
  a.active && !!a.start_time && (a.once_on ? a.once_on === k.date : (a.days & k.dayBit) !== 0 && !(holiday && a.skip_holidays));
/** "6716번 · 9호선 염창역", "+2" when there are more. */
const names = (xs: string[], t: Tr) => (xs.length > 2 ? more(xs.slice(0, 2).join(' · '), xs.length - 2, t) : xs.join(' · '));

/** The 오늘 card: bus and subway alert windows starting today (grouped by start time), 출퇴근 legs today, and the alerts received
 *  today. Past starts and received ones first in time order, then what's still ahead. Routine alerts show as their legs, not twice. */
export function todayTimeline(x: {
  bus: (Windowed & { route_name: string; station_name: string })[];
  subway: (Windowed & { name: string; line_id: string })[];
  legs: SetLeg[]; got: { sentAt: string; title: string; body: string; cat: TimelineItem['cat'] }[]; now: Date; holiday?: boolean;
}, tr: Tr): TimelineItem[] {
  const k = kstNow(x.now), t = k.time.slice(0, 5), holiday = x.holiday ?? isHoliday(k.date);
  const starts = new Map<string, string[]>();
  const add = (time: string, name: string) => starts.set(time, [...(starts.get(time) ?? []), name]);
  for (const a of x.bus) if (!a.routine && runsToday(a, k, holiday)) add(hhmm(a.start_time!), tr('alerts.busNo', { n: a.route_name }));
  for (const a of x.subway) if (!a.routine && runsToday(a, k, holiday)) add(hhmm(a.start_time!), `${LINES[a.line_id]?.name ?? ''} ${a.name}`.trim());
  const items: TimelineItem[] = [...starts].map(([time, ns]) => ({ time, state: time <= t ? 'past' : 'later', cat: 'bus', title: names(ns, tr), sub: tr('alerts.today.start') }));
  for (const l of x.legs) {
    if ((l.days & k.dayBit) === 0 || (holiday && l.skipHolidays) || l.pausedOn === k.date) continue;
    const x = l.transfer, n = x?.next; // "버스 6716번 → 당산 환승 2호선"
    const change = n ? ` ${tr('alerts.today.change', { off: x!.off.name, what: n.kind === 'bus' ? tr('alerts.busNo', { n: n.routeName }) : LINES[n.lineId]?.name ?? '' })}`.trimEnd() : '';
    items.push({ time: l.startTime, state: l.startTime <= t ? 'past' : 'later', cat: 'routine', title: tr('alerts.today.routine', { leg: legName(l, tr) }), sub: `${legWhat(l, tr)}${change} · ${tr('alerts.leaveNote')}` });
  }
  for (const g of x.got) {
    if (kstNow(new Date(g.sentAt)).date !== k.date) continue;
    items.push({ time: kstNow(new Date(g.sentAt)).time.slice(0, 5), state: 'got', cat: g.cat, title: g.title, sub: g.body });
  }
  const rank = { past: 0, got: 1, later: 2 } as const;
  return items.sort((a, b) => a.time.localeCompare(b.time) || rank[a.state] - rank[b.state]);
}

/** The 알림 header: what is being watched now, else what comes next today, else the next 출퇴근 leg. null = nothing coming. */
export function headline(x: { watching: string[]; today: TimelineItem[]; card: RoutineCardData | null }, t: Tr): { when: string; title: string; sub: string } | null {
  if (x.watching.length) return { when: t('alerts.today.now'), title: names(x.watching, t), sub: t('alerts.top.watching') };
  const next = x.today.find(i => i.state === 'later');
  if (next) return { when: next.time, title: next.title, sub: next.sub };
  return x.card && { when: x.card.when, title: t('alerts.today.routine', { leg: legName(x.card.leg, t) }), sub: `${legWhat(x.card.leg, t)}, ${legWhere(x.card.leg, t)}` };
}
