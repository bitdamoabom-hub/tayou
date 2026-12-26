// How many alerts are on (내 정보), and a 출퇴근 leg in words (the 알림 tab's board). Pure.
import type { SetLeg } from './routine-set.ts';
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

/** "143번", or "143번 외 2" when a routine leg watches more buses at the stop. */
export const busNames = (main: string, also: { routeName: string }[] | null | undefined, t: Tr) => more(t('alerts.busNo', { n: main }), also?.length, t);

/** "버스 6716번", "버스 143번 외 2", "지하철 4호선". */
export const legWhat = (l: SetLeg, t: Tr) =>
  l.kind === 'bus' ? t('alerts.leg.bus', { name: busNames(l.routeName ?? '', l.alsoRoutes, t) }) : t('alerts.leg.subway', { line: l.lineId ? LINES[l.lineId]?.name ?? '' : '' }).trim();
/** "염창역.서울도시가스", "사당역 · 총신대입구 방면". */
export const legWhere = (l: SetLeg, t: Tr) =>
  l.kind === 'bus' ? stopLabel(l.stationName ?? '') : `${t('alerts.station', { name: l.target })}${l.heading ? ` · ${t('alerts.toward', { name: l.heading })}` : ''}`;
