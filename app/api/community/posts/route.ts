import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { DAILY_POSTS, NEW_USER_POSTS, parsePostInput } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';

// POST { place, placeName, category, body, routeName?, happenedAt?, walkMin? }: a post under my 닉네임.
// 5 a day; 1 a day in the first 24 hours after sign-up (spam accounts).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parsePostInput(await req.json().catch(() => null));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;
  const [{ n, fresh }] = await sql`
    select (select count(*)::int from posts where user_id = ${uid} and created_at > now() - interval '1 day') as n,
           (select created_at > now() - interval '1 day' from users where id = ${uid}) as fresh`;
  const limit = fresh ? NEW_USER_POSTS : DAILY_POSTS;
  if (n >= limit) return json({ error: fresh ? '가입 첫날에는 글을 하루 1개만 쓸 수 있어요.' : '글은 하루 5개까지 쓸 수 있어요.' }, 429);
  const handle = await ensureHandle(sql, uid);
  const p = parsed.value;
  const [row] = await sql`
    insert into posts (user_id, place, place_name, category, body, route_name, happened_at, walk_min)
    values (${uid}, ${p.place}, ${p.placeName}, ${p.category}, ${p.body}, ${p.routeName}, ${p.happenedAt}, ${p.walkMin})
    returning id::int`;
  return json({ ok: true, id: row.id, handle }, 201);
}
