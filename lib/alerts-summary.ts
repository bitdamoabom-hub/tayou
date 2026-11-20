// What the 받은 알림 screen says above the feed: the next (or current) 출퇴근 leg, and how many alerts are on.
// Pure (the clock is passed in). Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
import { kstNow } from './alert-logic.ts';
import { DAYS } from './alerts-client.ts';
import { isHoliday } from './holidays.ts';
import { activeLeg, nextLeg, type SetLeg } from './routine-set.ts';
import { LINES } from './subway.ts';

type On = { active: boolean; routine?: boolean };
export type Counts = { bus: number; subway: number; routine: number };

/** Alerts that are on, 출퇴근 legs counted on their own (their alerts aren't counted twice). */
export const alertCounts = (bus: On[], subway: On[], legs: SetLeg[]): Counts => ({
  bus: bus.filter(a => a.active && !a.routine).length, subway: subway.filter(a => a.active && !a.routine).length, routine: legs.length,
});

/** "버스 2 · 지하철 1 · 출퇴근 2"; null when nothing is on. */
export function countsText(c: Counts): string | null {
  const parts = [c.bus && `버스 ${c.bus}`, c.subway && `지하철 ${c.subway}`, c.routine && `출퇴근 ${c.routine}`].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** 🌅 출근, 🌙 퇴근 (RoutineSets). */
export const legEmoji = (l: SetLeg) => (l.leg === 'go' ? '🌅' : '🌙');
/** "염창역.서울도시가스 6716" / "사당 4호선 총신대입구 방면": a leg in one line (RoutineSets). */
export const legPlace = (l: SetLeg) => (l.kind === 'bus' ? `${l.stationName ?? ''} ${l.routeName ?? ''}`
  : `${l.target} ${l.lineId ? LINES[l.lineId]?.name ?? '' : ''} ${l.heading ? `${l.heading} 방면` : ''}`).trim();

/** "버스 6716번", "지하철 4호선". */
export const legWhat = (l: SetLeg) =>
  l.kind === 'bus' ? `버스 ${l.routeName ?? ''}번` : `지하철 ${l.lineId ? LINES[l.lineId]?.name ?? '' : ''}`.trim();
/** "염창역.서울도시가스", "사당역 · 총신대입구 방면". */
export const legWhere = (l: SetLeg) =>
  l.kind === 'bus' ? l.stationName ?? '' : `${l.target}역${l.heading ? ` · ${l.heading} 방면` : ''}`;

export type RoutineCardData = { state: 'now' | 'next'; leg: SetLeg; when: string; legs: SetLeg[] };

/** The leg running now, else the next one within a week, with its set's legs for the 출근·퇴근 boxes. null = no legs. */
export function routineCard(legs: SetLeg[], now: Date): RoutineCardData | null {
  if (!legs.length) return null;
  const k = kstNow(now);
  const sameSet = (l: SetLeg) => legs.filter(x => x.setNo === l.setNo).sort((a, b) => (a.leg === 'go' ? -1 : 1) - (b.leg === 'go' ? -1 : 1));
  const act = activeLeg(legs, k, isHoliday(k.date));
  if (act) return { state: 'now', leg: act, when: `${act.endTime}까지`, legs: sameSet(act) };
  const next = nextLeg(legs, now, isHoliday);
  if (!next) return null;
  const [, m, d] = next.date.split('-').map(Number);
  const day = next.days === 0 ? '오늘' : next.days === 1 ? '내일' : `${m}/${d}(${DAYS[(new Date(`${next.date}T00:00:00Z`).getUTCDay() + 6) % 7]})`;
  return { state: 'next', leg: next.leg, when: `${day} ${next.leg.startTime}`, legs: sameSet(next.leg) };
}
