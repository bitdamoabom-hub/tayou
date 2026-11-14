// fetch for the public data APIs. They sometimes take ~9s to answer one request (measured 2026-11-15: connect 10ms,
// TLS 25ms, first byte 8.3~9.5s; 8 of 240 apis.data.go.kr calls, about one every 30s; ws.bus.go.kr never) while the next
// request answers in ~50ms. So: if no answer by hedgeMs, send the same
// request again and take whichever answers first. Costs one extra API call, only on the slow ones.

type Opts = { timeoutMs?: number; hedgeMs?: number };

/** No hedgeMs = a single request (the Worker: a second request would break its per-run subrequest budget). */
export async function fetchHedged(url: string, { timeoutMs = 8000, hedgeMs }: Opts = {}): Promise<Response> {
  const first = new AbortController(), second = new AbortController();
  // Not cleared on success: it also bounds reading the body. unref: don't keep a script alive for it (Node only).
  const stop = setTimeout(() => { first.abort(); second.abort(); }, timeoutMs);
  (stop as { unref?: () => void }).unref?.();
  const a = fetch(url, { signal: first.signal });
  if (!hedgeMs) return a;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const b = new Promise<Response>((resolve, reject) => {
    timer = setTimeout(() => fetch(url, { signal: second.signal }).then(resolve, reject), hedgeMs);
  });
  try {
    const r = await Promise.any([a.then(r => (second.abort(), r)), b.then(r => (first.abort(), r))]);
    return r;
  } catch (e) {
    throw (e as AggregateError).errors?.[0] ?? e;
  } finally {
    clearTimeout(timer);
  }
}
