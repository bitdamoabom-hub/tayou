// "언제 나가야 하나?": the bus's time to my stop with an error range, and a departure verdict against the walk time.
// Seconds throughout; only rangeText speaks minutes. Spec: docs/superpowers/specs/2026-11-15-home-my-bus-design.md §4–6.
import { tFor, type Tr } from './i18n/index.ts';

/** No predicted time, only stops left: assume this many seconds per stop. Slack for crossings and getting to the curb. */
export const PER_STOP_SEC = 90, WALK_SLACK_SEC = 60;

export type Band = { eta: number; early: number; late: number; estimated: boolean };

/** When fetched arrivals were true (ms): received now, minus the server's `age` (s) of the oldest data in them. */
export const dataTime = (receivedMs: number, age: unknown) => receivedMs - (typeof age === 'number' && age > 0 ? age * 1000 : 0);
/** A prediction made at `at` (ms), counted down to `now` (screens refresh every 30–60 s, the minutes keep moving). */
export const secLeft = (sec: number, at: number, now: number) => Math.max(0, sec - (now - at) / 1000);

/** shortcut: fixed rule (early −20%/45s, late +30%/60s); replace with measured per-route error once we log arrivals. */
export function etaBand(sec: number | null, loc: number | null, elapsedSec = 0): Band | null {
  const base = sec ?? (loc !== null ? loc * PER_STOP_SEC : null);
  if (base === null) return null;
  const eta = Math.max(0, base - elapsedSec);
  return { eta, early: Math.max(0, eta - Math.max(45, 0.2 * eta)), late: eta + Math.max(60, 0.3 * eta), estimated: sec === null };
}

export function rangeText(b: Band, t: Tr = tFor('ko')): string {
  const lo = Math.floor(b.early / 60);
  const hi = Math.max(lo + 1, Math.ceil(b.late / 60));
  return t('home.range', { lo, hi });
}

export type Verdict = { kind: 'relaxed' | 'go' | 'hurry' | 'if-late' | 'missed'; leaveIn: number };

/** Judged by the early end: waiting at the stop beats watching the bus leave. */
export function verdict(b: Band, walkSec: number, loc: number | null): Verdict {
  const leaveIn = b.early - walkSec - WALK_SLACK_SEC;
  const kind: Verdict['kind'] =
    loc !== null && loc <= 1 && b.eta < 60 ? 'missed'
    : leaveIn > 60 ? 'relaxed'
    : leaveIn >= -30 ? 'go'
    : b.eta - walkSec >= 0 ? 'hurry'
    : b.late - walkSec >= 0 ? 'if-late'
    : 'missed';
  return { kind, leaveIn };
}

/** Once "지금 나가세요" was shown (at goLeaveIn), don't flip back to "여유" unless the bus slipped by more than 2 minutes. */
export function keepGo(goLeaveIn: number | null, v: Verdict): Verdict {
  return goLeaveIn !== null && v.kind === 'relaxed' && v.leaveIn <= goLeaveIn + 120 ? { kind: 'go', leaveIn: v.leaveIn } : v;
}

/** Seconds per stop for this route right now, from the arrival; the average when it can't tell. */
export function stopsPace(sec: number | null, loc: number | null): { pace: number; estimated: boolean } {
  return sec !== null && loc !== null && sec > 0 && loc > 0 ? { pace: sec / loc, estimated: false } : { pace: PER_STOP_SEC, estimated: true };
}

/** Smallest "N정거장 전" (3~10) that, even when the bus comes early, leaves time to walk. */
export function recommendStops(paceSec: number, walkSec: number): number {
  for (let n = 3; n <= 10; n++) if (etaBand(n * paceSec, null)!.early >= walkSec + WALK_SLACK_SEC) return n;
  return 10;
}
