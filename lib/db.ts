import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

type Sql = NeonQueryFunction<false, false>;
let cached: Sql | undefined;

/** Lazy so `next build` works without DATABASE_URL. The Worker passes its own URL. */
export function getSql(url = process.env.DATABASE_URL): Sql {
  if (url !== process.env.DATABASE_URL) return neon(url!);
  return (cached ??= neon(url!));
}

// Per-API daily limits (dev accounts are 1,000/day each). Counter names: lib/arrivals.ts ARRIVAL_API.
export const SCREEN_LIMIT = 900; // screens stop here, the rest is kept for alerts
export const WORKER_LIMIT = 980;

/** Adds n calls to today's (KST) counter and returns the new total. */
export async function countCall(sql: Sql, api: string, n = 1): Promise<number> {
  const rows = await sql`
    insert into api_usage (day, api, calls) values ((now() at time zone 'Asia/Seoul')::date, ${api}, ${n})
    on conflict (day, api) do update set calls = api_usage.calls + ${n}
    returning calls`;
  return rows[0].calls as number;
}
