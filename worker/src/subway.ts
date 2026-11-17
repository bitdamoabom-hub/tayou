// Second cron trigger: subway alerts — last train, and arrival alerts behind SUBWAY_ALERTS=1. Own run, own subrequest budget.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §5, §8.
import { kstNow, nextCheckAt, secondRoundDelay } from '../../lib/alert-logic.ts';
import { countCall, getSql, SUBWAY_TT_LIMIT, SUBWAY_WORKER_LIMIT } from '../../lib/db.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { decideSubwayArrival, decideSubwayLast, isSubwayDue, type SubwayAlertRow } from '../../lib/subway-alert-logic.ts';
import { getLastTrain, type LastTrain } from '../../lib/subway-last.ts';
import { API_NAME_SEP } from '../../lib/subway-stations.ts';
import { inoutOf, serviceDay, weekTag } from '../../lib/subway-tt.ts';
import { fetchSubwayArrivals, LINES, mergeLines } from '../../lib/subway.ts';
import { dropPassingExpress } from '../../lib/subway-express.ts';
import expressJson from '../../lib/subway-express.json';
import { noticeRound, type NoticeEnv } from './notice.ts';

export const SUBWAY_CRON = '*/1 * * * *';

export type SubwayEnv = NoticeEnv & {
  HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; APP_URL: string; VAPID_PRIVATE_KEY: string;
  SEOUL_SUBWAY_ARRIVAL_KEY?: string; SUBWAY_ALERTS?: string;
};

const SUBREQUESTS = 1000; // Workers Paid allows 10,000; see worker/src/index.ts
const FINAL_WRITES = 3; // last_notified_on + subway_polls upsert + delete
const MAX_TT_FETCHES = 4; // timetable refreshes per run (cached 7 days in subway_last)
const KEEP_DAYS = 7;

type Due = { row: SubwayAlertRow; userId: number };
type Send = { d: Due; message: string };
type Budget = { used: number };
const groupOf = (a: SubwayAlertRow) => `${a.name}|${a.lineId}|${a.updn}`;

export async function runSubway(env: SubwayEnv) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  try {
    const runStart = Date.now();
    const used = await subwayRound(env, sql, runStart);
    // After personal alerts, on the budget they left; a failure here must not look like a failed subway run.
    await noticeRound(env, sql, runStart, used).catch(e => console.error('notice round failed', (e as Error).message));
    // Second check half a minute later for trains within 3 stops of the alert point; notices stay once a minute.
    const wait = secondRoundDelay(runStart, Date.now());
    if (wait !== null) { await new Promise(r => setTimeout(r, wait)); await subwayRound(env, sql); }
  } finally { await sql.end(); }
}

/** Returns the subrequests spent, counting its final writes as spent. */
export async function subwayRound(env: SubwayEnv, sql: ReturnType<typeof getSql>, runStart = Date.now()): Promise<number> {
  const day = serviceDay(new Date(runStart)), nowTime = kstNow(new Date(runStart)).time;
  const b: Budget = { used: 1 };
  // Only users with a push subscription; 휴가 모드 silences all subway alerts (none are one-offs).
  const rows = await sql`
    select a.id, a.user_id, a.name, a.line_id, a.updn, a.heading, a.kind, a.threshold, a.lead_min, a.days,
           to_char(a.start_time, 'HH24:MI') as start_time, to_char(a.end_time, 'HH24:MI') as end_time,
           a.active, a.last_notified_on::text, a.skip_holidays, a.express_only
    from subway_alerts a join users u on u.id = a.user_id
    where a.active
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (u.paused_until is null or u.paused_until < ${day.date}::date)
      and (a.last_notified_on is null or a.last_notified_on < ${day.date}::date)`;
  const due: Due[] = rows.map(r => ({
    userId: Number(r.user_id),
    row: { id: Number(r.id), name: r.name, lineId: r.line_id, updn: r.updn, heading: r.heading, kind: r.kind, threshold: r.threshold,
      leadMin: r.lead_min, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active, lastNotifiedOn: r.last_notified_on,
      skipHolidays: r.skip_holidays, expressOnly: r.express_only },
  })).filter(d => isSubwayDue(d.row, day, nowTime));
  const lastDue = due.filter(d => d.row.kind === 'last'), arrDue = due.filter(d => d.row.kind === 'arrival');
  console.log(`subway kst=${day.date} ${nowTime} active=${rows.length} last=${lastDue.length} arrival=${arrDue.length}`);

  const sends: Send[] = lastDue.length ? await lastTrainSends(env, sql, lastDue, day.date, nowTime, b) : [];
  const polls = new Map<string, number | null>(); // station → minutes to the next realtime check (null = nothing left today)
  if (arrDue.length && env.SUBWAY_ALERTS !== '1') console.log('arrival skipped (flag off)');
  if (arrDue.length && env.SUBWAY_ALERTS === '1' && env.SEOUL_SUBWAY_ARRIVAL_KEY) {
    sends.push(...await arrivalSends(env.SEOUL_SUBWAY_ARRIVAL_KEY, sql, arrDue, runStart, b, polls));
  }

  const notified: number[] = [];
  if (sends.length) {
    const userIds = [...new Set(sends.map(s => s.d.userId))];
    b.used++;
    const subRows = await sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${userIds}::bigint[])`;
    const subsOf = new Map<number, PushSub[]>();
    for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);
    for (const { d, message } of sends) {
      const subs = subsOf.get(d.userId) ?? [];
      const cost = pushCost(subs);
      let ok = false;
      if (b.used + cost + FINAL_WRITES <= SUBREQUESTS) {
        b.used += cost;
        ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(message, subwayUrl(env.APP_URL, d.row.name)), env.FCM_SERVICE_ACCOUNT);
      }
      console.log('subway send', d.row.id, ok ? 'ok' : 'FAILED', message.split('\n')[0]);
      if (ok) notified.push(d.row.id);
      else if (d.row.kind === 'arrival') polls.set(d.row.name, 1); // not sent: try again next minute (a last alert is retried anyway)
    }
  }

  if (notified.length) await sql`update subway_alerts set last_notified_on = ${day.date}::date where id = any(${notified}::bigint[])`;
  const later = [...polls].filter(([, m]) => m !== null) as [string, number][];
  const done = [...polls].filter(([, m]) => m === null).map(([n]) => n);
  if (later.length) await sql`
    insert into subway_polls (name, next_check_at)
    select * from unnest(${later.map(([n]) => n)}::text[], ${later.map(([, m]) => new Date(nextCheckAt(runStart, m)).toISOString())}::timestamptz[])
    on conflict (name) do update set next_check_at = excluded.next_check_at`;
  if (done.length) await sql`delete from subway_polls where name = any(${done}::text[])`;
  return b.used + FINAL_WRITES;
}

/** Today's last trains for every due group in one query; only missing or stale ones go to the timetable API (≤ 4 per run). */
async function lastTrainSends(env: SubwayEnv, sql: ReturnType<typeof getSql>, lastDue: Due[], date: string, nowTime: string, b: Budget): Promise<Send[]> {
  const groups = [...new Map(lastDue.map(d => [groupOf(d.row), d.row])).values()];
  b.used++;
  const cached = await sql`
    select l.name, l.line, s.inout_tag, s.last_time, s.dest, to_char(s.fetched_on, 'YYYY-MM-DD') as fetched_on
    from subway_lines l left join subway_last s on s.station_cd = l.station_cd and s.week_tag = ${weekTag(date)}
    where (l.name, l.line) in (select * from unnest(${groups.map(g => g.name)}::text[], ${groups.map(g => LINES[g.lineId]?.tt ?? '')}::text[]))`;
  const lastOf = new Map<string, LastTrain | null>();
  let fetches = 0;
  for (const g of groups) {
    const rowsOf = cached.filter(c => c.name === g.name && c.line === LINES[g.lineId]?.tt);
    if (!rowsOf.length) { lastOf.set(groupOf(g), null); continue; } // no station code: no timetable
    const c = rowsOf.find(x => x.inout_tag === inoutOf(g.updn));
    const stale: LastTrain | null = c?.last_time ? { time: c.last_time, dest: c.dest } : null;
    if (c && (Date.parse(date) - Date.parse(c.fetched_on)) / 86_400_000 < KEEP_DAYS) { lastOf.set(groupOf(g), stale); continue; }
    if (!env.SEOUL_SUBWAY_ARRIVAL_KEY || fetches >= MAX_TT_FETCHES || b.used + 5 + FINAL_WRITES > SUBREQUESTS) { lastOf.set(groupOf(g), stale); continue; }
    fetches++;
    b.used += 5; // getLastTrain: 2 selects + quota + fetch + upsert
    lastOf.set(groupOf(g), await getLastTrain(sql, env.SEOUL_SUBWAY_ARRIVAL_KEY, g.name, g.lineId, g.updn, date,
      async () => (await countCall(sql, 'seoul_subway_tt')) <= SUBWAY_TT_LIMIT));
  }
  return lastDue.flatMap(d => {
    const dec = decideSubwayLast(d.row, lastOf.get(groupOf(d.row)) ?? null, nowTime);
    return dec.notify ? [{ d, message: dec.message }] : [];
  });
}

/** One realtime call per API name of each station whose next check is due; every alert there is judged from it. */
async function arrivalSends(key: string, sql: ReturnType<typeof getSql>, arrDue: Due[], runStart: number, b: Budget,
  polls: Map<string, number | null>): Promise<Send[]> {
  const names = [...new Set(arrDue.map(d => d.row.name))];
  b.used++;
  const st = await sql`
    select s.name, s.api_name, p.next_check_at from subway_stations s left join subway_polls p on p.name = s.name
    where s.name = any(${names}::text[]) and s.realtime`;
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
  const results = await Promise.all(ready.map(async r => {
    const merged = mergeLines(await Promise.all(r.apiNames.map(n => fetchSubwayArrivals(n, key))));
    return { r, lines: merged && dropPassingExpress(merged, r.name, expressJson) }; // a passing express never triggers an alert
  }));
  const sends: Send[] = [];
  for (const { r, lines } of results) {
    let next: number | null = null;
    for (const d of arrDue.filter(x => x.row.name === r.name)) {
      const dec = decideSubwayArrival(d.row, lines, runStart);
      if (dec.notify) sends.push({ d, message: dec.message });
      else next = next === null ? dec.nextMin : Math.min(next, dec.nextMin);
    }
    console.log('subway station', r.name, lines ? `lines=${lines.length}` : 'fail', `next=${next}`);
    polls.set(r.name, next);
  }
  return sends;
}

/** Tapping the alert opens that station's arrivals. */
export const subwayUrl = (app: string, name: string) => `${app}/subway?station=${encodeURIComponent(name)}`;
