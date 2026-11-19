import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseHandle } from '@/lib/community.ts';
import { blockedKeys, isAdmin, json, login } from '@/lib/community-server.ts';

// GET: my 닉네임 (null until the first post), people I blocked (author keys, to hide them in cached place lists), and when
// someone last commented on my posts (the 동네 tab dot compares it with when I last looked; no push).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [[u], blocked, [r]] = await Promise.all([
    sql`select handle, banned_at is not null as banned from users where id = ${uid}`,
    blockedKeys(sql, uid),
    sql`select max(c.created_at) as at from comments c join posts p on p.id = c.post_id
      where p.user_id = ${uid} and c.user_id <> ${uid} and not c.hidden`,
  ]);
  return json({ handle: u?.handle ?? null, banned: !!u?.banned, blocked: [...blocked], latestReplyAt: r?.at ?? null, admin: isAdmin(uid) });
}

// PATCH { handle }: change my 닉네임 (2–12 characters, not taken).
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const h = parseHandle((await req.json().catch(() => null))?.handle);
  if (!h) return json({ error: '닉네임은 한글·영문·숫자 2~12자로 정해 주세요.' }, 400);
  const sql = getSql();
  const [taken] = await sql`select 1 from users where handle = ${h} and id <> ${uid}`;
  if (taken) return json({ error: '이미 누가 쓰는 닉네임이에요.' }, 409);
  await sql`update users set handle = ${h} where id = ${uid}`;
  return json({ ok: true, handle: h });
}
