import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { DAILY_COMMENTS, parseCommentInput } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

// POST { body }: a comment (one level, 300 characters, 30 a day). No push: the writer sees a dot on the 동네 tab.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseCommentInput(await req.json().catch(() => null), langOf(req));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const sql = getSql();
  const blocked = await writeBlock(sql, uid, langOf(req));
  if (blocked) return blocked;
  const [{ n }] = await sql`select count(*)::int as n from comments where user_id = ${uid} and created_at > now() - interval '1 day'`;
  if (n >= DAILY_COMMENTS) return json({ error: errText(req, 'err.commentDaily') }, 429);
  const [post] = await sql`select 1 from posts where id = ${id} and not hidden`;
  if (!post) return json({ error: errText(req, 'err.postHidden') }, 404);
  const handle = await ensureHandle(sql, uid);
  const [row] = await sql`insert into comments (post_id, user_id, body) values (${id}, ${uid}, ${parsed.value.body}) returning id::int, created_at as "createdAt"`;
  await sql`update posts set comment_count = comment_count + 1 where id = ${id}`;
  return json({ ok: true, id: row.id, createdAt: row.createdAt, handle }, 201);
}
