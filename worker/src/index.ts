// Cron every minute: check due alerts, send web push + KakaoTalk "나에게 보내기" when a bus is within N stops.
import { kstNow, isDue, planStation, nextCheckAt, type AlertRow } from '../../lib/alert-logic.ts';
import { fetchStationArrivals, ARRIVAL_API, REGIONS, type Region } from '../../lib/arrivals.ts';
import { countCall, getSql, WORKER_LIMIT } from '../../lib/db.ts';
import { getValidAccessToken, needsRefresh, sendMemo, type KakaoEnv, type UserTokens } from '../../lib/kakao.ts';
import { pushAll, toPayload, type PushSub } from '../../lib/push.ts';

// HYPERDRIVE on Cloudflare (Workers verify TLS and Supabase's pooler cert is from its own CA); DATABASE_URL in run-worker-once.
type Env = KakaoEnv & { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; DATA_GO_KR_SERVICE_KEY: string; APP_URL: string; VAPID_PRIVATE_KEY: string };

// Free plan: 50 subrequests per run (counted per DB query and fetch, which over-counts the one DB connection). Going over throws, and the
// final "notified" write must never be lost (it would re-send), so sends are counted against SUBREQUESTS.
const SUBREQUESTS = 50;
const FINAL_WRITES = 3; // notified + station_polls upsert + delete
const MAX_STATIONS = 20;

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(run(env));
  },
};

type Due = { row: AlertRow; userId: number; region: Region; stationId: string; mobileNo: string | null; user: UserTokens; kakaoOk: boolean };
const keyOf = (region: string, id: string) => `${region}:${id}`;

export async function run(env: Env) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  try { await round(env, sql); } finally { await sql.end(); }
}

async function round(env: Env, sql: ReturnType<typeof getSql>) {
  const runStart = Date.now();
  const now = kstNow(new Date(runStart));
  let used = 0; // subrequests so far
  used++;
  // Token columns come along so sending needs no per-user query. Users with no working channel are skipped.
  const rows = await sql`
    select a.id, a.user_id, a.region, a.station_id::text, a.station_name, a.route_id, a.route_name, a.threshold, a.days,
           a.start_time::text, a.end_time::text, a.active, a.last_notified_on::text, a.once_on::text, s.mobile_no,
           u.kakao_status, u.access_token_enc, u.refresh_token_enc, u.access_expires_at
    from alerts a
    join users u on u.id = a.user_id
    join stations s on s.region = a.region and s.id = a.station_id
    where a.active
      and (u.kakao_status = 'ok' or exists (select 1 from push_subscriptions p where p.user_id = u.id))
      and (a.last_notified_on is null or a.last_notified_on < ${now.date}::date)
      and (a.once_on is null or a.once_on = ${now.date}::date)`;
  const due: Due[] = rows.map(r => ({
    row: { id: Number(r.id), routeId: Number(r.route_id), routeName: r.route_name, stationName: r.station_name,
      threshold: r.threshold, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active,
      lastNotifiedOn: r.last_notified_on, onceOn: r.once_on } as AlertRow,
    userId: Number(r.user_id), region: r.region, stationId: r.station_id, mobileNo: r.mobile_no, kakaoOk: r.kakao_status === 'ok',
    user: { id: Number(r.user_id), access_token_enc: r.access_token_enc, refresh_token_enc: r.refresh_token_enc, access_expires_at: r.access_expires_at },
  })).filter(x => isDue(x.row, now));
  console.log(`kst=${now.date} ${now.time} day=${now.dayBit} active=${rows.length} due=${due.length}`);
  if (!due.length) return;

  const byStation = new Map<string, Due[]>();
  for (const d of due) byStation.set(keyOf(d.region, d.stationId), [...(byStation.get(keyOf(d.region, d.stationId)) ?? []), d]);
  const firsts = [...byStation.values()].map(items => items[0]);
  used++;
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
    used++;
    const total = await countCall(sql, ARRIVAL_API[region], mine.length);
    const over = Math.max(0, total - WORKER_LIMIT);
    if (over) { const drop = new Set(mine.slice(mine.length - over)); ready = ready.filter(k => !drop.has(k)); }
  }
  if (!ready.length) return;

  const userIds = [...new Set(ready.flatMap(k => byStation.get(k)!.map(i => i.userId)))];
  used += ready.length + 1;
  const [results, subRows] = await Promise.all([
    Promise.all(ready.map(async k => {
      const f = byStation.get(k)![0];
      return { k, arrivals: await fetchStationArrivals(f.region, f.stationId, f.mobileNo, env.DATA_GO_KR_SERVICE_KEY) };
    })),
    sql`select user_id, endpoint, p256dh, auth from push_subscriptions where user_id = any(${userIds}::bigint[])`,
  ]);
  const subsOf = new Map<number, PushSub[]>();
  for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);

  const tokens = new Map<number, string | null>(); // Kakao access token per user, once per run
  const notified: number[] = [];
  const pollRegions: string[] = [], pollIds: string[] = [], pollAts: string[] = [];
  const doneRegions: string[] = [], doneIds: string[] = [];
  const url = `${env.APP_URL}/alerts`;

  for (const { k, arrivals } of results) {
    const items = byStation.get(k)!;
    if (!arrivals) console.error('arrival API failed', k);
    const plan = planStation(items.map(i => i.row), arrivals);
    console.log(k, `arrivals=${arrivals?.length ?? 'fail'}`, `sends=${plan.sends.length}`, `next=${plan.nextMin}`);
    let nextMin = plan.nextMin;
    for (const s of plan.sends) {
      const item = items.find(i => i.row.id === s.alertId)!;
      const subs = subsOf.get(item.userId) ?? [];
      const kakao = item.kakaoOk && tokens.get(item.userId) !== null;
      // push: one per device + a possible delete of dead ones; kakao: send + refresh (fetch + update) when due
      const cost = (subs.length ? subs.length + 1 : 0) + (kakao ? 1 + (!tokens.has(item.userId) && needsRefresh(item.user) ? 2 : 0) : 0);
      let ok = false;
      if (used + cost + FINAL_WRITES <= SUBREQUESTS) {
        used += cost;
        const [pushed, talked] = await Promise.all([
          subs.length ? pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(s.message, url)) : false,
          kakao ? (async () => {
            try { // one user's broken token must not stop everyone else's alerts
              if (!tokens.has(item.userId)) tokens.set(item.userId, await getValidAccessToken(sql, env, item.user));
              const token = tokens.get(item.userId);
              return !!token && await sendMemo(token, s.message, url);
            } catch (e) {
              tokens.set(item.userId, null);
              console.error('kakao send failed', item.userId, (e as Error).message);
              return false;
            }
          })() : false,
        ]);
        ok = pushed || talked;
        console.log('send', s.alertId, `push=${subs.length ? pushed : '-'}`, `kakao=${kakao ? talked : '-'}`);
      }
      console.log('send', s.alertId, ok ? 'ok' : 'FAILED', s.message.split('\n')[0]);
      if (ok) notified.push(s.alertId);
      else nextMin = 1; // not sent (send failed or over this run's budget): try again next minute
    }
    const { region, stationId } = items[0];
    if (nextMin === null) { doneRegions.push(region); doneIds.push(stationId); }
    else { pollRegions.push(region); pollIds.push(stationId); pollAts.push(new Date(nextCheckAt(runStart, nextMin)).toISOString()); }
  }

  if (notified.length) await sql`update alerts set last_notified_on = ${now.date}::date, active = active and once_on is null where id = any(${notified}::bigint[])`;
  if (pollIds.length) await sql`
    insert into station_polls (region, station_id, next_check_at)
    select * from unnest(${pollRegions}::text[], ${pollIds}::bigint[], ${pollAts}::timestamptz[])
    on conflict (region, station_id) do update set next_check_at = excluded.next_check_at`;
  if (doneIds.length) await sql`
    delete from station_polls
    where (region, station_id) in (select * from unnest(${doneRegions}::text[], ${doneIds}::bigint[]))`;
}
