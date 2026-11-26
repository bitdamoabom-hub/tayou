import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { authorKey, blockedKeys, isAdmin, json, login, photoKeys, postCols, toPost } from '@/lib/community-server.ts';
import { deletePhotos } from '@/lib/photos-server.ts';
import { errText } from '@/lib/i18n/server.ts';

const badId = (id: string) => !/^\d{1,15}$/.test(id);

// GET: one post with its comments (글 보기). Hidden ones only for the operator; people I blocked are left out.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (badId(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId(), sql = getSql(), admin = isAdmin(uid);
  const [p] = await sql`select ${postCols(sql)}, p.hidden from posts p join users u on u.id = p.user_id where p.id = ${id}`;
  if (!p || (p.hidden && !admin)) return json({ error: errText(req, 'err.postHidden') }, 404);
  const blocked = await blockedKeys(sql, uid);
  if (blocked.has(authorKey(p.user_id))) return json({ error: errText(req, 'err.postBlocked') }, 404);
  const [rows, helped] = await Promise.all([
    sql`select c.id::int, c.user_id, c.body, c.created_at as "createdAt", c.hidden, u.handle from comments c join users u on u.id = c.user_id
      where c.post_id = ${id} ${admin ? sql`` : sql`and not c.hidden`} order by c.id limit 300`,
    uid ? sql`select 1 from helpful where post_id = ${id} and user_id = ${uid}` : Promise.resolve([]),
  ]);
  const comments = rows
    .map(c => ({ id: c.id, body: c.body, createdAt: c.createdAt, handle: c.handle, hidden: c.hidden, author: authorKey(c.user_id), mine: Number(c.user_id) === uid }))
    .filter(c => !blocked.has(c.author));
  return json({ post: { ...toPost(p), hidden: p.hidden, mine: Number(p.user_id) === uid }, comments, helped: helped.length > 0, admin });
}

// DELETE: my own post (or the operator's delete).
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (badId(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [gone] = await sql`delete from posts where id = ${id} and (user_id = ${uid} or ${isAdmin(uid)}) returning ${photoKeys(sql)}`;
  if (!gone) return json({ error: errText(req, 'err.postNoDel') }, 404);
  await deletePhotos(gone.keys);
  return json({ ok: true });
}
