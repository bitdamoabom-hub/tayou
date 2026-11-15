// Second cron trigger: subway alerts (last train now; arrival alerts behind SUBWAY_ALERTS). Own run, own 50-subrequest budget.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §8.
import { kstNow } from '../../lib/alert-logic.ts';
import { countCall, getSql, SUBWAY_TT_LIMIT } from '../../lib/db.ts';
import { pushAll, toPayload, type PushSub } from '../../lib/push.ts';
import { decideSubwayLast, isSubwayDue, type SubwayAlertRow } from '../../lib/subway-alert-logic.ts';
import { getLastTrain, type LastTrain } from '../../lib/subway-last.ts';
import { inoutOf, serviceDay, weekTag } from '../../lib/subway-tt.ts';
import { LINES } from '../../lib/subway.ts';

export const SUBWAY_CRON = '*/1 * * * *';

export type SubwayEnv = {
  HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; APP_URL: string; VAPID_PRIVATE_KEY: string;
  SEOUL_SUBWAY_ARRIVAL_KEY?: string; SUBWAY_ALERTS?: string;
};

const SUBREQUESTS = 50;
const FINAL_WRITES = 1; // last_notified_on
const MAX_TT_FETCHES = 4; // timetable refreshes per run (cached 7 days in subway_last)
const KEEP_DAYS = 7;

type Due = { row: SubwayAlertRow; userId: number };
const groupOf = (a: SubwayAlertRow) => `${a.name}|${a.lineId}|${a.updn}`;

export async function runSubway(env: SubwayEnv) {
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  try { await subwayRound(env, sql); } finally { await sql.end(); }
}

export async function subwayRound(env: SubwayEnv, sql: ReturnType<typeof getSql>) {
  const runStart = new Date();
  const day = serviceDay(runStart), nowTime = kstNow(runStart).time;
  let used = 1;
  // Only users with a push subscription; 휴가 모드 silences all subway alerts (none are one-offs).
  const rows = await sql`
    select a.id, a.user_id, a.name, a.line_id, a.updn, a.heading, a.kind, a.threshold, a.lead_min, a.days,
           to_char(a.start_time, 'HH24:MI') as start_time, to_char(a.end_time, 'HH24:MI') as end_time,
           a.active, a.last_notified_on::text, a.skip_holidays
    from subway_alerts a join users u on u.id = a.user_id
    where a.active
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (u.paused_until is null or u.paused_until < ${day.date}::date)
      and (a.last_notified_on is null or a.last_notified_on < ${day.date}::date)`;
  const due: Due[] = rows.map(r => ({
    userId: Number(r.user_id),
    row: { id: Number(r.id), name: r.name, lineId: r.line_id, updn: r.updn, heading: r.heading, kind: r.kind, threshold: r.threshold,
      leadMin: r.lead_min, days: r.days, startTime: r.start_time, endTime: r.end_time, active: r.active, lastNotifiedOn: r.last_notified_on,
      skipHolidays: r.skip_holidays },
  })).filter(d => isSubwayDue(d.row, day, nowTime));
  const lastDue = due.filter(d => d.row.kind === 'last');
  console.log(`subway kst=${day.date} ${nowTime} active=${rows.length} due=${due.length} last=${lastDue.length}`);
  if (!lastDue.length) return; // arrival alerts: SUBWAY_ALERTS branch (subway-arrival-alert plan)

  // Today's last trains for every due group in one query; only missing or stale ones go to the timetable API.
  const groups = [...new Map(lastDue.map(d => [groupOf(d.row), d.row])).values()];
  const week = weekTag(day.date);
  used++;
  const cached = await sql`
    select l.name, l.line, s.inout_tag, s.last_time, s.dest, to_char(s.fetched_on, 'YYYY-MM-DD') as fetched_on
    from subway_lines l left join subway_last s on s.station_cd = l.station_cd and s.week_tag = ${week}
    where (l.name, l.line) in (select * from unnest(${groups.map(g => g.name)}::text[], ${groups.map(g => LINES[g.lineId]?.tt ?? '')}::text[]))`;
  const lastOf = new Map<string, LastTrain | null>();
  let fetches = 0;
  for (const g of groups) {
    const rowsOf = cached.filter(c => c.name === g.name && c.line === LINES[g.lineId]?.tt);
    if (!rowsOf.length) { lastOf.set(groupOf(g), null); continue; } // no station code: no timetable
    const c = rowsOf.find(x => x.inout_tag === inoutOf(g.updn));
    const fresh = c && (Date.parse(day.date) - Date.parse(c.fetched_on)) / 86_400_000 < KEEP_DAYS;
    if (fresh) { lastOf.set(groupOf(g), c.last_time ? { time: c.last_time, dest: c.dest } : null); continue; }
    if (!env.SEOUL_SUBWAY_ARRIVAL_KEY || fetches >= MAX_TT_FETCHES || used + 5 + FINAL_WRITES > SUBREQUESTS) {
      lastOf.set(groupOf(g), c?.last_time ? { time: c.last_time, dest: c.dest } : null);
      continue;
    }
    fetches++;
    used += 5; // getLastTrain: 2 selects + quota + fetch + upsert
    lastOf.set(groupOf(g), await getLastTrain(sql, env.SEOUL_SUBWAY_ARRIVAL_KEY, g.name, g.lineId, g.updn, day.date,
      async () => (await countCall(sql, 'seoul_subway_tt')) <= SUBWAY_TT_LIMIT));
  }

  const sends = lastDue.map(d => ({ d, dec: decideSubwayLast(d.row, lastOf.get(groupOf(d.row)) ?? null, nowTime) })).filter(x => x.dec.notify);
  if (!sends.length) return;
  const userIds = [...new Set(sends.map(s => s.d.userId))];
  used++;
  const subRows = await sql`select user_id, endpoint, p256dh, auth from push_subscriptions where user_id = any(${userIds}::bigint[])`;
  const subsOf = new Map<number, PushSub[]>();
  for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);

  const notified: number[] = [];
  for (const { d, dec } of sends) {
    if (!dec.notify) continue;
    const subs = subsOf.get(d.userId) ?? [];
    const cost = subs.length + 1; // one per device + a possible delete of dead ones
    let ok = false;
    if (used + cost + FINAL_WRITES <= SUBREQUESTS) {
      used += cost;
      ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(dec.message, subwayUrl(env.APP_URL, d.row.name)));
    }
    console.log('subway send', d.row.id, ok ? 'ok' : 'FAILED', dec.message.split('\n')[0]);
    if (ok) notified.push(d.row.id); // not sent: still inside the window, tried again next minute
  }
  if (notified.length) await sql`update subway_alerts set last_notified_on = ${day.date}::date where id = any(${notified}::bigint[])`;
}

/** Tapping the alert opens that station's arrivals. */
export const subwayUrl = (app: string, name: string) => `${app}/subway?station=${encodeURIComponent(name)}`;
