// Poll while the page is visible: paused in the background, run again on return. One request at a time, so a quick
// hide-and-return during a request can't start a second loop (each loop spends the daily API quota).

type Doc = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

/** Runs `tick` now and again after the ms it returns (null or a throw = stop). Returns stop(). */
export function pollVisible(tick: () => Promise<number | null>, doc: Doc = document): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, running = false, stopped = false;
  const run = async () => {
    clearTimeout(timer);
    if (stopped || running || doc.visibilityState !== 'visible') return;
    running = true;
    let next: number | null = null;
    try { next = await tick(); } catch { next = null; } finally { running = false; }
    if (!stopped && next !== null) timer = setTimeout(run, next);
  };
  const onVisible = () => { if (doc.visibilityState === 'visible') run(); };
  doc.addEventListener('visibilitychange', onVisible);
  run();
  return () => { stopped = true; clearTimeout(timer); doc.removeEventListener('visibilitychange', onVisible); };
}

/** Bus arrivals refresh: every 30s while a bus is within 10 minutes (or the last load failed), else every 60s. */
export function busPollMs(arrivals: { predictTimeSec1: number | null }[] | null): number {
  if (!arrivals) return 30_000;
  return arrivals.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 <= 600) ? 30_000 : 60_000;
}
