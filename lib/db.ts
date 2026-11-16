import postgres, { type Sql } from 'postgres';

let cached: Sql | undefined;

/** Lazy so `next build` works without DATABASE_URL. The Worker passes its own URL (Hyperdrive). */
export function getSql(url = process.env.DATABASE_URL): Sql {
  if (url !== process.env.DATABASE_URL) return connect(url!);
  return (cached ??= connect(url!));
}

// Supabase transaction pooler: no prepared statements. Idle connections close so scripts and lambdas can exit.
const connect = (url: string) => postgres(url, { prepare: false, idle_timeout: 20, max: 3 });

// Per-API daily limits (production accounts are 10,000/day each since 2026-11-14). Counter names: lib/arrivals.ts ARRIVAL_API.
export const SCREEN_LIMIT = 9000; // screens stop here, the rest is kept for alerts
export const WORKER_LIMIT = 9800;
export const SUBWAY_SCREEN_LIMIT = 900; // real-time subway key: 1,000/day until the 활용사례 is approved, then raise this
export const SUBWAY_TT_LIMIT = 900; // timetable calls (counter seoul_subway_tt); cached 7 days per station and direction
export const SUBWAY_WORKER_LIMIT = 950; // arrival alerts share seoul_subway_arrival with the screens (which stop at 900)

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
