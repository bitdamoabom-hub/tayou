// 길 위 이야기, server side: who may write, 닉네임 on first write, the opaque author key, operators.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3, §4.
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { autoHandle, type PostRow } from './community.ts';

/** Same person → same key, but the user id can't be read back. Lets a cached list hide people I blocked. */
export const authorKey = (uid: number | string) =>
  createHash('sha256').update(`${process.env.SESSION_SECRET ?? ''}:author:${uid}`).digest('hex').slice(0, 12);

/** Operators: ADMIN_USER_IDS="1,2" (Vercel env). */
export const isAdmin = (uid: number | null) => !!uid && (process.env.ADMIN_USER_IDS ?? '').split(',').map(s => s.trim()).includes(String(uid));

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const login = () => json({ error: 'login' }, 401);

/** null = may write; else the refusal. */
export async function writeBlock(sql: Sql, uid: number): Promise<Response | null> {
  const [u] = await sql`select banned_at from users where id = ${uid}`;
  return u?.banned_at ? json({ error: '이용규칙 위반으로 글쓰기가 멈췄어요.' }, 403) : null;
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
  const { user_id, ...rest } = r;
  return { ...(rest as PostRow), author: authorKey(user_id) };
};

/** The columns every post list selects (alias p for posts, u for users). */
export const postCols = (sql: Sql) => sql`p.id::int, p.user_id, p.place, p.place_name as "placeName", p.category, p.body, p.route_name as "routeName",
  p.happened_at as "happenedAt", p.walk_min as "walkMin", p.helpful_count as helpful, p.comment_count as comments, p.created_at as "createdAt", u.handle`;

/** Author keys of the people I blocked (empty when logged out). */
export async function blockedKeys(sql: Sql, uid: number | null): Promise<Set<string>> {
  if (!uid) return new Set();
  const rows = await sql`select blocked_id from blocks where user_id = ${uid}`;
  return new Set(rows.map(r => authorKey(r.blocked_id)));
}
