import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { ROUTINE_SETS, limitPlan, plansOn } from '@/lib/plan.ts';
import { planOf } from '@/lib/subscription.ts';

// GET: the legs of my commute sets (made at app/api/routines/sets), for the home card. None after a subscription ends.
export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const max = ROUTINE_SETS[limitPlan((await planOf(sql, uid)).plan, plansOn())] * 2;
  const routines = await sql`
    select id::text, label, days, to_char(start_time, 'HH24:MI') as "startTime", to_char(end_time, 'HH24:MI') as "endTime",
           skip_holidays as "skipHolidays", kind, target, paused_on::text as "pausedOn", transfer
    from routines where user_id = ${uid} and set_no is not null order by id limit ${max}`;
  return Response.json({ routines });
}
