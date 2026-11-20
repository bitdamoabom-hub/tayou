// 받은 알림 in the DB (db/033-notifications.sql): the Worker stores what it sent in one insert per run, the 알림 tab reads and marks
// them seen, and old ones go (seen + 30 min, or 24 h unseen). No Next.js imports: the Worker uses this too.
import type { getSql } from './db.ts';
import { SEEN_KEEP_MIN, UNSEEN_KEEP_H, type NotifItem, type NotifLog } from './notifications.ts';

type Sql = ReturnType<typeof getSql>;
const PAGE = 30;

/** Everything one run sent, in one query (the Worker counts it as one subrequest). Nothing to store = no query. */
export async function insertNotifications(sql: Sql, logs: NotifLog[]): Promise<void> {
  if (!logs.length) return;
  await sql`
    insert into notifications (user_id, mode, kind, routine, title, body, url, place)
    select * from unnest(${logs.map(l => l.userId)}::bigint[], ${logs.map(l => l.mode)}::text[], ${logs.map(l => l.kind)}::text[],
      ${logs.map(l => l.routine)}::boolean[], ${logs.map(l => l.title)}::text[], ${logs.map(l => l.body)}::text[],
      ${logs.map(l => l.url)}::text[], ${logs.map(l => l.place)}::text[])`;
}

/** Stores and never throws: a failed log must not undo or repeat the push it records. */
export const logNotifications = (sql: Sql, logs: NotifLog[]) =>
  insertNotifications(sql, logs).catch(e => console.error('notification log failed', (e as Error).message));

/** Seen 30+ minutes ago, or unseen for 24+ hours: gone. One query. */
export async function pruneNotifications(sql: Sql): Promise<void> {
  await sql`delete from notifications where read_at < now() - make_interval(mins => ${SEEN_KEEP_MIN})
    or sent_at < now() - make_interval(hours => ${UNSEEN_KEEP_H})`;
}

const visible = (sql: Sql) => sql`((read_at is null and sent_at > now() - make_interval(hours => ${UNSEEN_KEEP_H}))
  or read_at > now() - make_interval(mins => ${SEEN_KEEP_MIN}))`;

/** My feed, newest first, 30 at a time (before = the last id of the previous page). Rows past their time never show, pruned or not. */
export async function listNotifications(sql: Sql, uid: number, before?: number): Promise<{ items: NotifItem[]; more: boolean }> {
  const rows = await sql`
    select id, mode, kind, routine, title, body, url, place, sent_at, read_at from notifications
    where user_id = ${uid} and ${visible(sql)} ${before ? sql`and id < ${before}` : sql``}
    order by id desc limit ${PAGE + 1}`;
  const items = rows.slice(0, PAGE).map(r => ({
    id: Number(r.id), mode: r.mode, kind: r.kind, routine: r.routine, title: r.title, body: r.body, url: r.url, place: r.place,
    sentAt: new Date(r.sent_at).toISOString(), readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
  })) as NotifItem[];
  return { items, more: rows.length > PAGE };
}

/** The feed was looked at: every unseen one is seen now (its 30 minutes start). */
export async function markNotificationsRead(sql: Sql, uid: number): Promise<void> {
  await sql`update notifications set read_at = now() where user_id = ${uid} and read_at is null`;
}

/** Unseen ones still within their 24 hours: the 알림 tab dot. */
export async function unreadCount(sql: Sql, uid: number): Promise<number> {
  const [r] = await sql`select count(*)::int as n from notifications
    where user_id = ${uid} and read_at is null and sent_at > now() - make_interval(hours => ${UNSEEN_KEEP_H})`;
  return r?.n ?? 0;
}
