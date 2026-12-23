// 지하철 지연·무정차 알림, inside the subway cron run (after personal alerts, on what's left of the subrequest budget).
// Every 2 min: getNtceList → subway_notices; urgent active ones go to riders of that line. Plan: docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md.
import { type getSql } from '../../lib/db.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { noticeMessage, noticesFromApi, noticeTargets, ntceUrl, pushableNotices, type NoticeUser } from '../../lib/subway-notice.ts';
import { serviceDay } from '../../lib/subway-tt.ts';
import { LINES } from '../../lib/subway.ts';
import { logOf, type NotifLog } from '../../lib/notifications.ts';
import { logNotifications } from '../../lib/notifications-server.ts';
import { isLang } from '../../lib/i18n/index.ts';

export type NoticeEnv = { DATA_GO_KR_SERVICE_KEY?: string; APP_URL: string; VAPID_PRIVATE_KEY: string; FCM_SERVICE_ACCOUNT?: string };

const SUBREQUESTS = 1000; // Workers Paid allows 10,000; see worker/src/index.ts
const KEEP_DAYS = 7;
const KST = 9 * 3600_000;

/** used = subrequests the run has spent already (including its final writes). */
export async function noticeRound(env: NoticeEnv, sql: ReturnType<typeof getSql>, runStart: number, used: number) {
  const minute = new Date(runStart).getUTCMinutes();
  if (!env.DATA_GO_KR_SERVICE_KEY || minute % 2) return;
  if (used + 2 > SUBREQUESTS) return console.log('notice skipped (budget)');

  used++;
  let notices;
  try {
    const r = await fetch(ntceUrl(env.DATA_GO_KR_SERVICE_KEY, new Date(runStart)), { signal: AbortSignal.timeout(8000) });
    notices = await noticesFromApi(await r.json().catch(() => null));
    if (!notices) return console.error('notice API failed', r.status);
  } catch (e) {
    return console.error('notice API failed', (e as Error).message);
  }

  if (notices.length) {
    used++;
    await sql`
      insert into subway_notices (id, lines, stn_codes, updn, title, body, kind, nonstop, starts_at, ends_at)
      select id, string_to_array(lines, ','), string_to_array(codes, ','), updn, title, body, kind, nonstop, starts_at, ends_at
      from unnest(${notices.map(n => n.id)}::text[], ${notices.map(n => n.lines.join(','))}::text[], ${notices.map(n => n.stnCodes.join(','))}::text[],
                  ${notices.map(n => n.updn)}::text[], ${notices.map(n => n.title)}::text[], ${notices.map(n => n.body)}::text[],
                  ${notices.map(n => n.kind)}::text[], ${notices.map(n => n.nonstop)}::boolean[],
                  ${notices.map(n => new Date(n.startsAt).toISOString())}::timestamptz[],
                  ${notices.map(n => (n.endsAt === null ? null : new Date(n.endsAt).toISOString()))}::timestamptz[])
        as t(id, lines, codes, updn, title, body, kind, nonstop, starts_at, ends_at)
      on conflict (id) do update set stn_codes = excluded.stn_codes, updn = excluded.updn, body = excluded.body, kind = excluded.kind,
        nonstop = excluded.nonstop, starts_at = greatest(subway_notices.starts_at, excluded.starts_at), ends_at = excluded.ends_at, seen_at = now()`;
  }
  if (minute === 0 && used + 1 <= SUBREQUESTS) {
    used++;
    await sql`delete from subway_notices where starts_at < now() - make_interval(days => ${KEEP_DAYS})`;
  }

  const hot = pushableNotices(notices, runStart);
  console.log(`notice items=${notices.length} urgent=${hot.length}`);
  if (!hot.length || used + 3 > SUBREQUESTS) return;

  used++;
  const kstMidnight = new Date(Math.floor((runStart + KST) / 86_400_000) * 86_400_000 - KST).toISOString();
  const rows = await sql`
    select u.id as user_id, u.lang,
      coalesce((select array_agg(distinct a.line_id) from subway_alerts a where a.user_id = u.id and a.active and a.once_on is null), '{}') as alert_lines,
      coalesce((select array_agg(distinct l) from subway_favorites f join subway_stations s on s.name = f.name, unnest(s.lines) l
                where f.user_id = u.id), '{}') as fav_lines,
      (select count(*)::int from subway_notice_sends x where x.user_id = u.id and x.sent_at >= ${kstMidnight}::timestamptz) as today_count,
      coalesce((select array_agg(x.notice_id) from subway_notice_sends x where x.user_id = u.id and x.notice_id = any(${hot.map(n => n.id)}::text[])), '{}') as sent
    from users u
    where u.subway_notice and (u.paused_until is null or u.paused_until < ${serviceDay(new Date(runStart)).date}::date)
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and (exists (select 1 from subway_alerts a where a.user_id = u.id and a.active and a.once_on is null) or exists (select 1 from subway_favorites f where f.user_id = u.id))`;
  const users: NoticeUser[] = rows.map(r => ({
    userId: Number(r.user_id), todayCount: r.today_count, sent: r.sent,
    lines: [...r.fav_lines, ...r.alert_lines.map((id: string) => LINES[id]?.name ?? '')],
  }));
  const targets = noticeTargets(hot, users, runStart);
  // the 받은 알림 title's language (the notice itself stays Korean: it is the operator's text)
  const langOf = new Map(rows.map(r => [Number(r.user_id), isLang(r.lang) ? r.lang : 'ko'] as const));
  if (!targets.length) return;

  used++;
  const subRows = await sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${[...new Set(targets.map(t => t.userId))]}::bigint[])`;
  const subsOf = new Map<number, PushSub[]>();
  for (const r of subRows) subsOf.set(Number(r.user_id), [...(subsOf.get(Number(r.user_id)) ?? []), r as PushSub]);

  const logs: NotifLog[] = [];
  for (const { userId, notice } of targets) {
    const subs = subsOf.get(userId) ?? [];
    const cost = pushCost(subs);
    if (used + cost + 3 > SUBREQUESTS) break; // the rest get it on a later run (nothing recorded for them); 3 = claim + undo + 받은 알림 writes
    used += cost + 1;
    // Recorded before the push (claim.ts): a write that failed after it would send the same notice again two minutes later.
    const got = await sql`insert into subway_notice_sends (notice_id, user_id) values (${notice.id}, ${userId}) on conflict do nothing returning user_id`;
    if (!got.length) continue;
    const ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(noticeMessage(notice), `${env.APP_URL}/subway`, `notice-${notice.id}`), env.FCM_SERVICE_ACCOUNT);
    console.log('notice send', notice.id, userId, ok ? 'ok' : 'FAILED');
    if (ok) logs.push(logOf({ userId, mode: 'subway', kind: 'notice', label: notice.lines.join('·') || '지하철',
      message: noticeMessage(notice), url: `${env.APP_URL}/subway`, lang: langOf.get(userId) }));
    else { used++; await sql`delete from subway_notice_sends where notice_id = ${notice.id} and user_id = ${userId}`; }
  }
  await logNotifications(sql, logs);
}
