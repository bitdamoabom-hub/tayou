/** When a refresh fails the screens keep the last arrivals; past a minute they say how old they are. */
export function staleLabel(fetchedAt: number, now: number): string | null {
  const min = Math.floor((now - fetchedAt) / 60_000);
  return min < 1 ? null : `${min}분 전 정보`;
}

/** Cards without room for a label drop the last value once it is this old. */
export const KEEP_STALE_MS = 120_000;
