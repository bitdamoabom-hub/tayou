import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';

// DELETE: one of my routines (another user's id is "not found").
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^\d{1,12}$/.test(id)) return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`delete from routines where id = ${Number(id)} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}
