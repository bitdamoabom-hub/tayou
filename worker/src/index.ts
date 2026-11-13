// Cron every minute: check due alerts, send KakaoTalk "나에게 보내기" when a bus is within N stops.
import { neon } from '@neondatabase/serverless';
import { kstNow, isDue, planStation, nextCheckAt, type AlertRow } from '../../lib/alert-logic.ts';
import { fetchStationArrivals, ARRIVAL_API, REGIONS, type Region } from '../../lib/arrivals.ts';
import { countCall, WORKER_LIMIT } from '../../lib/db.ts';
import { getValidAccessToken, sendMemo, type KakaoEnv, type UserTokens } from '../../lib/kakao.ts';

type Env = KakaoEnv & { DATABASE_URL: string; DATA_GO_KR_SERVICE_KEY: string; APP_URL: string };

// Free plan: 50 subrequests per run, and every Neon query is one. Budget: ~7 queries + 1 per station + ≤3 per send.
const MAX_STATIONS = 25;
const MAX_SENDS = 5;

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(run(env));
  },
};

type Due = { row: AlertRow; userId: number; region: Region; stationId: string; mobileNo: string | null };
const keyOf = (region: string, id: string) => `${region}:${id}`;

export async function run(env: Env) {
  const sql = neon(env.DATABASE_URL);
  const runStart = Date.now();
  const now = kstNow(new Date(runStart));
  const rows = await sql`
    select a.id, a.user_id, a.region, a.station_id::text, a.station_name, a.route_id, a.route_name, a.threshold, a.days,
           a.start_time::text, a.end_time::text, a.active, a.last_notified_on::text, s.mobile_no
    from alerts a
    join users u on u.id = a.user_id
    join stations s on s.region = a.region and s.id = a.station_id
    where a.active and u.kakao_status = 'ok'
      and (a.last_notified_on is null or a.last_notified_on < ${now.date}::date)`;
  const due: Due[] = rows.map(r => ({
    row: { id: Number(r.id), routeId: Number(r.route_id), routeName: r.route_name, stationName: r.station_name,
      threshold: r.threshold, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active,
      lastNotifiedOn: r.last_notified_on } as AlertRow,
    userId: Number(r.user_id), region: r.region, stationId: r.station_id, mobileNo: r.mobile_no,
  })).filter(x => isDue(x.row, now));
  console.log(`kst=${now.date} ${now.time} day=${now.dayBit} active=${rows.length} due=${due.length}`);
  if (!due.length) return;

  const byStation = new Map<string, Due[]>();
  for (const d of due) byStation.set(keyOf(d.region, d.stationId), [...(byStation.get(keyOf(d.region, d.stationId)) ?? []), d]);
  const firsts = [...byStation.values()].map(items => items[0]);
  const polls = await sql`
    select region, station_id::text, next_check_at from station_polls
    where (region, station_id) in (select * from unnest(${firsts.map(f => f.region)}::text[], ${firsts.map(f => f.stationId)}::bigint[]))`;
  const nextAt = new Map(polls.map(p => [keyOf(p.region, p.station_id), new Date(p.next_check_at).getTime()]));
  let ready = [...byStation.keys()]
    .filter(k => (nextAt.get(k) ?? 0) <= runStart)
    .sort((a, b) => (nextAt.get(a) ?? 0) - (nextAt.get(b) ?? 0))
    .slice(0, MAX_STATIONS);

  // Reserve each region's quota up front in one query; drop stations that would go over that API's daily limit.
  for (const region of REGIONS) {
    const mine = ready.filter(k => byStation.get(k)![0].region === region);
    if (!mine.length) continue;
    const total = await countCall(sql, ARRIVAL_API[region], mine.length);
    const over = Math.max(0, total - WORKER_LIMIT);
    if (over) { const drop = new Set(mine.slice(mine.length - over)); ready = ready.filter(k => !drop.has(k)); }
  }
  if (!ready.length) return;

  const results = await Promise.all(ready.map(async k => {
    const f = byStation.get(k)![0];
    return { k, arrivals: await fetchStationArrivals(f.region, f.stationId, f.mobileNo, env.DATA_GO_KR_SERVICE_KEY) };
  }));

  const tokens = new Map<number, string | null>();
  const notified: number[] = [];
  const pollRegions: string[] = [], pollIds: string[] = [], pollAts: string[] = [];
  const doneRegions: string[] = [], doneIds: string[] = [];
  let sends = 0;

  for (const { k, arrivals } of results) {
    const items = byStation.get(k)!;
    if (!arrivals) console.error('arrival API failed', k);
    const plan = planStation(items.map(i => i.row), arrivals);
    console.log(k, `arrivals=${arrivals?.length ?? 'fail'}`, `sends=${plan.sends.length}`, `next=${plan.nextMin}`);
    let nextMin = plan.nextMin;
    for (const s of plan.sends) {
      const item = items.find(i => i.row.id === s.alertId)!;
      let ok = false;
      if (sends < MAX_SENDS) {
        sends++;
        try { // one user's broken token must not stop everyone else's alerts
          if (!tokens.has(item.userId)) {
            const [u] = await sql`select id, access_token_enc, refresh_token_enc, access_expires_at from users where id = ${item.userId}`;
            tokens.set(item.userId, u ? await getValidAccessToken(sql, env, u as UserTokens) : null);
          }
          const token = tokens.get(item.userId);
          ok = !!token && await sendMemo(token, s.message, `${env.APP_URL}/alerts`);
        } catch (e) {
          tokens.set(item.userId, null);
          console.error('send failed', item.userId, (e as Error).message);
        }
      }
      console.log('send', s.alertId, ok ? 'ok' : 'FAILED');
      if (ok) notified.push(s.alertId);
      else nextMin = 1; // not sent (send failed or over this run's budget): try again next minute
    }
    const { region, stationId } = items[0];
    if (nextMin === null) { doneRegions.push(region); doneIds.push(stationId); }
    else { pollRegions.push(region); pollIds.push(stationId); pollAts.push(new Date(nextCheckAt(runStart, nextMin)).toISOString()); }
  }

  if (notified.length) await sql`update alerts set last_notified_on = ${now.date}::date where id = any(${notified}::bigint[])`;
  if (pollIds.length) await sql`
    insert into station_polls (region, station_id, next_check_at)
    select * from unnest(${pollRegions}::text[], ${pollIds}::bigint[], ${pollAts}::timestamptz[])
    on conflict (region, station_id) do update set next_check_at = excluded.next_check_at`;
  if (doneIds.length) await sql`
    delete from station_polls
    where (region, station_id) in (select * from unnest(${doneRegions}::text[], ${doneIds}::bigint[]))`;
}
