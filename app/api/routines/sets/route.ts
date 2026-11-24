// 출퇴근 루틴 세트 (subscribers, behind the launch switch). A set = 출근 + optional 퇴근; each leg = a routines row + its own alert.
// Spec: docs/superpowers/specs/2026-11-18-routine-alerts-design.md
import type { Sql } from 'postgres';
import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseRoutineSet } from '@/lib/routine-set.ts';
import { insertSet, replyRejected } from '@/lib/routine-save.ts';
import { ROUTINE_SETS, limitPlan, plansOn } from '@/lib/plan.ts';
import { planOf, limitResponse } from '@/lib/subscription.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });

// GET: my legs with what their alert watches. After a subscription ends nothing is returned (the rows stay saved).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const max = ROUTINE_SETS[limitPlan((await planOf(sql, uid)).plan, plansOn())];
  const legs = await sql`
    select r.id::text, r.set_no as "setNo", r.leg, r.label, r.days, to_char(r.start_time, 'HH24:MI') as "startTime",
           to_char(r.end_time, 'HH24:MI') as "endTime", r.skip_holidays as "skipHolidays", r.kind, r.target, r.paused_on::text as "pausedOn",
           coalesce(a.lead_min, s.lead_min) as "walkMin", a.region, a.station_id::text as "stationId", a.station_name as "stationName",
           a.route_id::text as "routeId", a.route_name as "routeName", a.sta_order as "staOrder", coalesce(a.also_routes, '[]'::jsonb) as "alsoRoutes", s.line_id as "lineId", s.updn, s.heading, r.transfer, r.dest
    from routines r left join alerts a on a.id = r.alert_id left join subway_alerts s on s.id = r.subway_alert_id
    where r.user_id = ${uid} and r.set_no is not null and r.set_no <= ${max} order by r.set_no, r.leg desc`; // 'go' before 'back'
  return Response.json({ legs, max });
}

// POST { go: { kind, alert }, back?: { kind, alert } }: a new set with its alerts, all or nothing.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseRoutineSet(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  return getSql().begin(async tx => {
    const sql = tx as unknown as Sql;
    await sql`select pg_advisory_xact_lock(hashtext(${'routine:' + uid}))`; // one change at a time per user, so the count holds
    const max = ROUTINE_SETS[(await planOf(sql, uid)).plan];
    if (!max) return limitResponse('출퇴근 루틴은 구독하면 쓸 수 있어요.');
    const used = (await sql`select distinct set_no from routines where user_id = ${uid} and set_no is not null`).map(r => r.set_no as number);
    const setNo = Array.from({ length: max }, (_, i) => i + 1).find(n => !used.includes(n));
    if (!setNo) return limitResponse(`출퇴근 루틴은 ${max}세트까지예요.`);
    await insertSet(sql, uid, setNo, parsed.value);
    return Response.json({ setNo }, { status: 201 });
  }).catch(replyRejected); // thrown to roll back the alerts already inserted
}
