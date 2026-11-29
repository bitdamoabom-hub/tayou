// 한글 이름 크게 (2026-11-30, a foreign user: the Hangul beside the romanised name, big enough to match the sign outside the window,
// a second way to know the stop if the alert is missed). Shown beside translated stop and station names on the 길찾기 guide,
// its steps and the 하차 sheets.
import { stationTitle } from './subway.ts';

const QUALIFIER = /\s*\((중|미정차|경유|가상)\)\s*$/; // route-table notes, not on the sign

/** The Korean name as the sign says it, for a stop or station shown as `shown`; null when `shown` is already that Korean. */
export function signKo(kind: 'bus' | 'subway', name: string, shown: string): string | null {
  const bare = name.replace(QUALIFIER, '');
  const ko = kind === 'subway' ? stationTitle(bare) : bare;
  return [ko, name, bare].includes(shown) ? null : ko;
}
