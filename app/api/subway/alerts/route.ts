import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseSubwayAlertInput } from '@/lib/subway-alert-input.ts';
import { subwayAlertClass } from '@/lib/plan.ts';
import { subwayLimitError, limitResponse } from '@/lib/subscription.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';
import { kstNow, onceWindow } from '@/lib/alert-logic.ts';
import { serviceDay } from '@/lib/subway-tt.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  await sql`delete from subway_alerts where user_id = ${uid} and once_on < ${serviceDay(new Date()).date}::date`; // one-offs from past days
  const alerts = await sql`
    select id::text, name, line_id, updn, heading, kind, threshold, lead_min, days,
           to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time,
           active, last_notified_on::text, once_on::text, skip_holidays, express_only, routine
    from subway_alerts where user_id = ${uid} order by once_on nulls last, kind, start_time nulls first, id`;
  return Response.json({ alerts });
}

// POST: a new alert. { once: true } = 지금 한 번만: the next train I can catch within ONCE_MIN minutes, replacing an earlier one-off for the same way.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const body = await req.json().catch(() => null), once = body?.once === true, at = new Date(), day = serviceDay(at);
  const w = once ? onceWindow(kstNow(at)) : null;
  if (once && !w) return Response.json({ error: errText(req, 'err.midnightShort') }, { status: 400 });
  const parsed = parseSubwayAlertInput(w ? { ...body, kind: 'arrival', ...w, days: day.dayBit, skipHolidays: false } : body, langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const a = parsed.value;
  const sql = getSql();
  const [st] = await sql`select 1 from subway_stations where name = ${a.name}`;
  if (!st) return Response.json({ error: errText(req, 'err.noStation') }, { status: 400 });
  if (once) await sql`delete from subway_alerts where user_id = ${uid} and once_on is not null and name = ${a.name} and line_id = ${a.lineId} and updn = ${a.updn}`;
  const limit = await subwayLimitError(sql, uid, subwayAlertClass(a.kind, once), null, langOf(req));
  if (limit) return limitResponse(limit);
  if (a.kind === 'last' || a.kind === 'first') {
    const [dup] = await sql`select 1 from subway_alerts where user_id = ${uid} and kind = ${a.kind} and name = ${a.name} and line_id = ${a.lineId} and updn = ${a.updn}`;
    if (dup) return Response.json({ error: errText(req, a.kind === 'last' ? 'err.dupLast' : 'err.dupFirst') }, { status: 400 });
  }
  const [row] = await sql`
    insert into subway_alerts (user_id, name, line_id, updn, heading, kind, threshold, lead_min, days, start_time, end_time, skip_holidays, express_only, once_on)
    values (${uid}, ${a.name}, ${a.lineId}, ${a.updn}, ${a.heading}, ${a.kind}, ${a.threshold}, ${a.leadMin}, ${a.days},
            ${a.startTime}, ${a.endTime}, ${a.skipHolidays}, ${a.expressOnly}, ${once ? day.date : null}::date)
    returning id::text`;
  return Response.json({ id: row.id, endTime: a.endTime }, { status: 201 });
}
