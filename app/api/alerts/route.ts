import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseAlertInput } from '@/lib/alert-input.ts';
import { kstNow, onceWindow } from '@/lib/alert-logic.ts';

const MAX_ALERTS_PER_USER = 10; // keeps the daily API quota predictable

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  await sql`delete from alerts where user_id = ${uid} and once_on < ${kstNow(new Date()).date}::date`; // one-offs from past days
  const alerts = await sql`
    select id, region, station_id::text, station_name, route_id::text, route_name, threshold, days,
           to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time,
           active, last_notified_on::text, once_on::text, lead_min, min_seats, skip_holidays, kind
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
    if (!w) return Response.json({ error: '자정 직전에는 만들 수 없어요. 잠시 후 다시 시도해 주세요.' }, { status: 400 });
    body = { ...body, ...w };
  }
  const parsed = parseAlertInput(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const a = parsed.value;
  const sql = getSql();
  // A new one-off for the same bus replaces the old one; past one-offs don't count toward the limit.
  if (once) await sql`delete from alerts where user_id = ${uid} and once_on is not null and region = ${a.region} and station_id = ${a.stationId} and route_id = ${a.routeId}`;
  const [{ n }] = await sql`select count(*)::int as n from alerts where user_id = ${uid} and (once_on is null or once_on >= ${now.date}::date)`;
  if (n >= MAX_ALERTS_PER_USER) return Response.json({ error: `알림은 최대 ${MAX_ALERTS_PER_USER}개까지 만들 수 있어요.` }, { status: 400 });
  const [station] = await sql`select 1 from stations where region = ${a.region} and id = ${a.stationId}`;
  if (!station) return Response.json({ error: '정류장을 찾을 수 없어요.' }, { status: 400 });
  const [row] = await sql`
    insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time, once_on,
                        lead_min, min_seats, skip_holidays, kind)
    values (${uid}, ${a.region}, ${a.stationId}, ${a.stationName}, ${a.routeId}, ${a.routeName}, ${a.staOrder}, ${a.threshold}, ${a.days},
            ${a.startTime}, ${a.endTime}, ${once ? now.date : null}::date, ${a.leadMin}, ${a.minSeats}, ${a.skipHolidays}, ${a.kind})
    returning id`;
  return Response.json({ id: row.id, endTime: a.endTime }, { status: 201 });
}
