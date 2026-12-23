// Home's "지금" card: which one thing to show right now. Spec: docs/superpowers/specs/2026-11-15-home-now-design.md.
import { WALK_SLACK_SEC } from './eta.ts';

/** Show the last train from this many minutes before it leaves. */
export const LAST_WINDOW_MIN = 150;

/** From 21:00 the home talks about the last train. */
export const isNight = (clock: string) => clock >= '21:00' || clock < '02:00'; // shortcut: fixed window; trains past 02:00 never show, fine for Seoul

export type NowKind = 'notice' | 'last' | 'bus' | null;

/** A 지연·무정차 notice on my line → the last train when it's close → my bus → nothing. */
export function nowKind(i: { notice: unknown; lastMin: number | null; bus: boolean }): NowKind {
  if (i.notice) return 'notice';
  if (i.lastMin !== null && i.lastMin > 0 && i.lastMin <= LAST_WINDOW_MIN) return 'last';
  return i.bus ? 'bus' : null;
}

/** "HH:MM" to leave for a timetable time (may be 24:xx+) with a walk of walkMin. */
export function leaveBy(last: string, walkMin: number): string {
  const [h, m, s] = last.split(':').map(Number);
  const t = Math.floor((h * 3600 + m * 60 + (s || 0) - walkMin * 60 - WALK_SLACK_SEC) / 60);
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
