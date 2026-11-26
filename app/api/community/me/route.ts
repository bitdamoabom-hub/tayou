import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseHandle } from '@/lib/community.ts';
import { blockedKeys, ensureHandle, isAdmin, json, login } from '@/lib/community-server.ts';
import { unreadCount } from '@/lib/notifications-server.ts';
import { errText } from '@/lib/i18n/server.ts';

// GET: my 닉네임 (null until the first post), people I blocked (author keys, to hide them in cached place lists), and when
// someone last commented on my posts (the 동네 tab dot compares it with when I last looked; no push), and how many 받은 알림 I haven't
// seen (the 알림 tab dot; asked here so the dot costs no request of its own).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [[u], blocked, [r], unread] = await Promise.all([
    sql`select handle, banned_at is not null as banned from users where id = ${uid}`,
    blockedKeys(sql, uid),
    sql`select max(c.created_at) as at from comments c join posts p on p.id = c.post_id
      where p.user_id = ${uid} and c.user_id <> ${uid} and not c.hidden`,
    unreadCount(sql, uid).catch(() => 0), // a missing dot is better than a broken 동네 tab
  ]);
  return json({ handle: u?.handle ?? null, banned: !!u?.banned, blocked: [...blocked], latestReplyAt: r?.at ?? null, admin: isAdmin(uid), unread });
}

// PATCH { handle }: set my 닉네임 once (2–12 characters, not taken); it can't be changed after. { auto: true } = skip → "파란버스 4821".
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const b = await req.json().catch(() => null);
  const sql = getSql();
  if (b?.auto === true) return json({ ok: true, handle: await ensureHandle(sql, uid) });
  const h = parseHandle(b?.handle);
  if (!h) return json({ error: errText(req, 'err.handleRule') }, 400);
  const [row] = await sql`update users set handle = ${h} where id = ${uid} and handle is null
    and not exists (select 1 from users where handle = ${h}) returning handle`
    .catch(e => { if (e?.code === '23505') return []; throw e; }); // same name saved a moment ago: taken
  if (row) return json({ ok: true, handle: h });
  const [u] = await sql`select handle from users where id = ${uid}`;
  return json({ error: u?.handle ? errText(req, 'err.handleFixed') : errText(req, 'err.handleTaken') }, 409);
}
