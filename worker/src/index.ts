// Cron every minute: check due alerts, send web push when a bus is within N stops / the walk time, or the last bus is near.
import { kstNow, isDue, planStation, nextCheckAt, secondRoundDelay, markGgLast, fitSends, type AlertRow, type Arrival } from '../../lib/alert-logic.ts';
import { fetchStationArrivals, ARRIVAL_API, REGIONS, type Region } from '../../lib/arrivals.ts';
import { fetchRouteLast } from '../../lib/gbis.ts';
import { routeItemsAt, routeArrivalsUrl } from '../../lib/seoul.ts';
import { fetchHedged } from '../../lib/http.ts';
import { countCall, getSql } from '../../lib/db.ts';
import { LIMITS } from '../../lib/quota.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { runSubway, SUBWAY_CRON, type SubwayEnv } from './subway.ts';

// HYPERDRIVE on Cloudflare (Workers verify TLS and Supabase's pooler cert is from its own CA); DATABASE_URL in run-worker-once.
type Env = { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; DATA_GO_KR_SERVICE_KEY: string; APP_URL: string; VAPID_PRIVATE_KEY: string; FCM_SERVICE_ACCOUNT?: string };

// Workers Paid (since 2026-11-16): 10,000 subrequests per run; we stop at 1,000 per round, two rounds per run (counted per DB query and fetch). Going over throws, and the
// final "notified" write must never be lost (it would re-send), so sends are counted against SUBREQUESTS.
const SUBREQUESTS = 1000;
const FINAL_WRITES = 3; // notified + station_polls upsert + delete
const MAX_STATIONS = 150;
const MAX_ROUTE_FETCHES = 4; // 경기 막차: route last-departure lookups per run (cached for the day in route_last)
const ROUTE_API = 'gbis_route';
const ROUTE_LIMIT = LIMITS[ROUTE_API].worker!; // the web app stops earlier (LIMITS.screen)

export default {
  // Two triggers, two runs (each with its own subrequest budget): buses on "* * * * *", subway on SUBWAY_CRON.
  async scheduled(event: { cron: string }, env: Env & SubwayEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(event.cron === SUBWAY_CRON ? runSubway(env) : run(env));
  },
};

type Due = { row: AlertRow; userId: number; paid: boolean; region: Region; stationId: string; mobileNo: string | null; staOrder: number };
const keyOf = (region: string, id: string) => `${region}:${id}`;

export async function run(env: Env) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  try {
    const start = Date.now();
    await round(env, sql);
    const wait = secondRoundDelay(start, Date.now()); // stations within 3 stops of their alert point are due again (nextIntervalMin 0.5)
    if (wait !== null) { await new Promise(r => setTimeout(r, wait)); await round(env, sql); }
  } finally { await sql.end(); }
}

async function round(env: Env, sql: ReturnType<typeof getSql>) {
  const runStart = Date.now();
  const now = kstNow(new Date(runStart));
  let used = 0; // subrequests so far
  used++;
  // Only users with a push subscription can be told anything. 휴가 모드 silences recurring alerts, not one-offs.
  const rows = await sql`
    select a.id, a.user_id, a.region, a.station_id::text, a.station_name, a.route_id, a.route_name, a.threshold, a.days,
           a.start_time::text, a.end_time::text, a.active, a.last_notified_on::text, a.once_on::text, s.mobile_no,
           a.lead_min, a.min_seats, a.skip_holidays, a.kind, a.skip_plate, a.sta_order,
           exists (select 1 from subscriptions b where b.user_id = u.id and b.expires_at > now()) as paid
    from alerts a
    join users u on u.id = a.user_id
    join stations s on s.region = a.region and s.id = a.station_id
    where a.active
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (u.paused_until is null or u.paused_until < ${now.date}::date or a.once_on is not null)
      and (a.last_notified_on is null or a.last_notified_on < ${now.date}::date)
      and (a.once_on is null or a.once_on = ${now.date}::date)`;
  const due: Due[] = rows.map(r => ({
    row: { id: Number(r.id), routeId: Number(r.route_id), routeName: r.route_name, stationName: r.station_name,
      threshold: r.threshold, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active,
      lastNotifiedOn: r.last_notified_on, onceOn: r.once_on, leadMin: r.lead_min, minSeats: r.min_seats,
      skipHolidays: r.skip_holidays, kind: r.kind, skipPlate: r.skip_plate } as AlertRow,
    userId: Number(r.user_id), paid: r.paid === true, region: r.region, stationId: r.station_id, mobileNo: r.mobile_no, staOrder: Number(r.sta_order),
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

  // Seoul stops read their routes' shared 20 s copy (one upstream call per route for screens and alerts alike). The stop's own
  // call (getStationByUid, 10,000/day) is only the fallback, when a route fails or doesn't list the stop.
  const seoulRoutes = [...new Set(ready.flatMap(k => byStation.get(k)!).filter(i => i.region === 'seoul').map(i => i.row.routeId))];
  used += seoulRoutes.length;
  const routeData = new Map(await Promise.all(seoulRoutes.map(async id => [id, await fetchRouteArrivals(env.APP_URL, id)] as const)));
  const fromRoutes = new Map<string, Arrival[]>();
  for (const k of ready) {
    const items = byStation.get(k)!;
    if (items[0].region !== 'seoul') continue;
    const parts = [...new Set(items.map(i => i.row.routeId))].map(id => {
      const i = items.find(x => x.row.routeId === id)!;
      return routeItemsAt(routeData.get(id) ?? [], i.stationId, i.staOrder || null);
    });
    if (parts.every(p => p.length)) fromRoutes.set(k, parts.flat());
  }

  // Reserve each region's quota up front in one query; drop stations that would go over that API's daily limit.
  for (const region of REGIONS) {
    const mine = ready.filter(k => byStation.get(k)![0].region === region && !fromRoutes.has(k));
    if (!mine.length) continue;
    used++;
    const total = await countCall(sql, ARRIVAL_API[region], mine.length);
    const over = Math.max(0, total - LIMITS[ARRIVAL_API[region]].worker!);
    if (over) { const drop = new Set(mine.slice(mine.length - over)); ready = ready.filter(k => !drop.has(k)); }
  }
  if (!ready.length) return;

  const lastDep = await ggLastDepartures(env, sql, ready.flatMap(k => byStation.get(k)!).filter(i => i.region === 'gg' && i.row.kind === 'last'),
    now.date, n => { used += n; });

  const userIds = [...new Set(ready.flatMap(k => byStation.get(k)!.map(i => i.userId)))];
  used += ready.filter(k => !fromRoutes.has(k)).length + 1;
  const [results, subRows] = await Promise.all([
    Promise.all(ready.map(async k => {
      const f = byStation.get(k)![0];
      const arrivals = fromRoutes.get(k) ?? await fetchStationArrivals(f.region, f.stationId, f.mobileNo, env.DATA_GO_KR_SERVICE_KEY);
      return { k, arrivals: arrivals && f.region === 'gg' ? markGgLast(arrivals, lastDep, now.time) : arrivals };
    })),
    sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${userIds}::bigint[])`,
  ]);
  const subsOf = new Map<number, PushSub[]>();
  for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);

  const notified: number[] = [];
  const pollRegions: string[] = [], pollIds: string[] = [], pollAts: string[] = [];
  const doneRegions: string[] = [], doneIds: string[] = [];

  const stations = results.map(({ k, arrivals }) => {
    const items = byStation.get(k)!;
    if (!arrivals) console.error('arrival API failed', k);
    const plan = planStation(items.map(i => i.row), arrivals as Arrival[] | null);
    console.log(k, `arrivals=${arrivals?.length ?? 'fail'}`, `sends=${plan.sends.length}`, `next=${plan.nextMin}`);
    return { items, plan, sends: plan.sends.map(s => {
      const item = items.find(i => i.row.id === s.alertId)!;
      const subs = subsOf.get(item.userId) ?? [];
      return { s, item, subs, cost: pushCost(subs) };
    }) };
  });
  // Reserve the budget for every send first, then send them all at once (one by one, a busy minute outlasts the run).
  const all = stations.flatMap(st => st.sends);
  const fits = fitSends(all.map(x => x.cost), SUBREQUESTS - used - FINAL_WRITES);
  all.forEach((x, i) => { if (fits[i]) used += x.cost; });
  const sent = await Promise.all(all.map((x, i) => {
    if (!fits[i]) return false;
    const again = x.item.paid && x.item.row.kind !== 'last' ? { id: x.s.alertId, plate: x.s.plate } : undefined; // 놓쳤어요 is paid only
    return pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, x.subs, toPayload(x.s.message, busUrl(env.APP_URL, x.item, x.s.plate), again), env.FCM_SERVICE_ACCOUNT);
  }));
  const ok = new Map(all.map((x, i) => [x, sent[i]]));

  for (const { items, plan, sends } of stations) {
    let nextMin = plan.nextMin;
    for (const x of sends) {
      console.log('send', x.s.alertId, ok.get(x) ? 'ok' : 'FAILED', x.s.message.split('\n')[0]);
      if (ok.get(x)) notified.push(x.s.alertId);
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

/** A Seoul-list route's arrivals at every stop, from the web app's CDN copy (counted there). null = failed. */
async function fetchRouteArrivals(app: string, routeId: number): Promise<Arrival[] | null> {
  try {
    const r = await fetchHedged(routeArrivalsUrl(app, String(routeId)));
    if (!r.ok) { console.error('route arrivals', routeId, r.status); return null; }
    return ((await r.json()) as { data: Arrival[] }).data;
  } catch (e) {
    console.error('route arrivals failed', routeId, (e as Error).message);
    return null;
  }
}

/** Tapping the alert opens where that bus is now (app/bus/page.tsx). */
export function busUrl(app: string, d: Due, plate: string | null): string {
  const q = new URLSearchParams({ route: String(d.row.routeId), name: d.row.routeName, s: d.stationId, o: String(d.staOrder) });
  if (plate) q.set('p', plate);
  return `${app}/bus?${q}`;
}

/** Last departure times for the Gyeonggi routes of due 막차 alerts: today's cache, refreshing a few stale routes per run. */
async function ggLastDepartures(env: Env, sql: ReturnType<typeof getSql>, items: Due[], today: string, spend: (n: number) => void) {
  const out = new Map<number, { up: string | null; down: string | null }>();
  const routes = [...new Set(items.map(i => i.row.routeId))];
  if (!routes.length) return out;
  spend(1);
  const cached = await sql`select route_id, up_last, down_last, fetched_on::text from route_last where route_id = any(${routes}::bigint[])`;
  for (const c of cached) out.set(Number(c.route_id), { up: c.up_last, down: c.down_last });
  const stale = routes.filter(r => !cached.some(c => Number(c.route_id) === r && c.fetched_on === today)).slice(0, MAX_ROUTE_FETCHES);
  if (!stale.length) return out;
  spend(1 + stale.length + 1);
  if (await countCall(sql, ROUTE_API, stale.length) > ROUTE_LIMIT) return out;
  const fresh = (await Promise.all(stale.map(async id => ({ id, t: await fetchRouteLast(id, env.DATA_GO_KR_SERVICE_KEY) })))).filter(f => f.t);
  for (const f of fresh) out.set(f.id, f.t!);
  if (fresh.length) await sql`
    insert into route_last (route_id, up_last, down_last, fetched_on)
    select * from unnest(${fresh.map(f => f.id)}::bigint[], ${fresh.map(f => f.t!.up)}::text[], ${fresh.map(f => f.t!.down)}::text[],
                         ${fresh.map(() => today)}::date[])
    on conflict (route_id) do update set up_last = excluded.up_last, down_last = excluded.down_last, fetched_on = excluded.fetched_on`;
  return out;
}
