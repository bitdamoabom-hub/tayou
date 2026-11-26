import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login } from '@/lib/community-server.ts';
import { errText } from '@/lib/i18n/server.ts';

// POST { type: 'post' | 'comment', id }: block whoever wrote it. Their posts and comments leave my screens; they aren't told.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const b = await req.json().catch(() => null);
  if (!['post', 'comment'].includes(b?.type) || !Number.isSafeInteger(b.id) || b.id <= 0) return json({ error: 'bad request' }, 400);
  const sql = getSql();
  const [w] = b.type === 'post' ? await sql`select user_id from posts where id = ${b.id}` : await sql`select user_id from comments where id = ${b.id}`;
  if (!w) return json({ error: errText(req, 'err.postGone') }, 404);
  if (Number(w.user_id) === uid) return json({ error: errText(req, 'err.ownPost') }, 400);
  await sql`insert into blocks (user_id, blocked_id) values (${uid}, ${w.user_id}) on conflict do nothing`;
  return json({ ok: true });
}

// DELETE: unblock everyone (내 정보 → 차단 모두 풀기).
export async function DELETE() {
  const uid = await getUserId();
  if (!uid) return login();
  await getSql()`delete from blocks where user_id = ${uid}`;
  return json({ ok: true });
}
