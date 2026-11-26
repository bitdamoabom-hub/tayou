// 길 위 이야기, server side: who may write, 닉네임 on first write, the opaque author key, operators.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3, §4.
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { autoHandle, CATEGORIES, FEED_PAGE, type PostRow } from './community.ts';
import { t, type Lang } from './i18n/index.ts';

/** Same person → same key, but the user id can't be read back. Lets a cached list hide people I blocked. */
export const authorKey = (uid: number | string) =>
  createHash('sha256').update(`${process.env.SESSION_SECRET ?? ''}:author:${uid}`).digest('hex').slice(0, 12);

/** Operators: ADMIN_USER_IDS="1,2" (Vercel env). */
export const isAdmin = (uid: number | null) => !!uid && (process.env.ADMIN_USER_IDS ?? '').split(',').map(s => s.trim()).includes(String(uid));

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const login = () => json({ error: 'login' }, 401);

/** null = may write; else the refusal. */
export async function writeBlock(sql: Sql, uid: number, lang: Lang = 'ko'): Promise<Response | null> {
  const [u] = await sql`select banned_at from users where id = ${uid}`;
  return u?.banned_at ? json({ error: t(lang, 'err.banned') }, 403) : null;
}

/** My 닉네임, given on the first post or comment ("파란버스 4821"); retried on a clash. */
export async function ensureHandle(sql: Sql, uid: number): Promise<string> {
  const [u] = await sql`select handle from users where id = ${uid}`;
  if (u?.handle) return u.handle;
  for (let i = 0; i < 6; i++) {
    const h = autoHandle(Math.random);
    const [row] = await sql`update users set handle = ${h} where id = ${uid} and handle is null
      and not exists (select 1 from users where handle = ${h}) returning handle`;
    if (row) return row.handle;
    const [again] = await sql`select handle from users where id = ${uid}`;
    if (again?.handle) return again.handle;
  }
  throw new Error('no handle');
}

/** Rows selected with POST_SELECT → PostRow (user_id swapped for the author key). */
export const toPost = (r: Record<string, any>): PostRow & { mine?: boolean } => {
  const { user_id, lat, lng, ...rest } = r;
  return { ...(rest as PostRow), at: lat == null ? null : { lat, lng }, author: authorKey(user_id) };
};

/** The columns every post list selects (alias p for posts, u for users). */
export const postCols = (sql: Sql) => sql`p.id::int, p.user_id, p.place, p.place_name as "placeName", p.category, p.body, p.route_name as "routeName",
  p.happened_at as "happenedAt", p.walk_min as "walkMin", p.helpful_count as helpful, p.comment_count as comments, p.created_at as "createdAt", u.handle,
  p.title, p.spot, p.ends_at as "endsAt", st_y(p.geom::geometry) as lat, st_x(p.geom::geometry) as lng,
  (select coalesce(array_agg(f.key order by f.idx), '{}') from post_photos f where f.post_id = p.id) as photos`;

/** RETURNING column `keys`: the photo keys of the `posts` row a statement changes or deletes (its snapshot still has them).
 * shortcut: if the Worker call after it fails, photos stay where they were; add a daily re-sync of hidden posts' photos after launch. */
export const photoKeys = (sql: Sql) => sql`(select coalesce(array_agg(f.key), '{}') from post_photos f where f.post_id = posts.id) as keys`;

/** The places' active reports (first page, cat all/report) and their posts, newest first, FEED_PAGE a page (feed and near). */
export async function feedRows(sql: Sql, keys: string[], cat: string, before: string | null, uid: number | null,
  around?: { lng: number; lat: number; r: number }) {
  const where = around // plus posts with an event location in the radius (30 days)
    ? sql`(p.place = any(${keys}) or (p.geom is not null and st_dwithin(p.geom, st_makepoint(${around.lng}, ${around.lat})::geography, ${around.r})
        and p.created_at > now() - interval '30 days'))`
    : sql`p.place = any(${keys})`;
  const [reports, rows] = await Promise.all([
    !before && (cat === 'all' || cat === 'report') ? sql`
      select r.id::int, r.place, r.place_name as "placeName", r.target_id as "targetId", r.target_name as "targetName", r.kind, r.car, r.note,
             r.created_at as "createdAt", (select count(*)::int from report_votes v where v.report_id = r.id) as votes
      from reports r where r.place = any(${keys}) and r.expires_at > now() and not r.hidden
      order by r.created_at desc limit 50` : Promise.resolve([]),
    cat === 'report' ? Promise.resolve([]) : sql`
      select ${postCols(sql)} from posts p join users u on u.id = p.user_id
      where ${where} and not p.hidden ${CATEGORIES[cat] ? sql`and p.category = ${cat}` : sql``}
        ${before ? sql`and p.id < ${before}` : sql``}
        ${uid ? sql`and p.user_id not in (select blocked_id from blocks where user_id = ${uid})` : sql``}
      order by p.id desc limit ${FEED_PAGE + 1}`,
  ]);
  return { reports, posts: rows.slice(0, FEED_PAGE).map(toPost), more: rows.length > FEED_PAGE };
}

/** cat=all|report|<category> and before=<post id> as the feed APIs take them; false = bad request. */
export const feedQueryOk = (cat: string, before: string | null) =>
  (cat === 'all' || cat === 'report' || !!CATEGORIES[cat]) && (!before || /^\d{1,15}$/.test(before));

/** Author keys of the people I blocked (empty when logged out). */
export async function blockedKeys(sql: Sql, uid: number | null): Promise<Set<string>> {
  if (!uid) return new Set();
  const rows = await sql`select blocked_id from blocks where user_id = ${uid}`;
  return new Set(rows.map(r => authorKey(r.blocked_id)));
}
