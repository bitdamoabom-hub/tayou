// Poll while the page is visible: paused in the background, run again on return. One request at a time, so a quick
// hide-and-return during a request can't start a second loop (each loop spends the daily API quota).
// Also paused after IDLE_MS without a touch (a PC tab left open stays "visible"): the next touch refreshes at once.

type Doc = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

export const IDLE_MS = 3 * 60_000;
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

/** Bus arrival screens: every 30 s while some bus is within 10 minutes, else every 60 s (user 2026-11-25, to stretch the
 *  10,000/day Seoul quota; predictions 10–20 min out are ±67 s anyway, measured 11-24). */
export function arrivalPollMs(arrivals: { predictTimeSec1: number | null }[]): number {
  return arrivals.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 <= 600) ? 30_000 : 60_000;
}
