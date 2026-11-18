import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseRoutineInput } from '@/lib/routine-input.ts';
import { overlaps } from '@/lib/routine.ts';
import { ROUTINE_LIMIT, limitPlan, plansOn } from '@/lib/plan.ts';
import { planOf, limitResponse } from '@/lib/subscription.ts';
import type { Sql } from 'postgres';

const login = () => Response.json({ error: 'login' }, { status: 401 });
const maxFor = async (sql: Sql, uid: number) => ROUTINE_LIMIT[limitPlan((await planOf(sql, uid)).plan, plansOn())];

const select = (sql: Sql, uid: number, max: number) => sql`
  select id::text, label, days, to_char(start_time, 'HH24:MI') as "startTime", to_char(end_time, 'HH24:MI') as "endTime",
         skip_holidays as "skipHolidays", kind, target
  from routines where user_id = ${uid} order by id limit ${max}`;

// GET: my routines. After a subscription ends only the oldest ones within the free count apply (the rest stay saved).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  return Response.json({ routines: await select(sql, uid, await maxFor(sql, uid)) });
}

// POST { label, days, startTime, endTime, skipHolidays?, kind, target }
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseRoutineInput(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const r = parsed.value;
  return getSql().begin(async sql => {
    await sql`select pg_advisory_xact_lock(hashtext(${'routine:' + uid}))`; // one add at a time per user, so the count holds
    const max = await maxFor(sql as unknown as Sql, uid);
    const mine = await select(sql as unknown as Sql, uid, 100);
    if (mine.length >= max) return limitResponse(max === ROUTINE_LIMIT.free ? `무료는 루틴 ${max}개까지예요. 구독하면 ${ROUTINE_LIMIT.paid}개까지 쓸 수 있어요.` : `루틴은 ${max}개까지예요.`);
    const clash = mine.find(m => overlaps(m as any, r));
    if (clash) return Response.json({ error: `'${clash.label}' 루틴과 시간이 겹쳐요.` }, { status: 400 });
    const [row] = await sql`insert into routines (user_id, label, days, start_time, end_time, skip_holidays, kind, target)
      values (${uid}, ${r.label}, ${r.days}, ${r.startTime}, ${r.endTime}, ${r.skipHolidays}, ${r.kind}, ${r.target}) returning id::text`;
    return Response.json({ id: row.id }, { status: 201 });
  });
}
