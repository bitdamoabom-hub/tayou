import type { Sql } from 'postgres';
import { alertLimitError, limitPlan, plansOn, regularCount, type AlertClass, type Plan } from './plan.ts';
import { kstNow } from './alert-logic.ts';

/** paid while any Play subscription row is unexpired; until = the latest expiry. */
export async function planOf(sql: Sql, userId: number): Promise<{ plan: Plan; until: string | null }> {
  const [r] = await sql`select max(expires_at) as until from subscriptions where user_id = ${userId} and expires_at > now()`;
  return r?.until ? { plan: 'paid', until: new Date(r.until).toISOString() } : { plan: 'free', until: null };
}

// Routine (출퇴근) alerts have their own count (ROUTINE_SETS) and never count here.
const busRegular = (sql: Sql, userId: number, exceptId: number | null) => sql`
  select count(*)::int as n from alerts where user_id = ${userId} and active and not routine and id is distinct from ${exceptId}
    and kind = 'arrival' and once_on is null`;
const subwayRegular = (sql: Sql, userId: number, exceptId: number | null) => sql`
  select count(*)::int as n from subway_alerts where user_id = ${userId} and active and not routine and id is distinct from ${exceptId}
    and kind = any(${['arrival', 'first']}::text[])`; // 첫차 counts as regular

/** Limit error for turning on one more bus alert of this class, else null. exceptId = the alert being re-enabled. */
export async function busLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null): Promise<string | null> {
  const plan = limitPlan((await planOf(sql, userId)).plan, plansOn());
  if (cls === 'regular') {
    const [[b], [s]] = await Promise.all([busRegular(sql, userId, exceptId), subwayRegular(sql, userId, null)]);
    return alertLimitError(plan, cls, 'bus', regularCount(plan, b.n, b.n + s.n));
  }
  const today = kstNow(new Date()).date;
  const [{ n }] = await sql`
    select count(*)::int as n from alerts where user_id = ${userId} and active and id is distinct from ${exceptId}
      and ${cls === 'last' ? sql`kind = 'last'` : sql`kind = 'arrival' and once_on >= ${today}::date`}`;
  return alertLimitError(plan, cls, 'bus', n);
}

export async function subwayLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null): Promise<string | null> {
  const plan = limitPlan((await planOf(sql, userId)).plan, plansOn());
  if (cls === 'regular') {
    const [[b], [s]] = await Promise.all([busRegular(sql, userId, null), subwayRegular(sql, userId, exceptId)]);
    return alertLimitError(plan, cls, 'subway', regularCount(plan, s.n, b.n + s.n));
  }
  const [{ n }] = await sql`
    select count(*)::int as n from subway_alerts where user_id = ${userId} and active and id is distinct from ${exceptId} and kind = 'last'`;
  return alertLimitError(plan, cls, 'subway', n);
}

/** 400 body for a limit error: upgrade tells the screen to offer the subscription. */
export const limitResponse = (error: string) => Response.json({ error, upgrade: true }, { status: 400 });
