// Second cron trigger: subway alerts — last train, and arrival alerts behind SUBWAY_ALERTS=1. Own run, own subrequest budget.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §5, §8.
import { kstNow, nextCheckAt, secondRoundDelay } from '../../lib/alert-logic.ts';
import { countCall, getSql, RIDE_POSITION_LIMIT, SUBWAY_TT_LIMIT, SUBWAY_WORKER_LIMIT, TAGO_SUBWAY_TT_LIMIT } from '../../lib/db.ts';
import { getTagoTt, liveUpdn, TT_LINES, ttDirections, ttLastTrain, ttStationId } from '../../lib/subway-tago.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { decideSubwayArrival, decideSubwayFirst, decideSubwayLast, isSubwayDue, type SubwayAlertRow } from '../../lib/subway-alert-logic.ts';
import { cachedTrain, getLastTrain, type LastTrain } from '../../lib/subway-last.ts';
import { API_NAME_SEP } from '../../lib/subway-stations.ts';
import { inoutOf, serviceDay, weekTag } from '../../lib/subway-tt.ts';
import { fetchSubwayArrivals, LINES, mergeLines, stationTitle } from '../../lib/subway.ts';
import { dropPassingExpress, withExpress } from '../../lib/subway-express.ts';
import expressJson from '../../lib/subway-express.json';
import expressServices from '../../lib/subway-express-services.json';
import graphJson from '../../lib/subway-graph.json';
import segmentsJson from '../../lib/subway-segments.json';
import type { Times } from '../../lib/subway-segments.ts';
import { withSchedule } from '../../lib/subway-eta.ts';
import type { Graph } from '../../lib/subway-graph.ts';
import { parsePositions, POSITION_LINES, positionUrl, trainId, type LiveTrain } from '../../lib/subway-live.ts';
import { keepAll, keepPos, rideDecision, rideMessage, type RideRow } from '../../lib/subway-ride.ts';
import { claimAlerts, releaseAlerts, restoreRide, type Claim } from './claim.ts';
import { noticeRound, type NoticeEnv } from './notice.ts';
import { lineName } from '../../lib/subway-alert-logic.ts';
import { logOf, type NotifLog } from '../../lib/notifications.ts';
import { isLang, type Lang } from '../../lib/i18n/index.ts';
import { logNotifications } from '../../lib/notifications-server.ts';
import type { Transfer } from '../../lib/routine-transfer.ts';
import { withTransfer } from './transfer.ts';
import { route, stationIds } from '../../lib/subway-graph.ts';
import { rideLive, subwayWait, waitLive, type LivePayload, type LiveRing, type LiveWait } from '../../lib/live.ts';
import { loadLive, ringAt, sendLive, waitNexts, waitsOf, type LiveNext, type Waits } from './live.ts';

export const SUBWAY_CRON = '*/1 * * * *';

export type SubwayEnv = NoticeEnv & {
  HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; APP_URL: string; VAPID_PRIVATE_KEY: string;
  SEOUL_SUBWAY_ARRIVAL_KEY?: string; SUBWAY_ALERTS?: string;
  DATA_GO_KR_SERVICE_KEY?: string; // TAGO timetables of the lines without real-time arrivals (인천1·2)
};

const SUBREQUESTS = 1000; // Workers Paid allows 10,000; see worker/src/index.ts
const FINAL_WRITES = 5; // releaseAlerts + subway_polls upsert + delete + 받은 알림 log + live_state upsert
const MAX_TT_FETCHES = 4; // timetable refreshes per run (cached 7 days in subway_last)
const KEEP_DAYS = 7;
const RIDE_EVERY_MS = 5_000; // 하차 알림 rings by the clock, so how often we look is how late it can be (the feed itself changes every 15 s)
const RIDE_FOR_MS = 58_000; // then the next cron minute takes over
const RIDE_SUBREQUESTS = 600; // per ride round: 12 of them and the alert rounds stay under Workers Paid's 10,000
const SEEN_EVERY_MS = 30_000;

type Due = { row: SubwayAlertRow; userId: number; routine?: boolean; setNo?: number | null };
type Send = { d: Due; message: string; train?: string | null };
type Budget = { used: number };
const groupOf = (a: SubwayAlertRow) => `${a.name}|${a.lineId}|${a.updn}`;
const rideGraph = withExpress(graphJson as unknown as Graph, expressJson);

export async function runSubway(env: SubwayEnv) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  const runStart = Date.now();
  const rides = rideRounds(env, sql, runStart); // beside the alert rounds: their calls and pushes must not hold 하차 알림 up
  try {
    const used = await subwayRound(env, sql, runStart);
    // After personal alerts, on the budget they left; a failure here must not look like a failed subway run.
    await noticeRound(env, sql, runStart, used).catch(e => console.error('notice round failed', (e as Error).message));
    // Second check half a minute later for trains within 3 stops of the alert point; notices stay once a minute.
    const wait = secondRoundDelay(runStart, Date.now());
    if (wait !== null) { await new Promise(r => setTimeout(r, wait)); await subwayRound(env, sql); }
  } finally { await rides; await sql.end(); }
}

/** 하차 알림 all through the cron minute. Never throws.
 *  shortcut: shares this run's 6 connections with the alert rounds, its own cron trigger when many stations are due in the same minute. */
async function rideRounds(env: SubwayEnv, sql: ReturnType<typeof getSql>, runStart: number) {
  if (!env.SEOUL_SUBWAY_ARRIVAL_KEY) return;
  for (let at = runStart; at < runStart + RIDE_FOR_MS; at = Math.max(at + RIDE_EVERY_MS, Date.now())) {
    await new Promise(r => setTimeout(r, at - Date.now()));
    await rideRound(env, env.SEOUL_SUBWAY_ARRIVAL_KEY, sql).catch(e => console.error('ride round failed', (e as Error).message));
  }
}

/** Returns the subrequests spent, counting its final writes as spent. */
export async function subwayRound(env: SubwayEnv, sql: ReturnType<typeof getSql>, runStart = Date.now()): Promise<number> {
  const day = serviceDay(new Date(runStart)), nowTime = kstNow(new Date(runStart)).time;
  const b: Budget = { used: 1 };
  // Only users with a push subscription; 휴가 모드 silences all but one-off alerts.
  // Day and arrival windows are filtered here (isSubwayDue repeats them, plus holidays) so only alerts watching now leave the DB.
  const rows = await sql`
    select a.id, a.user_id, a.name, a.line_id, a.updn, a.heading, a.kind, a.threshold, a.lead_min, a.days,
           to_char(a.start_time, 'HH24:MI') as start_time, to_char(a.end_time, 'HH24:MI') as end_time,
           a.active, a.last_notified_on::text, a.skip_holidays, a.express_only, a.once_on::text, a.routine, u.lang,
           (select r.set_no from routines r where r.subway_alert_id = a.id limit 1) as set_no
    from subway_alerts a join users u on u.id = a.user_id
    where a.active
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (u.paused_until is null or u.paused_until < ${day.date}::date or a.once_on is not null)
      and (a.once_on is null or a.once_on = ${day.date}::date)
      and (a.last_notified_on is null or a.last_notified_on < ${day.date}::date)
      and (a.days & ${day.dayBit}::int) <> 0
      and (a.kind <> 'arrival' or (a.start_time <= ${nowTime}::time and ${nowTime}::time < a.end_time))`;
  const due: Due[] = rows.map(r => ({
    userId: Number(r.user_id), routine: r.routine === true, setNo: r.set_no == null ? null : Number(r.set_no),
    row: { id: Number(r.id), name: r.name, lineId: r.line_id, updn: r.updn, heading: r.heading, kind: r.kind, threshold: r.threshold,
      leadMin: r.lead_min, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active, lastNotifiedOn: r.last_notified_on,
      skipHolidays: r.skip_holidays, expressOnly: r.express_only, onceOn: r.once_on, lang: isLang(r.lang) ? r.lang : 'ko' },
  })).filter(d => isSubwayDue(d.row, day, nowTime));
  const lastDue = due.filter(d => d.row.kind === 'last' || d.row.kind === 'first');
  const arrDue = due.filter(d => d.row.kind === 'arrival' && !TT_LINES[d.row.lineId]);
  const ttArrDue = due.filter(d => d.row.kind === 'arrival' && TT_LINES[d.row.lineId]);
  console.log(`subway kst=${day.date} ${nowTime} window=${rows.length} last=${lastDue.length} arrival=${arrDue.length}`);

  const sends: Send[] = lastDue.length ? await lastTrainSends(env, sql, lastDue, day.date, nowTime, b) : [];
  const polls = new Map<string, number | null>(); // station → minutes to the next realtime check (null = nothing left today)
  const kept = new Map<string, LiveTrain[]>(); // station → its trains' first stamps (keepAll), for the next round
  // 잠금화면 대기 줄 from the arrival boards read this round (worker/src/live.ts); 막차·첫차 alerts have none.
  const waits: Waits = { mode: 'subway', due: new Set(due.map(d => d.row.id)), read: new Set(), fresh: new Map() };
  if (arrDue.length && env.SUBWAY_ALERTS !== '1') console.log('arrival skipped (flag off)');
  if (arrDue.length && env.SUBWAY_ALERTS === '1' && env.SEOUL_SUBWAY_ARRIVAL_KEY) {
    sends.push(...await arrivalSends(env.SEOUL_SUBWAY_ARRIVAL_KEY, sql, arrDue, runStart, b, polls, kept, waits, ttArrDue));
  }
  if (ttArrDue.length && env.SUBWAY_ALERTS === '1' && env.DATA_GO_KR_SERVICE_KEY) {
    sends.push(...await ttArrivalSends(env.DATA_GO_KR_SERVICE_KEY, sql, ttArrDue, runStart, b, waits));
  }
  b.used++;
  const live = await loadLive(sql, [...new Set([...sends.map(s => s.d.userId), ...waits.fresh.keys()])], 'subway');

  const failed: Claim[] = [];
  const logs: NotifLog[] = [];
  const rung: LiveNext[] = [];
  if (sends.length) {
    const userIds = [...new Set(sends.map(s => s.d.userId))];
    b.used += 2;
    const subRows = await sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${userIds}::bigint[])`;
    const subsOf = new Map<number, PushSub[]>();
    for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);
    const claimOf = (d: Due): Claim => ({ id: d.row.id, day: day.date, prev: d.row.lastNotifiedOn });
    const claimed = await claimAlerts(sql, 'subway_alerts', sends.map(s => claimOf(s.d)));
    await Promise.all(sends.map(async ({ d, message, train }, i) => { // together: one slow push must not make the others late
      if (!claimed.has(d.row.id)) return; // another run rang it, or it was just turned off
      const subs = subsOf.get(d.userId) ?? [];
      // App devices: the lock-screen notification rings instead of the alert push (no line to show → the alert push).
      const lines: LiveWait[] = live.has(d.userId) ? waitsOf(waits, d.userId, live.get(d.userId)!.prev, runStart) : [];
      const ring = lines.length ? waitLive(lines, ringAt(i), { message }) : undefined;
      const cost = pushCost(subs, !!ring);
      let ok = false;
      const url = arrivalUrl(env.APP_URL, d.row, train);
      if (b.used + cost + FINAL_WRITES <= SUBREQUESTS) {
        b.used += cost;
        ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs,
          { ...toPayload(message, url, `subway-${d.row.id}`), ...(d.row.kind === 'arrival' && !d.routine && !d.row.onceOn && { shift: d.row.id }) }, env.FCM_SERVICE_ACCOUNT, ring);
      }
      if (ok && ring) rung.push({ userId: d.userId, p: ring, items: lines });
      if (ok) logs.push(logOf({ userId: d.userId, mode: 'subway', kind: d.row.onceOn ? 'once' : d.row.kind, routine: d.routine, label: lineName(d.row.lineId), lang: d.row.lang,
        message, url, place: stationTitle(d.row.name) }));
      console.log('subway send', d.row.id, ok ? 'ok' : 'FAILED', message.split('\n')[0]);
      if (ok) return;
      failed.push(claimOf(d));
      if (d.row.kind === 'arrival') polls.set(d.row.name, 1); // not sent: try again next minute (a last alert is retried anyway)
    }));
    await releaseAlerts(sql, 'subway_alerts', failed);
  }

  // The other lock screens, then one live_state upsert with the rings (counted in FINAL_WRITES).
  const at = Date.now();
  b.used += await sendLive(sql, env.FCM_SERVICE_ACCOUNT, live, waitNexts(waits, live, new Set(rung.map(r => r.userId)), at), rung, at, SUBREQUESTS - b.used - FINAL_WRITES + 1);
  const later = [...polls].filter(([, m]) => m !== null) as [string, number][];
  const done = [...polls].filter(([, m]) => m === null).map(([n]) => n);
  if (later.length) await sql`
    insert into subway_polls (name, next_check_at, pos)
    select n, at, p::jsonb from unnest(${later.map(([n]) => n)}::text[], ${later.map(([, m]) => new Date(nextCheckAt(runStart, m)).toISOString())}::timestamptz[],
      ${later.map(([n]) => JSON.stringify(kept.get(n) ?? []))}::text[]) v(n, at, p)
    on conflict (name) do update set next_check_at = excluded.next_check_at, pos = excluded.pos`;
  if (done.length) await sql`delete from subway_polls where name = any(${done}::text[])`;
  await logNotifications(sql, logs);
  b.used += FINAL_WRITES;
  return b.used;
}

/** 하차 알림: one position-feed call per line someone is riding, shared by all riders on it; fire, lose or expire each ride. */
async function rideRound(env: SubwayEnv, key: string, sql: ReturnType<typeof getSql>) {
  const b: Budget = { used: 1 };
  const rides = await sql`select user_id, line_id, updn, train_no, board, trigger, dest, dest_name, before, created_at::text as created_at, seen_at, expires_at, transfer, pos,
    (select u.lang from users u where u.id = subway_rides.user_id) as lang from subway_rides`;
  if (!rides.length) return;
  const lines = [...new Set(rides.map(r => r.line_id as string))].filter(l => POSITION_LINES[l]);
  b.used += 1 + lines.length;
  if (lines.length && (await countCall(sql, 'seoul_subway_position_alert', lines.length)) > RIDE_POSITION_LIMIT) { console.log('ride position quota spent'); return; }
  const feeds = new Map<string, LiveTrain[] | null>(await Promise.all(lines.map(async l => [l, parsePositions(
    await fetch(positionUrl(key, POSITION_LINES[l]), { signal: AbortSignal.timeout(5000) }).then(r => r.json()).catch(() => null), rideGraph)] as const)));
  const now = Date.now(); // 당역 counts seconds: the fetch took some

  const sends: { userId: number; createdAt: string; message: string; label: string; place: string; transfer: Transfer | null; before: number; lang: Lang; payload: (at: number, ring?: LiveRing) => LivePayload }[] = [],
    expired: { userId: number; createdAt: string }[] = [], seen: { userId: number; pos: string }[] = [], next: LiveNext[] = [];
  for (const r of rides) {
    const feed = feeds.get(r.line_id), id = trainId({ line: r.line_id, no: r.train_no, updn: r.updn });
    const tr = feed?.find(t => trainId(t) === id);
    const old: LiveTrain | null = r.pos && trainId(r.pos) === id ? r.pos : null; // a replaced ride's row keeps the earlier train's until ours is seen
    const row: RideRow = { trainNo: r.train_no, updn: r.updn, trigger: r.trigger, dest: r.dest, destName: r.dest_name,
      seenAt: new Date(r.seen_at).getTime(), expiresAt: new Date(r.expires_at).getTime(), pos: keepPos(old, tr, segmentsJson as Times) };
    const dec = rideDecision(row, tr, rideGraph, now, segmentsJson as Times, expressServices);
    if (feed === null && dec !== 'notify') continue; // the feed failed this round: neither found nor lost
    const last = dec === 'lost' ? undefined : tr ?? row.pos ?? undefined; // rung by the clock: where it was last seen
    const uid = Number(r.user_id), createdAt = String(r.created_at), lang: Lang = isLang(r.lang) ? r.lang : 'ko';
    if (dec === 'notify' || dec === 'lost') sends.push({ userId: uid, createdAt, message: rideMessage(row, last, rideGraph, expressServices, lang), label: lineName(r.line_id), place: r.dest_name,
      transfer: dec === 'notify' ? r.transfer : null, before: r.before, lang, payload: (at, ring) => rideLiveOf(r, last, at, ring) }); // lost: no use telling what to catch
    if (dec === 'wait') {
      next.push({ userId: uid, p: rideLiveOf(r, tr, Date.now()), items: null });
      if (tr && (row.pos !== old || now - row.seenAt > SEEN_EVERY_MS)) seen.push({ userId: uid, pos: JSON.stringify(row.pos) });
    } else if (dec === 'expire') expired.push({ userId: uid, createdAt });
  }
  const logs: NotifLog[] = [];
  const rung: LiveNext[] = [];
  const subsOf = new Map<number, PushSub[]>();
  const sendable: typeof sends = [];
  if (sends.length) {
    b.used++;
    const subRows = await sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${sends.map(x => x.userId)}::bigint[])`;
    let reserve = b.used + 1; // +1 for the atomic claim DELETE below
    for (const x of sends) {
      const subs = subRows.filter(r => Number(r.user_id) === x.userId) as unknown as PushSub[];
      const cost = pushCost(subs, true) + 1; // + restoreRide
      if (reserve + cost + 3 > RIDE_SUBREQUESTS) continue; // no budget: keep the ride for the next round
      reserve += cost;
      subsOf.set(x.userId, subs);
      sendable.push(x);
    }
  }
  // Claim (delete) expired and sendable rides *before* pushing so a post-push DB failure or overlapping run can never send twice.
  const toClaim = [...expired, ...sendable.map(x => ({ userId: x.userId, createdAt: x.createdAt }))];
  const claimed = new Map<number, unknown>(); // the deleted rows, to put back if the push fails
  if (toClaim.length) {
    b.used++;
    const claimedRows = await sql`
      delete from subway_rides s
      using unnest(${toClaim.map(x => x.userId)}::bigint[], ${toClaim.map(x => x.createdAt)}::timestamptz[]) v(uid, cat)
      where s.user_id = v.uid and s.created_at = v.cat
      returning s.user_id, to_jsonb(s) as ride`;
    for (const r of claimedRows) claimed.set(Number(r.user_id), r.ride);
  }
  await Promise.all(sendable.filter(x => claimed.has(x.userId)).map(async (x, i) => { // together: one slow push must not make the others late
    const subs = subsOf.get(x.userId) ?? [];
    b.used += pushCost(subs, true);
    if (x.transfer && b.used + 4 <= RIDE_SUBREQUESTS) { b.used++; x.message = await withTransfer(env.APP_URL, x.message, x.transfer, 'subway', x.before, now, x.lang); }
    const ring = x.payload(ringAt(i), { message: x.message }); // app devices: the ride notification rings instead of the 하차 push
    const ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(x.message, `${env.APP_URL}/subway`, 'ride'), env.FCM_SERVICE_ACCOUNT, ring);
    console.log('ride send', x.userId, ok ? 'ok' : 'FAILED', x.message);
    if (!ok && subs.length) { b.used++; await restoreRide(sql, 'subway_rides', claimed.get(x.userId)); }
    if (ok) logs.push(logOf({ userId: x.userId, mode: 'subway', kind: 'ride', label: x.label, message: x.message, url: `${env.APP_URL}/subway`, place: x.place, lang: x.lang }));
    if (ok && subs.some(s => s.kind === 'fcm')) rung.push({ userId: x.userId, p: ring, items: null });
  }));
  // Riders' lock screens (one read, one upsert). Expired rides send nothing: the notification times out on the phone.
  if (next.length || rung.length) {
    const live = next.length ? (b.used++, await loadLive(sql, next.map(n => n.userId))) : new Map();
    b.used += await sendLive(sql, env.FCM_SERVICE_ACCOUNT, live, next, rung, Date.now(), RIDE_SUBREQUESTS - b.used - 3);
  }
  if (logs.length) { b.used++; await logNotifications(sql, logs); }
  if (seen.length) { b.used++; await sql`
    update subway_rides r set seen_at = now(), pos = v.pos::jsonb
    from unnest(${seen.map(x => x.userId)}::bigint[], ${seen.map(x => x.pos)}::text[]) v(uid, pos) where r.user_id = v.uid`; }
}

/** The ride notification: stations from where I got on to my stop, and how many are left from the train (null = not in the feed). */
function rideLiveOf(r: Record<string, any>, tr: LiveTrain | undefined, at: number, ring?: LiveRing): LivePayload {
  const path = route(rideGraph, r.board, r.dest, r.updn, tr?.term ?? r.dest), left = tr ? route(rideGraph, tr.st, r.dest, r.updn, tr.term) : null;
  const all = path ? path.length - 1 : null, toGo = left ? left.length - 1 : null;
  const destSeq = all ?? toGo;
  return rideLive({ mode: 'subway', label: lineName(r.line_id), dest: r.dest_name, boardSeq: all === null ? null : 0, destSeq,
    busSeq: toGo === null || destSeq === null ? null : destSeq - toGo }, at, ring);
}

/** Today's last trains for every due group in one query; only missing or stale ones go to the timetable API (≤ 4 per run). */
async function lastTrainSends(env: SubwayEnv, sql: ReturnType<typeof getSql>, lastDue: Due[], date: string, nowTime: string, b: Budget): Promise<Send[]> {
  const all = [...new Map(lastDue.map(d => [groupOf(d.row), d.row])).values()];
  const groups = all.filter(g => !TT_LINES[g.lineId]);
  const lastOf = new Map<string, LastTrain | null>();
  let fetches = 0;
  for (const g of all.filter(x => TT_LINES[x.lineId])) { // 인천1·2: TAGO timetable, ~5 subrequests at most
    if (!env.DATA_GO_KR_SERVICE_KEY || b.used + 5 + FINAL_WRITES > SUBREQUESTS) { lastOf.set(groupOf(g), null); continue; }
    b.used += 5;
    lastOf.set(groupOf(g), await ttLastTrain(sql, env.DATA_GO_KR_SERVICE_KEY, g.lineId, g.name, g.updn, date,
      async () => fetches++ < MAX_TT_FETCHES && (await countCall(sql, 'tago_subway_tt', 2)) <= TAGO_SUBWAY_TT_LIMIT));
  }
  b.used++;
  const cached = await sql`
    select l.name, l.line, s.inout_tag, s.last_time, s.dest, s.first_time, s.first_dest, to_char(s.fetched_on, 'YYYY-MM-DD') as fetched_on
    from subway_lines l left join subway_last s on s.station_cd = l.station_cd and s.week_tag = ${weekTag(date)}
    where (l.name, l.line) in (select * from unnest(${groups.map(g => g.name)}::text[], ${groups.map(g => LINES[g.lineId]?.tt ?? '')}::text[]))`;
  for (const g of groups) {
    const rowsOf = cached.filter(c => c.name === g.name && c.line === LINES[g.lineId]?.tt);
    if (!rowsOf.length) { lastOf.set(groupOf(g), null); continue; } // no station code: no timetable
    const c = rowsOf.find(x => x.inout_tag === inoutOf(g.updn));
    const stale: LastTrain | null = cachedTrain(c);
    if (c && (Date.parse(date) - Date.parse(c.fetched_on)) / 86_400_000 < KEEP_DAYS && !(c.last_time && !c.first_time)) { lastOf.set(groupOf(g), stale); continue; }
    if (!env.SEOUL_SUBWAY_ARRIVAL_KEY || fetches >= MAX_TT_FETCHES || b.used + 5 + FINAL_WRITES > SUBREQUESTS) { lastOf.set(groupOf(g), stale); continue; }
    fetches++;
    b.used += 5; // getLastTrain: 2 selects + quota + fetch + upsert
    lastOf.set(groupOf(g), await getLastTrain(sql, env.SEOUL_SUBWAY_ARRIVAL_KEY, g.name, g.lineId, g.updn, date,
      async () => (await countCall(sql, 'seoul_subway_tt')) <= SUBWAY_TT_LIMIT));
  }
  return lastDue.flatMap(d => {
    const t = lastOf.get(groupOf(d.row)) ?? null;
    const dec = d.row.kind === 'first' ? decideSubwayFirst(d.row, t?.first ?? null, nowTime) : decideSubwayLast(d.row, t, nowTime);
    return dec.notify ? [{ d, message: dec.message }] : [];
  });
}

/** One realtime call per API name of each station whose next check is due; every alert there is judged from it. */
async function arrivalSends(key: string, sql: ReturnType<typeof getSql>, arrDue: Due[], runStart: number, b: Budget,
  polls: Map<string, number | null>, kept: Map<string, LiveTrain[]>, waits: Waits, tt: Due[]): Promise<Send[]> {
  const names = [...new Set(arrDue.map(d => d.row.name))];
  b.used++;
  const st = await sql`
    select s.name, s.api_name, p.next_check_at, p.pos from subway_stations s left join subway_polls p on p.name = s.name
    where s.name = any(${names}::text[]) and s.realtime`;
  const steps = new Map(st.flatMap(r => (r.pos ?? []) as LiveTrain[]).map(t => [trainId(t), t]));
  const nextAt = (r: (typeof st)[number]) => (r.next_check_at ? new Date(r.next_check_at).getTime() : 0);
  let ready = st.filter(r => nextAt(r) <= runStart).sort((x, y) => nextAt(x) - nextAt(y))
    .map(r => ({ name: r.name as string, apiNames: (r.api_name as string).split(API_NAME_SEP) }));
  // Keep the subrequest budget (calls + quota + final writes + pushes) and the shared daily quota.
  while (ready.length && b.used + ready.reduce((n, r) => n + r.apiNames.length, 0) + 1 + FINAL_WRITES + 4 > SUBREQUESTS) ready = ready.slice(0, -1);
  if (!ready.length) return [];
  const calls = ready.reduce((n, r) => n + r.apiNames.length, 0);
  b.used++;
  const total = await countCall(sql, 'seoul_subway_arrival', calls);
  let over = Math.max(0, total - SUBWAY_WORKER_LIMIT);
  while (over > 0 && ready.length) { over -= ready[ready.length - 1].apiNames.length; ready = ready.slice(0, -1); }
  if (!ready.length) { console.log('subway arrival quota spent'); return []; }

  b.used += ready.reduce((n, r) => n + r.apiNames.length, 0);
  // Positions of these stations' lines make "약 N분" count from where the train really is. Optional: skipped when the subrequest
  // budget or the position quota (shared with 하차 alerts) can't take them; then it counts from the arrival feed's station.
  const posLines = [...new Set(ready.flatMap(r => stationIds(rideGraph, r.name).map(id => rideGraph.stations[id].line)))]
    .filter(l => POSITION_LINES[l]);
  let posP: Promise<LiveTrain[]> = Promise.resolve([]);
  if (posLines.length && b.used + 1 + posLines.length + FINAL_WRITES + 4 <= SUBREQUESTS) {
    b.used++;
    if ((await countCall(sql, 'seoul_subway_position_alert', posLines.length)) <= RIDE_POSITION_LIMIT) {
      b.used += posLines.length;
      posP = Promise.all(posLines.map(l => fetch(positionUrl(key, POSITION_LINES[l]), { signal: AbortSignal.timeout(5000) })
        .then(r => r.json()).then(j => parsePositions(j, rideGraph)).catch(() => null))).then(xs => keepAll(steps, xs.flatMap(x => x ?? []), segmentsJson as Times));
    }
  }
  const results = await Promise.all(ready.map(async r => {
    const merged = mergeLines(await Promise.all(r.apiNames.map(n => fetchSubwayArrivals(n, key))));
    const pos = await posP;
    return { r, lines: merged && withSchedule(dropPassingExpress(merged, r.name, expressJson, expressServices), r.name, rideGraph, segmentsJson as Times, expressJson,
      { svc: expressServices, pos, fill: Infinity }) }; // a passing express never triggers an alert
  }));
  const sends: Send[] = [];
  for (const { r, lines } of results) {
    let next: number | null = null;
    for (const d of arrDue.filter(x => x.row.name === r.name)) {
      if (lines) addWait(waits, d, subwayWait(d.row, d.setNo ?? null, lines, runStart));
      const dec = decideSubwayArrival(d.row, lines, runStart);
      if (dec.notify) sends.push({ d, message: dec.message, train: dec.plate });
      else {
        next = next === null ? dec.nextMin : Math.min(next, dec.nextMin);
        if (d.row.leadMin && dec.diff === null) tt.push(d); // none far enough away (12% of stations are under 10 min from the line's first one): by the timetable
      }
    }
    console.log('subway station', r.name, lines ? `lines=${lines.length}` : 'fail', `next=${next}`);
    polls.set(r.name, next);
    kept.set(r.name, (lines ?? []).flatMap(l => l.directions.flatMap(x => x.trains.flatMap(t => steps.get(trainId({ line: l.id, no: t.no, updn: x.updn })) ?? []))));
  }
  return sends;
}

/** Arrival alerts on timetable lines (인천1·2), and live ones with no train to catch yet: the stored timetable (refreshed weekly, ≤ MAX_TT_FETCHES per run) read as an arrival
 *  board, then the same decision as real-time lines, said as 시간표 기준. No subway_polls: a DB read per station is cheap. */
async function ttArrivalSends(key: string, sql: ReturnType<typeof getSql>, ttDue: Due[], runStart: number, b: Budget, waits: Waits): Promise<Send[]> {
  const { date } = serviceDay(new Date(runStart)), nowTime = kstNow(new Date(runStart)).time;
  const sends: Send[] = [];
  let fetches = 0;
  for (const [k, ds] of Map.groupBy(ttDue, d => `${d.row.lineId}|${d.row.name}`)) {
    const [lineId, name] = k.split('|'), st = ttStationId(lineId, name);
    if (!st) continue;
    if (b.used + 5 + FINAL_WRITES + 4 > SUBREQUESTS) break;
    b.used += 5;
    const rows = await getTagoTt(sql, key, st, date, async () => fetches++ < MAX_TT_FETCHES && (await countCall(sql, 'tago_subway_tt', 2)) <= TAGO_SUBWAY_TT_LIMIT);
    if (!rows) { console.log('subway tt none', k); continue; }
    const line = { id: lineId, name: LINES[lineId].name, color: LINES[lineId].color, timetable: true, directions: ttDirections(lineId, st, rows, nowTime, runStart, Infinity, TT_LINES[lineId] ? undefined : liveUpdn(rideGraph, lineId, name)) };
    for (const d of ds) {
      addWait(waits, d, subwayWait(d.row, d.setNo ?? null, [line], runStart));
      const dec = decideSubwayArrival(d.row, [line], runStart);
      if (dec.notify) sends.push({ d, message: dec.message, train: null });
    }
  }
  return sends;
}

/** An alert whose board was read this round, and its line (null = no train to show). */
function addWait(w: Waits, d: Due, x: LiveWait | null) {
  w.read.add(d.row.id);
  if (x) w.fresh.set(d.userId, [...(w.fresh.get(d.userId) ?? []), { ...x, url: arrivalUrl('', d.row, x.ref.plate) }]); // the push's page, origin dropped
}

/** Tapping the alert opens that station's arrivals. */
export const subwayUrl = (app: string, name: string) => `${app}/subway?station=${encodeURIComponent(name)}`;
/** An alert's page: with the train number, the 하차 picker for that train. */
const arrivalUrl = (app: string, row: SubwayAlertRow, train: string | null | undefined) =>
  subwayUrl(app, row.name) + (train ? `&ride=${encodeURIComponent(train)}&line=${row.lineId}&updn=${encodeURIComponent(row.updn)}` : '');
