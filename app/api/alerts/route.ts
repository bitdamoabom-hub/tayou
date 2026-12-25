import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseAlertInput } from '@/lib/alert-input.ts';
import { kstNow, onceWindow } from '@/lib/alert-logic.ts';
import { busAlertClass } from '@/lib/plan.ts';
import { busLimitError, limitResponse } from '@/lib/subscription.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  await sql`delete from alerts where user_id = ${uid} and once_on < ${kstNow(new Date()).date}::date`; // one-offs from past days
  const alerts = await sql`
    select id, region, station_id::text, station_name, route_id::text, route_name, sta_order, threshold, days,
           to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time,
           active, last_notified_on::text, once_on::text, lead_min, min_seats, skip_holidays, kind, routine, coalesce(also_routes, '[]'::jsonb) as also_routes
    from alerts where user_id = ${uid} order by once_on nulls last, start_time, id`;
  return Response.json({ alerts });
}

// Body: the alert form, or { once: true, ...station/route/threshold } for "다음 버스 한 번만" (server sets today's window).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  let body = await req.json().catch(() => null);
  const now = kstNow(new Date());
  const once = body?.once === true;
  if (once) {
    const w = onceWindow(now);
    if (!w) return Response.json({ error: errText(req, 'err.midnight') }, { status: 400 });
    body = { ...body, ...w };
  }
  const parsed = parseAlertInput(body, langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const a = parsed.value;
  const sql = getSql();
  // A new one-off for the same bus replaces the old one; past one-offs don't count toward the limit.
  if (once) await sql`delete from alerts where user_id = ${uid} and once_on is not null and region = ${a.region} and station_id = ${a.stationId} and route_id = ${a.routeId}`;
  const limit = await busLimitError(sql, uid, busAlertClass({ kind: a.kind, once_on: once ? now.date : null }), null, langOf(req));
  if (limit) return limitResponse(limit);
  const [station] = await sql`select 1 from stations where region = ${a.region} and id = ${a.stationId}`;
  if (!station) return Response.json({ error: errText(req, 'err.noStop') }, { status: 400 });
  const [row] = await sql`
    insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time, once_on,
                        lead_min, min_seats, skip_holidays, kind)
    values (${uid}, ${a.region}, ${a.stationId}, ${a.stationName}, ${a.routeId}, ${a.routeName}, ${a.staOrder}, ${a.threshold}, ${a.days},
            ${a.startTime}, ${a.endTime}, ${once ? now.date : null}::date, ${a.leadMin}, ${a.minSeats}, ${a.skipHolidays}, ${a.kind})
    returning id`;
  return Response.json({ id: row.id, endTime: a.endTime }, { status: 201 });
}
