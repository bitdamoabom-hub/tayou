import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { subwayAlertClass } from '@/lib/plan.ts';
import { subwayLimitError, limitResponse } from '@/lib/subscription.ts';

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
  const sql = getSql();
  if (body.active) { // turning one back on counts against the plan's limit, like making a new one
    const [row] = await sql`select kind from subway_alerts where id = ${id} and user_id = ${uid}`;
    if (!row) return Response.json({ error: 'not found' }, { status: 404 });
    const limit = await subwayLimitError(sql, uid, subwayAlertClass(row.kind), id);
    if (limit) return limitResponse(limit);
  }
  const rows = await sql`update subway_alerts set active = ${body.active} where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  if (id === null) return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`delete from subway_alerts where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}
