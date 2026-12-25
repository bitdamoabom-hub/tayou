import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { ROUTINE_SETS } from '@/lib/plan.ts';
import { planOf } from '@/lib/subscription.ts';

// GET: the legs of my commute sets (made at app/api/routines/sets), for the home card and 탔어요 (the first ride: routeId, or lineId + updn).
// Free accounts get set 1 (lib/plan.ts ROUTINE_SETS); after a subscription ends the sets past that are left out.
export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const max = ROUTINE_SETS[(await planOf(sql, uid)).plan] * 2;
  const routines = await sql`
    select r.id::text, r.label, r.days, to_char(r.start_time, 'HH24:MI') as "startTime", to_char(r.end_time, 'HH24:MI') as "endTime",
           r.skip_holidays as "skipHolidays", r.kind, r.target, r.paused_on::text as "pausedOn", r.transfer, r.dest,
           a.route_id::text as "routeId", a.sta_order as "staOrder", coalesce(a.also_routes, '[]'::jsonb) as "alsoRoutes", s.line_id as "lineId", s.updn
    from routines r left join alerts a on a.id = r.alert_id left join subway_alerts s on s.id = r.subway_alert_id
    where r.user_id = ${uid} and r.set_no is not null order by r.id limit ${max}`;
  return Response.json({ routines });
}
