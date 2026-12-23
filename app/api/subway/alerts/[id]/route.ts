import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseSubwayAlertInput } from '@/lib/subway-alert-input.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { restTodayRequest } from '@/lib/alert-input.ts';
import { serviceDay } from '@/lib/subway-tt.ts';
import { subwayAlertClass } from '@/lib/plan.ts';
import { subwayLimitError, limitResponse } from '@/lib/subscription.ts';
import { shiftWindow } from '@/lib/leave-time.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

type Ctx = { params: Promise<{ id: string }> };

async function auth(ctx: Ctx) {
  const uid = await getUserId();
  const { id } = await ctx.params;
  return { uid, id: /^\d{1,12}$/.test(id) ? Number(id) : null };
}

// PATCH { restToday: true } = 오늘은 쉬기 (the Worker skips an alert already notified on the service day); { shift: ±5 } = 조금 일찍/늦게 (the push's buttons, the 알림 tab), from the next ring on; { active: boolean } turns it on/off; any other body edits its settings (when, days, time window) — station, line and kind stay.
export async function PATCH(req: Request, ctx: Ctx) {
  const { uid, id } = await auth(ctx);
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (id === null || !body || typeof body !== 'object') return Response.json({ error: 'bad request' }, { status: 400 });
  const rest = restTodayRequest(body);
  if (rest === 'bad') return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  if (rest) {
    const rows = await sql`update subway_alerts set last_notified_on = ${serviceDay(new Date()).date}::date where id = ${id} and user_id = ${uid} returning id`;
    return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
  }
  const [row] = await sql`select name, line_id, updn, heading, kind, routine, once_on, lead_min, start_time::text, end_time::text from subway_alerts where id = ${id} and user_id = ${uid}`;
  if (!row) return Response.json({ error: 'not found' }, { status: 404 });
  if (body.shift !== undefined) {
    const w = (body.shift === 5 || body.shift === -5) && row.kind === 'arrival' && !row.routine && !row.once_on ? shiftWindow(row as Parameters<typeof shiftWindow>[0], body.shift) : null;
    if (!w) return Response.json({ error: errText(req, 'err.noEdit') }, { status: 400 });
    await sql`update subway_alerts set start_time = ${w.startTime}, end_time = ${w.endTime} where id = ${id} and user_id = ${uid} and start_time = ${row.start_time}::time`;
    return Response.json({ ok: true, startTime: w.startTime });
  }
  if (typeof body.active !== 'boolean') {
    if (row.routine || row.once_on) return Response.json({ error: errText(req, 'err.noEdit') }, { status: 400 }); // edit the routine set instead
    const parsed = parseSubwayAlertInput({ ...body, name: row.name, lineId: row.line_id, updn: row.updn, heading: row.heading, kind: row.kind }, langOf(req));
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const a = parsed.value;
    // Already rung today and its time moved to later today: it rings then too.
    await sql`update subway_alerts set last_notified_on = case when start_time <> ${a.startTime}::time and ${a.startTime}::time > ${kstNow(new Date()).time}::time then null else last_notified_on end, threshold = ${a.threshold}, lead_min = ${a.leadMin}, days = ${a.days}, start_time = ${a.startTime},
      end_time = ${a.endTime}, skip_holidays = ${a.skipHolidays}, express_only = ${a.expressOnly} where id = ${id} and user_id = ${uid}`;
    return Response.json({ ok: true });
  }
  if (body.active) { // turning one back on counts against the plan's limit, like making a new one
    const limit = await subwayLimitError(sql, uid, subwayAlertClass(row.kind, !!row.once_on), id, langOf(req));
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
