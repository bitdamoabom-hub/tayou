import postgres, { type Sql } from 'postgres';

let cached: Sql | undefined;

/** Lazy so `next build` works without DATABASE_URL. The Worker passes its own URL (Hyperdrive). */
export function getSql(url = process.env.DATABASE_URL): Sql {
  if (url !== process.env.DATABASE_URL) return connect(url!);
  return (cached ??= connect(url!));
}

// Supabase transaction pooler: no prepared statements. Idle connections close so scripts and lambdas can exit.
// max_pipeline 1: with several queries sent down one busy connection, the pooler drops replies and the pool hangs for good
// (6 parallel queries on max 3 → 3 never return; seen locally and as stalled API calls, 2026-11-16).
const connect = (url: string) => postgres(url, { prepare: false, idle_timeout: 20, max: 3, max_pipeline: 1 });

// Bus API daily limits: lib/quota.ts LIMITS.
// Seoul subway keys have no daily limit (활용사례 approved 2026-11-16): these only stop a runaway loop. 500,000 (user, 2026-11-27).
export const SUBWAY_SCREEN_LIMIT = 500_000;
export const SUBWAY_TT_LIMIT = 90_000; // timetable calls (counter seoul_subway_tt); cached 7 days per station and direction
export const SUBWAY_WORKER_LIMIT = 505_000; // arrival alerts share seoul_subway_arrival with the screens, which stop first
export const SUBWAY_POSITION_LIMIT = 500_000; // line sheet position feed (counter seoul_subway_position), until live/ takes over at launch
/** TAGO subway timetables (counter tago_subway_tt, 2 calls per station and day type, cached 7 days): only a runaway guard. */
export const TAGO_SUBWAY_TT_LIMIT = 20_000;
/** 기상청 초단기실황: 100,000 calls/day on our key; stop at 90% like the other guards. */
export const KMA_LIMIT = 90_000;
/** 하차 알림 position calls (Worker, counter seoul_subway_position_alert): its own guard so 노선 보기 can't use up riders' calls. */
export const RIDE_POSITION_LIMIT = 300_000; // every line ridden all day, every 5 s: 19 × 12 × 60 × 20 h = 273,600

/** Adds n calls to today's (KST) counter and returns the new total. */
export async function countCall(sql: Sql, api: string, n = 1): Promise<number> {
  const rows = await sql`
    insert into api_usage (day, api, calls) values ((now() at time zone 'Asia/Seoul')::date, ${api}, ${n})
    on conflict (day, api) do update set calls = api_usage.calls + ${n}
    returning calls`;
  return rows[0].calls as number;
}

/** Stop and station lists hardly change (re-imported by scripts): browsers keep them 5 min, Vercel's CDN an hour, then refreshes in the background. */
export const STOPS_CACHE = { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' };
