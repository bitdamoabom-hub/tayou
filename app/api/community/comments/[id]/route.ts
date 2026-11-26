import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { isAdmin, json, login } from '@/lib/community-server.ts';
import { errText } from '@/lib/i18n/server.ts';

// DELETE: my own comment (or the operator's delete).
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [gone] = await sql`delete from comments where id = ${id} and (user_id = ${uid} or ${isAdmin(uid)}) returning post_id`;
  if (!gone) return json({ error: errText(req, 'err.commentNoDel') }, 404);
  await sql`update posts set comment_count = greatest(comment_count - 1, 0) where id = ${gone.post_id}`;
  return json({ ok: true });
}
