import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseAlertInput } from '@/lib/alert-input.ts';

const MAX_ALERTS_PER_USER = 10; // keeps the daily API quota predictable

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const alerts = await getSql()`
    select id, region, station_id::text, station_name, route_id::text, route_name, threshold, days,
           to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time,
           active, last_notified_on::text
    from alerts where user_id = ${uid} order by start_time, id`;
  return Response.json({ alerts });
}

export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const parsed = parseAlertInput(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const a = parsed.value;
  const sql = getSql();
  const [{ n }] = await sql`select count(*)::int as n from alerts where user_id = ${uid}`;
  if (n >= MAX_ALERTS_PER_USER) return Response.json({ error: `알림은 최대 ${MAX_ALERTS_PER_USER}개까지 만들 수 있어요.` }, { status: 400 });
  const [station] = await sql`select 1 from stations where region = ${a.region} and id = ${a.stationId}`;
  if (!station) return Response.json({ error: '정류장을 찾을 수 없어요.' }, { status: 400 });
  const [row] = await sql`
    insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time)
    values (${uid}, ${a.region}, ${a.stationId}, ${a.stationName}, ${a.routeId}, ${a.routeName}, ${a.staOrder}, ${a.threshold}, ${a.days}, ${a.startTime}, ${a.endTime})
    returning id`;
  return Response.json({ id: row.id }, { status: 201 });
}
