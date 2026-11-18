// One of my routine sets: DELETE removes both legs and their alerts; PATCH { pause } = 오늘만 쉬기 (or undo).
import type { Sql } from 'postgres';
import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { kstNow } from '@/lib/alert-logic.ts';

type Ctx = { params: Promise<{ no: string }> };
const login = () => Response.json({ error: 'login' }, { status: 401 });
const setNoOf = async (ctx: Ctx) => { const { no } = await ctx.params; return no === '1' || no === '2' ? Number(no) : null; };

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return login();
  const no = await setNoOf(ctx);
  if (!no) return Response.json({ error: 'bad request' }, { status: 400 });
  return getSql().begin(async tx => {
    const sql = tx as unknown as Sql;
    const legs = await sql`delete from routines where user_id = ${uid} and set_no = ${no} returning alert_id, subway_alert_id`;
    if (!legs.length) return Response.json({ error: 'not found' }, { status: 404 });
    const bus = legs.map(l => l.alert_id).filter(Boolean), sub = legs.map(l => l.subway_alert_id).filter(Boolean);
    if (bus.length) await sql`delete from alerts where user_id = ${uid} and id = any(${bus}::bigint[])`;
    if (sub.length) await sql`delete from subway_alerts where user_id = ${uid} and id = any(${sub}::bigint[])`;
    return Response.json({ ok: true });
  });
}

// The Worker skips an alert already notified today, so pausing marks the set's alerts as notified today; undo clears it.
// shortcut: undo after today's alert already went out lets it go out once more today; keep the old date if that matters.
export async function PATCH(req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return login();
  const no = await setNoOf(ctx);
  const b = await req.json().catch(() => null);
  if (!no || typeof b?.pause !== 'boolean') return Response.json({ error: 'bad request' }, { status: 400 });
  const day = b.pause ? kstNow(new Date()).date : null;
  return getSql().begin(async tx => {
    const sql = tx as unknown as Sql;
    const legs = await sql`update routines set paused_on = ${day}::date where user_id = ${uid} and set_no = ${no} returning alert_id, subway_alert_id`;
    if (!legs.length) return Response.json({ error: 'not found' }, { status: 404 });
    const bus = legs.map(l => l.alert_id).filter(Boolean), sub = legs.map(l => l.subway_alert_id).filter(Boolean);
    if (bus.length) await sql`update alerts set last_notified_on = ${day}::date where user_id = ${uid} and id = any(${bus}::bigint[])`;
    if (sub.length) await sql`update subway_alerts set last_notified_on = ${day}::date where user_id = ${uid} and id = any(${sub}::bigint[])`;
    return Response.json({ ok: true, pausedOn: day });
  });
}
