import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { dayOf, kstNow } from '@/lib/alert-logic.ts';
import { parseAlertInput, restTodayRequest } from '@/lib/alert-input.ts';
import { busAlertClass } from '@/lib/plan.ts';
import { busLimitError, limitResponse } from '@/lib/subscription.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

type Ctx = { params: Promise<{ id: string }> };

async function auth(ctx: Ctx) {
  const uid = await getUserId();
  const { id } = await ctx.params;
  return { uid, id: /^\d{1,12}$/.test(id) ? Number(id) : null };
}

// PATCH { restToday: true } = 오늘은 쉬기 (the Worker skips an alert already notified today); { active: boolean } turns it on/off; any other body edits its settings (when, days, time window) — the bus and stop stay.
export async function PATCH(req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (id === null || !body || typeof body !== 'object') return Response.json({ error: 'bad request' }, { status: 400 });
  const rest = restTodayRequest(body);
  if (rest === 'bad') return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  if (rest) {
    const now = kstNow(new Date()); // 막차 after midnight: tonight is still yesterday's
    const rows = await sql`update alerts set last_notified_on = case when kind = 'last' then ${dayOf('last', now).date}::date else ${now.date}::date end
      where id = ${id} and user_id = ${uid} returning id`;
    return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
  }
  const [row] = await sql`select region, station_id::text, station_name, route_id::text, route_name, sta_order, kind, once_on::text, routine
    from alerts where id = ${id} and user_id = ${uid}`;
  if (!row) return Response.json({ error: 'not found' }, { status: 404 });
  if (typeof body.active !== 'boolean') {
    if (row.once_on || row.routine) return Response.json({ error: errText(req, 'err.noEdit') }, { status: 400 }); // routine ones: edit the set
    const parsed = parseAlertInput({ ...body, region: row.region, stationId: row.station_id, stationName: row.station_name,
      routeId: row.route_id, routeName: row.route_name, staOrder: row.sta_order, kind: row.kind }, langOf(req));
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const a = parsed.value;
    // Already rung today and its time moved to later today: it rings then too.
    await sql`update alerts set last_notified_on = case when start_time <> ${a.startTime}::time and ${a.startTime}::time > ${kstNow(new Date()).time}::time then null else last_notified_on end, threshold = ${a.threshold}, days = ${a.days}, start_time = ${a.startTime}, end_time = ${a.endTime},
      lead_min = ${a.leadMin}, min_seats = ${a.minSeats}, skip_holidays = ${a.skipHolidays} where id = ${id} and user_id = ${uid}`;
    return Response.json({ ok: true });
  }
  if (body.active) { // turning one back on counts against the plan's limit, like making a new one
    const limit = await busLimitError(sql, uid, busAlertClass(row as { kind: string; once_on: string | null }), id, langOf(req));
    if (limit) return limitResponse(limit);
  }
  const rows = await sql`update alerts set active = ${body.active} where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  if (id === null) return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`delete from alerts where id = ${id} and user_id = ${uid} returning id`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}
