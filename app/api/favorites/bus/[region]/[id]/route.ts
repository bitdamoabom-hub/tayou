import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseFavPatch } from '@/lib/favorites-input.ts';
import { langOf } from '@/lib/i18n/server.ts';
import { isRegion } from '@/lib/region.ts';

type Ctx = { params: Promise<{ region: string; id: string }> };

async function target(ctx: Ctx) {
  const { region, id } = await ctx.params;
  return isRegion(region) && /^\d{6,12}$/.test(id) ? { region, id } : null;
}

// PATCH { alias?, walkMin?, pinnedRoute? }: only the fields sent change.
export async function PATCH(req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const t = await target(ctx);
  if (!t) return Response.json({ error: 'id' }, { status: 400 });
  const parsed = parseFavPatch(await req.json().catch(() => null), langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const set: Record<string, unknown> = {};
  if ('alias' in v) set.alias = v.alias;
  if ('walkMin' in v) set.walk_min = v.walkMin;
  if ('pinnedRoute' in v) set.pinned_route = v.pinnedRoute;
  if (!Object.keys(set).length) return Response.json({ ok: true });
  const sql = getSql();
  const rows = await sql`update bus_favorites set ${sql(set)} where user_id = ${uid} and region = ${t.region} and station_id = ${t.id} returning 1`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const t = await target(ctx);
  if (!t) return Response.json({ error: 'id' }, { status: 400 });
  await getSql()`delete from bus_favorites where user_id = ${uid} and region = ${t.region} and station_id = ${t.id}`;
  return Response.json({ ok: true });
}
