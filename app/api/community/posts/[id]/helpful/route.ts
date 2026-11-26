import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login } from '@/lib/community-server.ts';
import { errText } from '@/lib/i18n/server.ts';

// POST: 도움됐어요, once per person (no dislikes). Not on my own post.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [p] = await sql`select user_id from posts where id = ${id} and not hidden`;
  if (!p) return json({ error: errText(req, 'err.postHidden') }, 404);
  if (Number(p.user_id) === uid) return json({ error: errText(req, 'err.ownPost') }, 400);
  const added = await sql`insert into helpful (post_id, user_id) values (${id}, ${uid}) on conflict do nothing returning 1`;
  const [row] = added.length
    ? await sql`update posts set helpful_count = helpful_count + 1 where id = ${id} returning helpful_count as n`
    : await sql`select helpful_count as n from posts where id = ${id}`;
  return json({ ok: true, added: added.length > 0, helpful: row.n });
}
