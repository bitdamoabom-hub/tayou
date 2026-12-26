// Poll while the page is visible: paused in the background, run again on return. One request at a time, so a quick
// hide-and-return during a request can't start a second loop (each loop spends the daily API quota).
// Also paused after IDLE_MS without a touch (a PC tab left open stays "visible"): the next touch refreshes at once.

type Doc = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

export const IDLE_MS = 60_000;
const INPUT = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/** Runs `tick` now and again after the ms it returns (null or a throw = stop). Returns stop(). */
export function pollVisible(tick: () => Promise<number | null>, doc: Doc = document, idleMs = IDLE_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, running = false, stopped = false, idle = false, inputAt = Date.now();
  const run = async () => {
    clearTimeout(timer);
    if (stopped || running || doc.visibilityState !== 'visible') return;
    if (Date.now() - inputAt > idleMs) { idle = true; return; }
    running = true;
    let next: number | null = null;
    try { next = await tick(); } catch { next = null; } finally { running = false; }
    if (!stopped && next !== null) timer = setTimeout(run, next);
  };
  const onVisible = () => { if (doc.visibilityState === 'visible') { inputAt = Date.now(); run(); } };
  const onInput = () => { inputAt = Date.now(); if (idle) { idle = false; run(); } };
  doc.addEventListener('visibilitychange', onVisible);
  for (const e of INPUT) doc.addEventListener(e, onInput, { passive: true });
  run();
  return () => {
    stopped = true; clearTimeout(timer);
    doc.removeEventListener('visibilitychange', onVisible);
    for (const e of INPUT) doc.removeEventListener(e, onInput);
  };
}

/** For one poll loop: an answer whose seats came too late (late) is asked for again in a second, when the server holds them. Once, then the usual pace. */
export const lateOnce = () => { let asked = false; return (late: unknown, ms: number) => ((asked = !!late && !asked) ? 1000 : ms); };

const FIRST_LEAD_MIN = 10, NIGHT_GAP_MIN = 8 * 60;

/** Bus arrival screens: every 30 s while some bus is within 5 minutes, else every 60 s (user 2026-11-25, to stretch the Seoul
 *  quota). Every bus here 운행종료 with its first-bus time (Seoul): nothing to ask until 10 min before the earliest one (user
 *  2026-11-25). Only across a night gap (under 8 h away): a first bus long past means a route not running today, so keep asking. */
export function arrivalPollMs(arrivals: { predictTimeSec1: number | null; ended?: string | null }[], now = Date.now()): number {
  if (arrivals.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 <= 300)) return 30_000;
  if (arrivals.length && arrivals.every(a => a.ended)) {
    const m = (Math.floor(now / 60_000) + 9 * 60) % 1440; // KST minute of day
    const until = Math.min(...arrivals.map(a => (Number(a.ended!.slice(0, 2)) * 60 + Number(a.ended!.slice(2)) - m + 1440) % 1440));
    if (until > FIRST_LEAD_MIN && until < NIGHT_GAP_MIN) return (until - FIRST_LEAD_MIN) * 60_000;
  }
  return 60_000;
}
