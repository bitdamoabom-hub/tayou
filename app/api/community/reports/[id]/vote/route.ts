import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { VOTE_MIN } from '@/lib/community.ts';
import { errText } from '@/lib/i18n/server.ts';

// POST: 저도요 on an active report. Once per user; someone else's 저도요 keeps the report up 30 minutes longer.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  const [rep] = await sql`select user_id from reports where id = ${id} and expires_at > now() and not hidden`;
  if (!rep) return Response.json({ error: errText(req, 'err.reportGone') }, { status: 404 });
  if (Number(rep.user_id) === uid) return Response.json({ error: errText(req, 'err.ownReport') }, { status: 400 });
  const added = await sql`insert into report_votes (report_id, user_id) values (${id}, ${uid}) on conflict do nothing returning 1`;
  if (added.length) await sql`update reports set expires_at = expires_at + make_interval(mins => ${VOTE_MIN}) where id = ${id}`;
  return Response.json({ ok: true, added: added.length > 0 });
}
