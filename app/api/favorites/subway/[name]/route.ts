import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseFavPatch } from '@/lib/favorites-input.ts';
import { langOf } from '@/lib/i18n/server.ts';

type Ctx = { params: Promise<{ name: string }> };

const nameOf = async (ctx: Ctx) => {
  const raw = (await ctx.params).name;
  let n = raw;
  try { n = decodeURIComponent(raw); } catch { /* already decoded */ }
  n = n.trim();
  return n && n.length <= 30 ? n : null;
};

// PATCH { alias?, walkMin? }
export async function PATCH(req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const name = await nameOf(ctx);
  if (!name) return Response.json({ error: 'name' }, { status: 400 });
  const parsed = parseFavPatch(await req.json().catch(() => null), langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const set: Record<string, unknown> = {};
  if ('alias' in parsed.value) set.alias = parsed.value.alias;
  if ('walkMin' in parsed.value) set.walk_min = parsed.value.walkMin;
  if (!Object.keys(set).length) return Response.json({ ok: true });
  const sql = getSql();
  const rows = await sql`update subway_favorites set ${sql(set)} where user_id = ${uid} and name = ${name} returning 1`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const name = await nameOf(ctx);
  if (!name) return Response.json({ error: 'name' }, { status: 400 });
  await getSql()`delete from subway_favorites where user_id = ${uid} and name = ${name}`;
  return Response.json({ ok: true });
}
