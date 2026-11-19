// Daily public-API quotas. Calls are counted in memory and synced with api_usage (lib/db.ts countCall) at most every 5 s or
// 50 calls, instead of one upsert per call: at 10,000 users that row would take hundreds of writes a second.
// Spec: docs/superpowers/specs/2026-11-17-bus-quota-design.md.
import { countCall, getSql } from './db.ts';

/** Per counter (api_usage.api): screens stop at `screen`; the Worker stops the day's total at `worker` (none = never). */
export const LIMITS: Record<string, { screen: number; worker?: number }> = {
  // ~500,000/day 운영계정 (2026-11-17)
  tago_arrival: { screen: 480_000, worker: 495_000 },
  tago_location: { screen: 480_000, worker: 495_000 },
  tago_route: { screen: 480_000 },
  seoul_route_arrival: { screen: 480_000, worker: 495_000 },
  // 10,000/day and never more (user, 2026-11-17): alert confirmation, seats near the stop, fallback
  gbis_arrival: { screen: 3_000, worker: 9_800 },
  gbis_location: { screen: 9_500 },
  seoul_arrival: { screen: 9_500, worker: 9_800 },
  seoul_location: { screen: 9_500 },
  gbis_route: { screen: 9_500, worker: 9_800 },
  seoul_route: { screen: 9_500 },
};

// Unsynced calls die with their instance (Vercel recycles them): a small daily limit syncs every few calls (10,000/day → 9).
const SYNC_MS = 5000, SYNC_CALLS = 50;
const syncCalls = (api: string) => Math.min(SYNC_CALLS, Math.max(1, Math.floor(LIMITS[api].screen / 1000)));

export function createQuota(flush: (api: string, n: number) => Promise<number>, now: () => number = Date.now) {
  const state = new Map<string, { total: number; pending: number; syncedAt: number; syncing: Promise<void> | null }>();
  return {
    /** Counts n calls and says whether they're allowed. The total can run over by what other instances spent since their last sync. */
    async spend(api: string, who: 'screen' | 'worker', n = 1): Promise<boolean> {
      const limit = LIMITS[api]?.[who];
      if (limit === undefined) return false;
      let s = state.get(api);
      if (!s) state.set(api, s = { total: 0, pending: 0, syncedAt: -Infinity, syncing: null });
      // One sync at a time: requests arriving while it writes wait for it instead of sending the same pending calls again
      // (that counted 600 calls as 40,000 and later pushed negative totals into api_usage).
      if (!s.syncing && (now() - s.syncedAt >= SYNC_MS || s.pending >= syncCalls(api))) {
        const st = s, sent = s.pending;
        st.syncing = flush(api, sent)
          .then(total => { st.total = total; st.pending -= sent; st.syncedAt = now(); }, () => { /* keep counting; the next sync sends it */ })
          .finally(() => { st.syncing = null; });
      }
      if (s.syncing) await s.syncing;
      if (s.total + s.pending + n > limit) return false;
      s.pending += n;
      return true;
    },
  };
}

/** One per server instance: Vercel functions and scripts. */
export const screenQuota = createQuota((api, n) => countCall(getSql(), api, n));
