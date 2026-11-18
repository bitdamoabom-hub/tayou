// Home header ("지금 나가면"): which favorite or nearby place it shows, bus or subway. Pure.

export type HeroMode = 'auto' | 'bus' | 'subway';
export const HERO_MODE_KEY = 'tayou.heroMode'; // per device, localStorage
export const BAR = 4; // segments = the last 4 stops before mine

export const parseMode = (v: string | null): HeroMode => (v === 'bus' || v === 'subway' ? v : 'auto');

/** undefined = still loading, null = nothing there. auto = the sooner one (no time loses, ties go to the bus);
 *  bus/subway = that one, or the other when that kind has nothing. */
export function heroPick<T extends { sec: number | null }>(mode: HeroMode, bus: T | null | undefined, subway: T | null | undefined): T | null | undefined {
  if (mode === 'bus') return bus === null ? subway : bus;
  if (mode === 'subway') return subway === null ? bus : subway;
  if (bus === null) return subway;
  if (subway === null) return bus;
  if (bus === undefined || subway === undefined) return undefined;
  return (subway.sec ?? Infinity) < (bus.sec ?? Infinity) ? subway : bus;
}

/** Filled segments of the BAR for a vehicle `stops` away from mine. */
export const barFill = (stops: number | null) => (stops === null ? 0 : Math.max(0, BAR - stops));
/** Class of each BAR segment, left (where the bus comes from) → right (my stop): done ones 'on', the bus's 'on head'. */
export const barSegs = (fill: number) => Array.from({ length: BAR }, (_, i) => (i < fill ? (i === fill - 1 ? 'on head' : 'on') : ''));
