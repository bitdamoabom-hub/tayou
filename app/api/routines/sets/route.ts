// 출퇴근 루틴 세트 (subscribers, behind the launch switch). A set = 출근 + optional 퇴근; each leg = a routines row + its own alert.
// Spec: docs/superpowers/specs/2026-11-18-routine-alerts-design.md
import type { Sql } from 'postgres';
import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { legTarget, legWindow, parseRoutineSet, type Leg } from '@/lib/routine-set.ts';
import { overlaps } from '@/lib/routine.ts';
import { ROUTINE_SETS, limitPlan, plansOn } from '@/lib/plan.ts';
import { planOf, limitResponse } from '@/lib/subscription.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });
const LABEL = { go: '출근', back: '퇴근' } as const;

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
           a.route_id::text as "routeId", a.route_name as "routeName", s.line_id as "lineId", s.updn, s.heading
    from routines r left join alerts a on a.id = r.alert_id left join subway_alerts s on s.id = r.subway_alert_id
    where r.user_id = ${uid} and r.set_no is not null and r.set_no <= ${max} order by r.set_no, r.leg desc`; // 'go' before 'back'
  return Response.json({ legs, max });
}

async function insertAlert(sql: Sql, uid: number, l: Leg): Promise<{ bus: number | null; subway: number | null }> {
  if (l.kind === 'bus') {
    const a = l.alert;
    const [row] = await sql`
      insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time,
                          lead_min, min_seats, skip_holidays, kind, routine)
      values (${uid}, ${a.region}, ${a.stationId}, ${a.stationName}, ${a.routeId}, ${a.routeName}, ${a.staOrder}, ${a.threshold}, ${a.days},
              ${a.startTime}, ${a.endTime}, ${a.leadMin}, null, ${a.skipHolidays}, 'arrival', true)
      returning id`;
    return { bus: row.id, subway: null };
  }
  const a = l.alert;
  const [row] = await sql`
    insert into subway_alerts (user_id, name, line_id, updn, heading, kind, threshold, lead_min, days, start_time, end_time, skip_holidays, express_only, routine)
    values (${uid}, ${a.name}, ${a.lineId}, ${a.updn}, ${a.heading}, 'arrival', null, ${a.leadMin}, ${a.days}, ${a.startTime}, ${a.endTime},
            ${a.skipHolidays}, false, true)
    returning id`;
  return { bus: null, subway: row.id };
}

// POST { go: { kind, alert }, back?: { kind, alert } }: a new set with its alerts, all or nothing.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseRoutineSet(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { go, back } = parsed.value;
  return getSql().begin(async tx => {
    const sql = tx as unknown as Sql;
    await sql`select pg_advisory_xact_lock(hashtext(${'routine:' + uid}))`; // one change at a time per user, so the count holds
    const max = ROUTINE_SETS[(await planOf(sql, uid)).plan];
    if (!max) return limitResponse('출퇴근 루틴은 구독하면 쓸 수 있어요.');
    const used = (await sql`select distinct set_no from routines where user_id = ${uid} and set_no is not null`).map(r => r.set_no as number);
    const setNo = [1, 2].slice(0, max).find(n => !used.includes(n));
    if (!setNo) return limitResponse(`출퇴근 루틴은 ${max}세트까지예요.`);
    const others = await sql`select label, days, to_char(start_time, 'HH24:MI') as "startTime", to_char(end_time, 'HH24:MI') as "endTime"
      from routines where user_id = ${uid}`;
    for (const l of [go, back]) {
      const clash = l && others.find(o => overlaps(o as any, legWindow(l)));
      if (clash) return Response.json({ error: `'${clash.label}' 루틴과 시간이 겹쳐요.` }, { status: 400 });
    }
    for (const [leg, l] of [['go', go], ['back', back]] as const) {
      if (!l) continue;
      if (l.kind === 'bus' && !(await sql`select 1 from stations where region = ${l.alert.region} and id = ${l.alert.stationId}`).length)
        throw Object.assign(new Error('station'), { reply: '정류장을 찾을 수 없어요.' });
      if (l.kind === 'subway' && !(await sql`select 1 from subway_stations where name = ${l.alert.name}`).length)
        throw Object.assign(new Error('station'), { reply: '역을 찾을 수 없어요.' });
      const ids = await insertAlert(sql, uid, l);
      const w = legWindow(l);
      await sql`insert into routines (user_id, label, days, start_time, end_time, skip_holidays, kind, target, set_no, leg, alert_id, subway_alert_id)
        values (${uid}, ${LABEL[leg]}, ${w.days}, ${w.startTime}, ${w.endTime}, ${l.alert.skipHolidays}, ${l.kind}, ${legTarget(l)},
                ${setNo}, ${leg}, ${ids.bus}, ${ids.subway})`;
    }
    return Response.json({ setNo }, { status: 201 });
  }).catch((e: { reply?: string }) => {
    if (e?.reply) return Response.json({ error: e.reply }, { status: 400 }); // thrown to roll back the alerts already inserted
    throw e;
  });
}
