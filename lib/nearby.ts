// "내 주변" helpers shared by the home picker, /buses and /subway. Spec §4-1, §4-2, §4-3.

const PATH_FACTOR = 1.3, WALK_M_PER_MIN = 75, PLATFORM_MIN = 2;

/** Walking minutes from a straight-line distance; subway adds the gate-to-platform walk. 1..30. */
export function walkMinFromDist(m: number, subway: boolean): number {
  const min = Math.ceil((m * PATH_FACTOR) / WALK_M_PER_MIN) + (subway ? PLATFORM_MIN : 0);
  return Math.min(30, Math.max(1, min));
}

export type GeoState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';

/** What a card or screen opens with: a logged-in favorite, the nearest place, a "allow location" button, or search. */
export function previewSource(o: { loggedIn: boolean; favCount: number; geo: GeoState }): 'favorite' | 'nearby' | 'ask' | 'search' | 'wait' {
  if (o.loggedIn && o.favCount > 0) return 'favorite';
  if (o.geo === 'granted') return 'nearby';
  if (o.geo === 'prompt') return 'ask';
  if (o.geo === 'denied' || o.geo === 'unsupported') return 'search';
  return 'wait';
}
