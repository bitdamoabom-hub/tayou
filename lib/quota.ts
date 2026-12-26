// Daily public-API quotas. Calls are counted in memory and synced with api_usage (lib/db.ts countCall) at most every 5 s or
// 50 calls, instead of one upsert per call: at 10,000 users that row would take hundreds of writes a second.
// Spec: docs/superpowers/specs/2026-11-17-bus-quota-design.md.
import { countCall, getSql } from './db.ts';

/** Per counter (api_usage.api): screens stop at `screen`; the Worker stops the day's total at `worker` (none = never).
 *  paced: screens may only spend the share of `screen` the day has reached so far (pacedShare), most of it at commute hours (peak, 70% unless given). */
export const LIMITS: Record<string, { screen: number; worker?: number; paced?: boolean; peak?: number }> = {
  // ~500,000/day 운영계정 (2026-11-17)
  tago_arrival: { screen: 480_000, worker: 495_000 },
  tago_location: { screen: 480_000, worker: 495_000 },
  tago_route: { screen: 480_000 },
  // 10,000/day per function and never more (user, 2026-11-17): seats, alerts on several routes at a stop, and at commute hours the stop screens' first source (user, 2026-12-26). Seats, crowding, plates and
  // low-floor on screens are spent mostly at commute hours (user, 2026-11-24): a morning rush can't leave the evening none.
  gbis_arrival: { screen: 9_500, worker: 9_800, paced: true, peak: 0.9 }, // alerts have gbis_route_stop, so nearly all of it is for screens (user, 2026-12-26)
  gbis_route_stop: { screen: 0, worker: 9_800 }, // getBusArrivalItemv2, one route at one stop: alerts only
  gbis_location: { screen: 9_500, worker: 9_800, paced: true },
  // Seoul bus: 10,000/day per 상세기능 (활용신청 page, 2026-11-24), so each feature has its own: stop screens getStationByUid,
  // route positions getBusPosByRtid, single-route alerts getArrInfoByRoute, route-wide copies for the rest (spec 2026-11-24-seoul-bus-api-split).
  // Every Seoul bus feature we call raised to 50,000/day (2026-11-25: 정류소 getStationByUid, 도착 getArrInfoByRouteAll·
  // getArrInfoByRoute, 위치 getBusPosByRtid·getBusPosByVehId): 2% under it, alerts keep at least 7,000 of the stop calls.
  seoul_arrival: { screen: 42_000, worker: 49_000, paced: true },
  seoul_location: { screen: 49_000, paced: true },
  seoul_route_arrival: { screen: 48_000, paced: true }, // the Worker reads the app's copy, so it counts as screen
  seoul_route_stop: { screen: 0, worker: 49_000 },
  seoul_bus_veh: { screen: 0, worker: 49_000 }, // getBusPosByVehId: bus ride alerts on a route one person rides
  // 대전 city API: 1,000,000/day (2026-12-04); what runs out is its per-second limit (lib/daejeon.ts, the Worker's DJ_GAP_MS).
  dj_arrival: { screen: 900_000, worker: 980_000 },
  dj_location: { screen: 900_000, worker: 980_000 },
  gbis_route: { screen: 9_500, worker: 9_800 },
  seoul_route: { screen: 9_500 },
};

/** Commute hours (KST, 07~09시·17~22시, user 2026-11-24) get `peak` of a paced day, the other 17 hours the rest, evenly within each hour. */
const PEAK = new Set([7, 8, 17, 18, 19, 20, 21]);

/** The share of a paced day's budget usable by KST minute-of-day m (0..1440); what an hour leaves unused carries forward. */
export function pacedShare(m: number, peak = 0.7): number {
  const h = Math.min(23, Math.floor(m / 60)), of = (i: number) => (PEAK.has(i) ? peak / PEAK.size : (1 - peak) / (24 - PEAK.size));
  let sum = of(h) * Math.min(1, (m - h * 60) / 60);
  for (let i = 0; i < h; i++) sum += of(i);
  return sum;
}
const kstMinute = (ms: number) => (Math.floor(ms / 60_000) + 9 * 60) % 1440;
/** Commute hours now: only then do stop screens ask GBIS first, and may GBIS positions stand in for TAGO's (user, 2026-12-24·26). */
export const isCommute = (ms = Date.now()) => PEAK.has(Math.floor(kstMinute(ms) / 60));

// Unsynced calls die with their instance (Vercel recycles them): a small daily limit syncs every few calls (10,000/day → 9).
const SYNC_MS = 5000, SYNC_CALLS = 50;
const syncCalls = (api: string) => Math.min(SYNC_CALLS, Math.max(1, Math.floor(LIMITS[api].screen / 1000)));

export function createQuota(flush: (api: string, n: number) => Promise<number>, now: () => number = Date.now) {
  const state = new Map<string, { total: number; pending: number; syncedAt: number; syncing: Promise<void> | null }>();
  return {
    /** Counts n calls and says whether they're allowed. The total can run over by what other instances spent since their last sync.
     *  upTo: allowed only within this part of the limit, so the rest stays for calls that matter more; n = 0 only asks. */
    async spend(api: string, who: 'screen' | 'worker', n = 1, upTo = 1): Promise<boolean> {
      const l = LIMITS[api], base = l?.[who];
      if (base === undefined) return false;
      const limit = Math.floor((l.paced && who === 'screen' ? base * pacedShare(kstMinute(now()), l.peak) : base) * upTo);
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
