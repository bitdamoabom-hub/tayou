// Cron every minute: check due alerts, send web push when a bus is within N stops / the walk time, or the last bus is near.
import { dayOf, kstNow, isDue, nightOf, planStation, nextCheckAt, secondRoundDelay, nightTime, markGgLast, fitSends, needsConfirm, planTagoFallback, routesOf, rowAt, LAST_MIN, type AlertRow, type Send, type Arrival } from '../../lib/alert-logic.ts';
import { fetchStationArrivals, ARRIVAL_API } from '../../lib/arrivals.ts';
import { DJ_CITY, type Region } from '../../lib/region.ts';
import { djIsLast, fetchDjArrivals, fetchDjPositions } from '../../lib/daejeon.ts';
import { fetchRouteLast, fetchRouteStopArrivals } from '../../lib/gbis.ts';
import { stationFromRoutes, routeArrivalsUrl, planSeoulStops, fetchSeoulRouteStopArrivals, watchedAt } from '../../lib/seoul.ts';
import { fetchTagoArrivals, parseTagoArrivals, routesAt } from '../../lib/tago.ts';
import { fetchHedged } from '../../lib/http.ts';
import { countCall, getSql } from '../../lib/db.ts';
import { LIMITS } from '../../lib/quota.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { limitPlan } from '../../lib/plan.ts';
import { claimAlerts, releaseAlerts, type Claim } from './claim.ts';
import { runSubway, SUBWAY_CRON, type SubwayEnv } from './subway.ts';
import { runCity, CITY_CRON, PLACES_CRON, type CityEnv } from './city.ts';
import { busKind, logOf } from '../../lib/notifications.ts';
import { isLang } from '../../lib/i18n/index.ts';
import { logNotifications, pruneNotifications } from '../../lib/notifications-server.ts';
import { fillUnseen, hopSec, type Service } from '../../lib/unseen.ts';
import type { BusPos } from '../../lib/bus-position.ts';
import { busRideRounds, positions } from './bus-ride.ts';
import { busWait, waitLive, type LiveWait } from '../../lib/live.ts';
import { loadLive, ringAt, sendLive, waitNexts, waitsOf, type LiveNext, type Waits } from './live.ts';

// HYPERDRIVE on Cloudflare (Workers verify TLS and Supabase's pooler cert is from its own CA); DATABASE_URL in run-worker-once.
type Env = { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; DATA_GO_KR_SERVICE_KEY: string; APP_URL: string; VAPID_PRIVATE_KEY: string; FCM_SERVICE_ACCOUNT?: string; PLANS_ON?: string };

// Workers Paid (since 2026-11-16): 10,000 subrequests per run; we stop at 1,000 per round, two rounds per run (counted per DB query and fetch). Going over throws,
// so sends are counted against SUBREQUESTS.
const SUBREQUESTS = 1000;
const FINAL_WRITES = 5; // releaseAlerts + station_polls upsert + delete + 받은 알림 log + live_state upsert
const MAX_STATIONS = 150;
const MAX_POSITIONS = 100; // routes a round may ask the buses of (fillUnseen); the sends need the rest of the budget
const MAX_ROUTE_FETCHES = 4; // 경기 막차: route last-departure lookups per run (cached for the day in route_last)
// Daejeon refuses bursts (its per-second limit isn't published; 10 at once without a pause got 80 answers, then 429): 10 a second.
// shortcut: the whole round waits for them; past ~50 due Daejeon stops (5 s) give Daejeon its own cron.
const DJ_GAP_MS = 100;
const ROUTE_API = 'gbis_route';
const ROUTE_LIMIT = LIMITS[ROUTE_API].worker!; // the web app stops earlier (LIMITS.screen)

export default {
  // Two triggers, two runs (each with its own subrequest budget): buses on "* * * * *", subway on SUBWAY_CRON.
  // Two more, CITY_CRON and PLACES_CRON: 서울 돌발정보 and 실시간 도시데이터 (worker/src/city.ts).
  async scheduled(event: { cron: string; scheduledTime: number }, env: Env & SubwayEnv & CityEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(event.cron === SUBWAY_CRON ? runSubway(env) : event.cron === CITY_CRON || event.cron === PLACES_CRON ? runCity(env, event.cron, event.scheduledTime) : run(env));
  },
};

type Due = { row: AlertRow; userId: number; paid: boolean; region: Region; stationId: string; mobileNo: string | null; staOrder: number; routine: boolean; setNo: number | null };
const keyOf = (region: string, id: string) => `${region}:${id}`;

export async function run(env: Env) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  const start = Date.now();
  const rides = busRideRounds(env, sql, start);
  try {
    const look = () => round(env, sql).catch(e => console.error('bus alert round failed', (e as Error).message)); // one failed look must not cost the other
    await look();
    const wait = secondRoundDelay(start, Date.now()); // stations within 3 stops of their alert point are due again (nextIntervalMin 0.5)
    if (wait !== null) { await new Promise(r => setTimeout(r, wait)); await look(); }
    // 받은 알림: seen + 30 min or 24 h unseen are gone (the API hides them anyway); every 10 minutes, one query.
    if (new Date(start).getUTCMinutes() % 10 === 0) await pruneNotifications(sql).catch(e => console.error('notification prune failed', (e as Error).message));
  } finally { await rides; await sql.end(); }
}

async function round(env: Env, sql: ReturnType<typeof getSql>) {
  const runStart = Date.now();
  const now = kstNow(new Date(runStart)), night = nightOf(now); // night: the 막차 alerts' clock
  let used = 0; // subrequests so far
  used++;
  // Only users with a push subscription can be told anything. 휴가 모드 silences recurring alerts, not one-offs.
  // Today's day and window are filtered here (isDue repeats them, plus holidays): only alerts watching now leave the DB (egress).
  const rows = await sql`
    select a.id, a.user_id, a.region, a.station_id::text,
           coalesce(case when u.lang in ('en', 'zh', 'ja') then s.names->>u.lang end, a.station_name) as station_name, -- shown only (push text)
           a.route_id, a.route_name, a.threshold, a.days,
           a.start_time::text, a.end_time::text, a.active, a.last_notified_on::text, a.once_on::text, s.mobile_no,
           a.lead_min, a.min_seats, a.skip_holidays, a.kind, a.skip_plate, a.sta_order, a.routine, a.also_routes,
           exists (select 1 from subscriptions b where b.user_id = u.id and b.expires_at > now()) as paid, u.lang,
           (select r.set_no from routines r where r.alert_id = a.id limit 1) as set_no
    from alerts a
    join users u on u.id = a.user_id
    join stations s on s.region = a.region and s.id = a.station_id
    where a.active
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (u.paused_until is null or u.paused_until < ${now.date}::date or a.once_on is not null)
      and case when a.kind = 'last'
        then (a.last_notified_on is null or a.last_notified_on < ${night.date}::date) and (a.days & ${night.dayBit}::int) <> 0
        else (a.last_notified_on is null or a.last_notified_on < ${now.date}::date) and (a.days & ${now.dayBit}::int) <> 0
          and (a.once_on is null or a.once_on = ${now.date}::date) and a.start_time <= ${now.time}::time and ${now.time}::time < a.end_time end`;
  const due: Due[] = rows.map(r => ({
    row: { id: Number(r.id), routeId: Number(r.route_id), routeName: r.route_name, stationName: r.station_name,
      threshold: r.threshold, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active,
      lastNotifiedOn: r.last_notified_on, onceOn: r.once_on, leadMin: r.lead_min, minSeats: r.min_seats,
      skipHolidays: r.skip_holidays, kind: r.kind, skipPlate: r.skip_plate,
      alsoRoutes: Array.isArray(r.also_routes) ? r.also_routes.map((x: any) => ({ routeId: Number(x.routeId), routeName: String(x.routeName), staOrder: Number(x.staOrder) })) : null,
      lang: isLang(r.lang) ? r.lang : 'ko', staOrder: Number(r.sta_order) } as AlertRow,
    userId: Number(r.user_id), paid: r.paid === true, region: r.region, stationId: r.station_id, mobileNo: r.mobile_no, staOrder: Number(r.sta_order), routine: r.routine === true,
    setNo: r.set_no == null ? null : Number(r.set_no),
  })).filter(x => isDue(x.row, now));
  console.log(`kst=${now.date} ${now.time} day=${now.dayBit} window=${rows.length} due=${due.length}`);
  // 잠금화면 대기 줄: read stops give fresh lines, the rest keep theirs (worker/src/live.ts); a round with nothing read still ends them.
  const waits: Waits = { mode: 'bus', due: new Set(due.map(d => d.row.id)), read: new Set(), fresh: new Map() };
  const liveOnly = async () => {
    used++;
    const live = await loadLive(sql, [], 'bus');
    await sendLive(sql, env.FCM_SERVICE_ACCOUNT, live, waitNexts(waits, live, new Set(), Date.now()), [], Date.now(), SUBREQUESTS - used);
  };
  if (!due.length) return liveOnly();

  const byStation = new Map<string, Due[]>();
  for (const d of due) byStation.set(keyOf(d.region, d.stationId), [...(byStation.get(keyOf(d.region, d.stationId)) ?? []), d]);
  const firsts = [...byStation.values()].map(items => items[0]);
  used++;
  const polls = await sql`
    select region, station_id::text, next_check_at, gone from station_polls
    where (region, station_id) in (select * from unnest(${firsts.map(f => f.region)}::text[], ${firsts.map(f => f.stationId)}::bigint[]))`;
  const nextAt = new Map(polls.map(p => [keyOf(p.region, p.station_id), new Date(p.next_check_at).getTime()]));
  // When each route's newest bus left (fillUnseen), from a look minutes ago: after a longer break the same bus may be on another trip.
  const goneOf = new Map(polls.filter(p => new Date(p.next_check_at).getTime() > runStart - 180_000).map(p => [keyOf(p.region, p.station_id), p.gone as Record<string, Arrival['left']> | null]));
  let ready = [...byStation.keys()]
    .filter(k => (nextAt.get(k) ?? 0) <= runStart)
    .sort((a, b) => (nextAt.get(a) ?? 0) - (nextAt.get(b) ?? 0))
    .slice(0, MAX_STATIONS);

  // Seoul stops, each on its own API (spec 2026-11-24-seoul-bus-api-split, 2026-11-25-seoul-bus-50k): a route watched at 2+ due stops → its shared
  // 20 s route-wide copy; one route with a stop order → getArrInfoByRoute; the rest, and whatever those miss → getStationByUid.
  const seoulKeys = ready.filter(k => byStation.get(k)![0].region === 'seoul');
  const watchOf = (k: string) => watchedAt(byStation.get(k)!);
  const { pick, busy } = planSeoulStops(new Map(seoulKeys.map(k => [k, watchOf(k)])));
  used += busy.length;
  const routeData = new Map(await Promise.all(busy.map(async id => [id, await fetchRouteArrivals(env.APP_URL, id)] as const)));
  const seoulGot = new Map<string, { src: string; arr: Arrival[] }>();
  for (const k of seoulKeys) {
    if (pick.get(k) !== 'route') continue;
    const got = stationFromRoutes(byStation.get(k)!, byStation.get(k)![0].stationId, routeData);
    if (got) seoulGot.set(k, { src: 'route', arr: got });
  }
  const pairs = seoulKeys.filter(k => pick.get(k) === 'pair');
  if (pairs.length) {
    used++;
    const over = Math.max(0, (await countCall(sql, 'seoul_route_stop', pairs.length)) - LIMITS.seoul_route_stop.worker!);
    const asked = pairs.slice(0, pairs.length - over);
    used += asked.length;
    await Promise.all(asked.map(async k => {
      const [w] = watchOf(k);
      const got = await fetchSeoulRouteStopArrivals(byStation.get(k)![0].stationId, w.routeId, w.ord, env.DATA_GO_KR_SERVICE_KEY);
      if (got?.length) seoulGot.set(k, { src: 'pair', arr: got }); // empty may be a stale stop order: the stop's own call decides
    }));
  }

  // Gyeonggi stops watch TAGO (one call per TAGO city of the alerts' routes, ~500,000/day). GBIS (10,000/day) only confirms
  // an alert TAGO says is close to going off (needsConfirm), or stands in when TAGO can't answer.
  const rowsOf = (k: string) => byStation.get(k)!.map(i => i.row);
  const ggKeys = ready.filter(k => byStation.get(k)![0].region === 'gg');
  const idsOf = (k: string) => rowsOf(k).flatMap(r => routesOf(r).map(x => x.routeId));
  const ggRoutes = [...new Set(ggKeys.flatMap(idsOf))];
  const cityOf = new Map<number, number>();
  if (ggRoutes.length) {
    used++;
    const rows = await sql`select route_id, city_code from bus_routes where route_id = any(${ggRoutes}::bigint[]) and city_code is not null`;
    for (const r of rows) cityOf.set(Number(r.route_id), r.city_code);
  }
  const citiesOf = new Map(ggKeys.flatMap(k => {
    const ids = idsOf(k);
    return ids.every(id => cityOf.has(id)) ? [[k, [...new Set(ids.map(id => cityOf.get(id)!))]] as const] : []; // a route the import missed: GBIS
  }));
  const tagoCalls = [...citiesOf.values()].reduce((n, c) => n + c.length, 0);
  const tagoOf = new Map<string, Arrival[]>();
  if (tagoCalls) {
    used += 1 + tagoCalls;
    if (await countCall(sql, 'tago_arrival', tagoCalls) <= LIMITS.tago_arrival.worker!) {
      await Promise.all([...citiesOf].map(async ([k, cities]) => {
        const f = byStation.get(k)![0];
        const jsons = await Promise.all(cities.map(c => fetchTagoArrivals(c, Number(f.stationId), env.DATA_GO_KR_SERVICE_KEY)));
        if (jsons.every(j => j)) tagoOf.set(k, jsons.flatMap(j => parseTagoArrivals(j, () => f.staOrder)));
      }));
    }
  }

  // Daejeon stops: the city's own arrivals (plates, seconds), spaced; one it refuses or fails is judged on TAGO a stop early.
  const djKeys = ready.filter(k => byStation.get(k)![0].region === 'dj');
  const djGot = new Map<string, { src: string; arr: Arrival[] }>();
  if (djKeys.length) {
    used += 1 + 2 * djKeys.length;
    const over = Math.max(0, (await countCall(sql, 'dj_arrival', djKeys.length)) - LIMITS.dj_arrival.worker!);
    await Promise.all(djKeys.slice(0, djKeys.length - over).map(async (k, i) => {
      const id = byStation.get(k)![0].stationId;
      const here = routesAt(sql, Number(id)).catch(e => { console.error('stop routes failed', id, (e as Error).message); return []; }); // without them a route that passes twice is one row
      await new Promise(r => setTimeout(r, i * DJ_GAP_MS));
      const arr = await fetchDjArrivals(id, env.DATA_GO_KR_SERVICE_KEY, here);
      if (arr) djGot.set(k, { src: 'city', arr });
    }));
    const rest = djKeys.filter(k => !djGot.has(k));
    if (rest.length) {
      used += 1 + rest.length;
      if (await countCall(sql, 'tago_arrival', rest.length) <= LIMITS.tago_arrival.worker!) await Promise.all(rest.map(async k => {
        const f = byStation.get(k)![0], json = await fetchTagoArrivals(DJ_CITY, Number(f.stationId), env.DATA_GO_KR_SERVICE_KEY);
        if (json) djGot.set(k, { src: 'tago-fallback', arr: parseTagoArrivals(json, () => f.staOrder) });
      }));
    }
    await markDjLast(env, sql, djKeys.flatMap(k => (djGot.get(k)?.src === 'city'
      ? byStation.get(k)!.filter(i => i.row.kind === 'last').map(i => ({ row: i.row, staOrder: i.staOrder, arr: djGot.get(k)!.arr })) : [])), now.time, n => { used += n; });
  }

  // GBIS route by route (its own 10,000/day): a stop watching one route asks here first, which leaves the stop's own call to the screens
  // (user, 2026-12-26); one watching several costs a call each, so only when that call is refused.
  const ggGot = new Map<string, Arrival[]>();
  const askRoutes = async (keys: string[]) => {
    if (!keys.length) return;
    const costs = keys.map(k => watchOf(k).length), n = costs.reduce((a, b) => a + b, 0);
    const over = Math.max(0, (await countCall(sql, 'gbis_route_stop', n)) - LIMITS.gbis_route_stop.worker!), fits = fitSends(costs, n - over);
    used += 1 + costs.reduce((a, c, i) => a + (fits[i] ? c : 0), 0);
    await Promise.all(keys.filter((_, i) => fits[i]).map(async k => {
      const got = await Promise.all(watchOf(k).map(w => fetchRouteStopArrivals(Number(byStation.get(k)![0].stationId), w.routeId, w.ord, env.DATA_GO_KR_SERVICE_KEY)));
      if (got.every(g => g?.length)) ggGot.set(k, got.flatMap(g => g!));
    }));
  };
  const ggAsk = ggKeys.filter(k => !tagoOf.has(k) || needsConfirm(rowsOf(k), tagoOf.get(k)!));
  await askRoutes(ggAsk.filter(k => watchOf(k).length === 1));

  // The stop's own call (GBIS 10,000/day / getStationByUid 50,000/day): reserve each region's quota in one query. Over the limit, a
  // Gyeonggi stop with TAGO judges on TAGO one stop early (planTagoFallback); any other stop is skipped this round.
  const direct = {
    gg: ggAsk.filter(k => !ggGot.has(k)),
    seoul: seoulKeys.filter(k => !seoulGot.has(k)),
  };
  const refused = new Set<string>();
  for (const region of ['gg', 'seoul'] as const) {
    const mine = direct[region];
    if (!mine.length) continue;
    used++;
    const total = await countCall(sql, ARRIVAL_API[region], mine.length);
    const over = Math.max(0, total - LIMITS[ARRIVAL_API[region]].worker!);
    for (const k of mine.slice(mine.length - over)) refused.add(k);
  }
  await askRoutes(direct.gg.filter(k => refused.has(k) && watchOf(k).length > 1));
  // A Seoul stop refused its own call: its routes' copies (the ones not fetched above) before skipping the round.
  const refusedSeoul = direct.seoul.filter(k => refused.has(k));
  const moreRoutes = [...new Set(refusedSeoul.flatMap(k => watchOf(k).map(w => w.routeId)))].filter(id => !routeData.has(id));
  used += moreRoutes.length;
  for (const [id, data] of await Promise.all(moreRoutes.map(async id => [id, await fetchRouteArrivals(env.APP_URL, id)] as const))) routeData.set(id, data);
  for (const k of refusedSeoul) {
    const got = stationFromRoutes(byStation.get(k)!, byStation.get(k)![0].stationId, routeData);
    if (got) seoulGot.set(k, { src: 'route', arr: got });
  }
  ready = ready.filter(k => !refused.has(k) || tagoOf.has(k) || seoulGot.has(k) || ggGot.has(k));
  if (!ready.length) return liveOnly();
  const calls = new Set([...direct.gg, ...direct.seoul].filter(k => !refused.has(k)));

  const lastDep = await ggLastDepartures(env, sql, ready.flatMap(k => byStation.get(k)!).filter(i => i.region === 'gg' && i.row.kind === 'last'),
    now.date, n => { used += n; });

  const read = async (k: string): Promise<{ src: string; arr: Arrival[] | null }> => {
    const f = byStation.get(k)![0], tago = tagoOf.get(k);
    if (f.region === 'dj') return djGot.get(k) ?? { src: 'fail', arr: null };
    const own = ggGot.get(k) ?? (calls.has(k) ? await fetchStationArrivals(f.region, f.stationId, f.mobileNo, env.DATA_GO_KR_SERVICE_KEY) : null);
    if (f.region === 'seoul') {
      const g = seoulGot.get(k);
      if (g || own) return g ?? { src: 'stop', arr: own };
      // The stop's own call failed: its routes' copies, this round.
      const ids = [...new Set(watchOf(k).map(w => w.routeId))].filter(id => !routeData.has(id));
      used += ids.length;
      for (const [id, data] of await Promise.all(ids.map(async id => [id, await fetchRouteArrivals(env.APP_URL, id)] as const))) routeData.set(id, data);
      return { src: 'route', arr: stationFromRoutes(byStation.get(k)!, f.stationId, routeData) };
    }
    if (own) return { src: 'gbis', arr: markGgLast(own, lastDep, now.time) };
    if (!tago) return { src: 'fail', arr: null };
    // GBIS wanted but refused or failed: TAGO one stop early. Otherwise TAGO only sets when to look again.
    // shortcut: TAGO doesn't say which way a bus goes at a stop its route passes twice, so this may ring for the other way; it matters only while GBIS can't answer.
    return { src: needsConfirm(rowsOf(k), tago) ? 'tago-fallback' : 'tago', arr: tago };
  };
  // Buses the rows leave out near a route's first stop and turnaround: where that route's buses are, once a round, and the timetables in one query.
  const busesOf = new Map<number, Promise<BusPos[] | null>>();
  let days: Promise<Map<string, Service> | null> | undefined;
  const ask = async (id: number, ord: number, buses: boolean) => {
    if (buses && !busesOf.has(id)) {
      if (busesOf.size >= MAX_POSITIONS) return null;
      used++;
      busesOf.set(id, positions(env.APP_URL, String(id)));
    }
    if (!days) { used++; days = timetables(sql, ready.flatMap(watchOf)); }
    const [on, day] = await Promise.all([buses ? busesOf.get(id)! : [], days]);
    return on && day && { buses: on, day: day.get(`${id}:${ord}`) ?? { term: null, first: null, last: null, hop: hopSec(null, ord) } };
  };

  const userIds = [...new Set(ready.flatMap(k => byStation.get(k)!.map(i => i.userId)))];
  used += calls.size + 1;
  const [results, subRows] = await Promise.all([
    Promise.all(ready.map(async k => {
      const { src, arr: got } = await read(k), rows = rowsOf(k);
      const arr = got && await fillUnseen(byStation.get(k)!, got, now.time, ask, goneOf.get(k) ?? {});
      return { k, src, arr, plan: arr && src === 'tago-fallback' ? planTagoFallback(rows, arr) : planStation(rows, arr) };
    })),
    sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${userIds}::bigint[])`,
  ]);
  const subsOf = new Map<number, PushSub[]>();
  for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);

  // Lines from the arrivals read this round (where each bus is comes with them: GBIS/Seoul stationNm, no stop-list call).
  for (const { k, arr } of results) {
    if (!arr) continue;
    for (const i of byStation.get(k)!) {
      waits.read.add(i.row.id);
      const x = busWait(i.row, i.setNo, arr, runStart);
      // its page: the alert push's for that bus, origin dropped (the app opens same-site paths)
      if (x) waits.fresh.set(i.userId, [...(waits.fresh.get(i.userId) ?? []),
        { ...x, url: busUrl('', i, x.ref.plate ?? null, { routeId: x.ref.routeId!, routeName: x.label, staOrder: x.ref.staOrder ?? null }) }]);
    }
  }
  used++;
  const live = await loadLive(sql, userIds, 'bus');

  const pollRegions: string[] = [], pollIds: string[] = [], pollAts: string[] = [], pollGone: (string | null)[] = [];
  const doneRegions: string[] = [], doneIds: string[] = [];

  const stations = results.map(({ k, src, arr, plan }) => {
    const items = byStation.get(k)!;
    console.log(k, `src=${src}`, `sends=${plan.sends.length}`, `next=${plan.nextMin}`);
    return { items, plan, left: (arr ?? []).filter(a => a.left).map(a => [a.routeId, a.left]), sends: plan.sends.map(s => {
      const item = items.find(i => i.row.id === s.alertId)!;
      const subs = subsOf.get(item.userId) ?? [];
      const paid = limitPlan(item.paid ? 'paid' : 'free', env.PLANS_ON === '1') === 'paid';
      const again = paid && item.row.kind !== 'last' ? { id: s.alertId, plate: s.veh ?? s.plate } : undefined; // 놓쳤어요 is paid only (everyone while plans are off)
      // App devices: the lock-screen notification rings instead of the alert push (no line to show → the alert push).
      const lines: LiveWait[] = live.has(item.userId) ? waitsOf(waits, item.userId, live.get(item.userId)!.prev, runStart) : [];
      return { s, item, subs, again, lines, cost: pushCost(subs, lines.length > 0) };
    }) };
  });
  // Reserve the budget for every send first, then send them all at once (one by one, a busy minute outlasts the run).
  const all = stations.flatMap(st => st.sends);
  used++; // claimAlerts
  const fits = fitSends(all.map(x => x.cost), SUBREQUESTS - used - FINAL_WRITES);
  all.forEach((x, i) => { if (fits[i]) used += x.cost; });
  const rings = all.map((x, i) => (x.lines.length ? waitLive(x.lines, ringAt(i), { message: x.s.message, ...(x.again && { again: x.again }) }) : undefined));
  const claimOf = (x: (typeof all)[number]): Claim => ({ id: x.s.alertId, day: dayOf(x.item.row.kind, now).date, prev: x.item.row.lastNotifiedOn });
  const claimed = await claimAlerts(sql, 'alerts', all.filter((_, i) => fits[i]).map(claimOf));
  const sent = await Promise.all(all.map((x, i) => {
    if (!claimed.has(x.s.alertId)) return false;
    return pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, x.subs, toPayload(x.s.message, busUrl(env.APP_URL, x.item, x.s.plate, x.s.route), `bus-${x.s.alertId}`, x.again),
      env.FCM_SERVICE_ACCOUNT, rings[i]);
  }));
  await releaseAlerts(sql, 'alerts', all.filter((x, i) => claimed.has(x.s.alertId) && !sent[i]).map(claimOf));
  const ok = new Map(all.map((x, i) => [x, sent[i]]));
  const rung: LiveNext[] = all.flatMap((x, i) => (sent[i] && rings[i] ? [{ userId: x.item.userId, p: rings[i]!, items: x.lines }] : []));

  for (const { items, plan, sends, left } of stations) {
    let nextMin = plan.nextMin;
    for (const x of sends) {
      console.log('send', x.s.alertId, ok.get(x) ? 'ok' : 'FAILED', x.s.message.split('\n')[0]);
      if (!ok.get(x)) nextMin = 1; // not sent (send failed or over this run's budget): try again next minute
    }
    const { region, stationId } = items[0];
    if (nextMin === null) { doneRegions.push(region); doneIds.push(stationId); }
    else { pollRegions.push(region); pollIds.push(stationId); pollAts.push(new Date(nextCheckAt(runStart, nextMin)).toISOString()); pollGone.push(left.length ? JSON.stringify(Object.fromEntries(left)) : null); }
  }

  // The other lock screens, then one live_state upsert with the rings (the budget the alerts left; rings were counted with them).
  const at = Date.now();
  await sendLive(sql, env.FCM_SERVICE_ACCOUNT, live, waitNexts(waits, live, new Set(rung.map(r => r.userId)), at), rung, at, SUBREQUESTS - used - FINAL_WRITES + 1);
  await logNotifications(sql, all.filter(x => ok.get(x)).map(x => logOf({ userId: x.item.userId, mode: 'bus', kind: busKind(x.item.row), routine: x.item.routine,
    label: `${x.s.route?.routeName ?? x.item.row.routeName}번`, message: x.s.message, url: busUrl(env.APP_URL, x.item, x.s.plate, x.s.route), place: x.item.row.stationName, lang: x.item.row.lang })));
  if (pollIds.length) await sql`
    insert into station_polls (region, station_id, next_check_at, gone)
    select r, s, n, g::jsonb from unnest(${pollRegions}::text[], ${pollIds}::bigint[], ${pollAts}::timestamptz[], ${pollGone}::text[]) t(r, s, n, g)
    on conflict (region, station_id) do update set next_check_at = excluded.next_check_at, gone = excluded.gone`;
  if (doneIds.length) await sql`
    delete from station_polls
    where (region, station_id) in (select * from unnest(${doneRegions}::text[], ${doneIds}::bigint[]))`;
}

/** Headway, first and last departure of each route watched, and how far its stop is from the first one (at least the 5th: the clock of the buses
 *  just gone), by "route:order". null = the query failed: the rows stay as the feeds have them. */
async function timetables(sql: ReturnType<typeof getSql>, watched: { routeId: number; ord: number }[]): Promise<Map<string, Service> | null> {
  try {
    const rows = await sql`
      select v.id::text as id, v.ord, greatest(v.ord, 5) as upto, b.term_min, b.first_tm, b.last_tm,
        (select st_length(st_makeline(s.geom::geometry order by r.seq)::geography)
         from bus_route_stops r join stations s on s.id = r.station_id where r.route_id = v.id and r.seq <= greatest(v.ord, 5)) as metres
      from (select distinct * from unnest(${watched.map(w => w.routeId)}::bigint[], ${watched.map(w => w.ord)}::int[]) u(id, ord)) v join bus_routes b on b.route_id = v.id`;
    return new Map(rows.map(r => [`${r.id}:${r.ord}`, { term: r.term_min, first: r.first_tm, last: r.last_tm, hop: hopSec(r.metres, r.upto) }]));
  } catch (e) {
    console.error('route timetables failed', (e as Error).message);
    return null;
  }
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

/** Tapping the alert opens where that bus is now (app/bus/page.tsx); with its plate, 탔어요 opens by itself once it's at my stop. */
export function busUrl(app: string, d: Due, plate: string | null, route?: Send['route']): string {
  const r = route ?? { routeId: d.row.routeId, routeName: d.row.routeName, staOrder: null }; // a routine's extra bus opens its own route
  const q = new URLSearchParams({ route: String(r.routeId), name: r.routeName, s: d.stationId, o: String(r.staOrder ?? d.staOrder), rg: d.region });
  if (plate) { q.set('p', plate); q.set('ride', '1'); }
  return `${app}/bus?${q}`;
}

/** Daejeon 막차 alerts with a bus near enough to ring: is it the last one (djIsLast)? One position call per route, only once its last departure has left. */
async function markDjLast(env: Env, sql: ReturnType<typeof getSql>, items: { row: AlertRow; staOrder: number; arr: Arrival[] }[], nowTime: string, spend: (n: number) => void) {
  const near = items.flatMap(i => {
    const a = rowAt(i.arr, i.row);
    return a?.predictTimeSec1 != null && a.predictTimeSec1 <= (LAST_MIN + 3) * 60 ? [{ ...i, a }] : [];
  });
  if (!near.length) return;
  spend(1);
  const past = (await sql`select route_id::text as id, last_tm from bus_routes where route_id = any(${[...new Set(near.map(n => n.row.routeId))]}::bigint[]) and last_tm is not null`)
    .filter(r => nightTime(`${r.last_tm.slice(0, 2)}:${r.last_tm.slice(2)}`) <= nightTime(nowTime));
  if (!past.length) return;
  spend(2 + past.length);
  const stops = await sql`select route_id::text as route, seq, station_id::text as id from bus_route_stops where route_id = any(${past.map(r => r.id)}::bigint[]) order by seq`;
  if (await countCall(sql, 'dj_location', past.length) > LIMITS.dj_location.worker!) return;
  await Promise.all(past.map(async (r, i) => {
    await new Promise(ok => setTimeout(ok, i * DJ_GAP_MS));
    const mine = stops.filter(s => s.route === r.id).map(s => ({ seq: Number(s.seq), id: String(s.id) }));
    const pos = await fetchDjPositions(r.id, mine, env.DATA_GO_KR_SERVICE_KEY);
    if (pos) for (const { row, staOrder, a } of near) if (String(row.routeId) === r.id) {
      a.last1 = djIsLast({ plate: a.plateNo1, seq: staOrder - a.locationNo1!, staOrder }, pos, { lastTm: r.last_tm, stops: mine.length }, nowTime);
    }
  }));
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
