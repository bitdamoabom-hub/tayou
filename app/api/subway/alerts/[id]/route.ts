import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';

type Ctx = { params: Promise<{ id: string }> };

async function auth(ctx: Ctx) {
  const uid = await getUserId();
  const { id } = await ctx.params;
  return { uid, id: /^\d{1,12}$/.test(id) ? Number(id) : null };
}

// PATCH { active: boolean }
export async function PATCH(req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (id === null || typeof body?.active !== 'boolean') return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`update subway_alerts set active = ${body.active} where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  if (id === null) return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`delete from subway_alerts where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}
