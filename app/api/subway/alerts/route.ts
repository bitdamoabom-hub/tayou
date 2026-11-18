import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseSubwayAlertInput } from '@/lib/subway-alert-input.ts';
import { subwayAlertClass } from '@/lib/plan.ts';
import { subwayLimitError, limitResponse } from '@/lib/subscription.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const alerts = await getSql()`
    select id::text, name, line_id, updn, heading, kind, threshold, lead_min, days,
           to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time,
           active, last_notified_on::text, skip_holidays, express_only, routine
    from subway_alerts where user_id = ${uid} order by kind, start_time nulls first, id`;
  return Response.json({ alerts });
}

export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const parsed = parseSubwayAlertInput(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const a = parsed.value;
  const sql = getSql();
  const limit = await subwayLimitError(sql, uid, subwayAlertClass(a.kind));
  if (limit) return limitResponse(limit);
  const [st] = await sql`select 1 from subway_stations where name = ${a.name}`;
  if (!st) return Response.json({ error: '역을 찾을 수 없어요.' }, { status: 400 });
  if (a.kind === 'last' || a.kind === 'first') {
    const [dup] = await sql`select 1 from subway_alerts where user_id = ${uid} and kind = ${a.kind} and name = ${a.name} and line_id = ${a.lineId} and updn = ${a.updn}`;
    if (dup) return Response.json({ error: `이미 ${a.kind === 'last' ? '막차' : '첫차'} 알림이 있어요.` }, { status: 400 });
  }
  const [row] = await sql`
    insert into subway_alerts (user_id, name, line_id, updn, heading, kind, threshold, lead_min, days, start_time, end_time, skip_holidays, express_only)
    values (${uid}, ${a.name}, ${a.lineId}, ${a.updn}, ${a.heading}, ${a.kind}, ${a.threshold}, ${a.leadMin}, ${a.days},
            ${a.startTime}, ${a.endTime}, ${a.skipHolidays}, ${a.expressOnly})
    returning id::text`;
  return Response.json({ id: row.id }, { status: 201 });
}
