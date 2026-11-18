import type { Sql } from 'postgres';
import { alertLimitError, limitPlan, plansOn, type AlertClass, type Plan } from './plan.ts';
import { kstNow } from './alert-logic.ts';

/** paid while any Play subscription row is unexpired; until = the latest expiry. */
export async function planOf(sql: Sql, userId: number): Promise<{ plan: Plan; until: string | null }> {
  const [r] = await sql`select max(expires_at) as until from subscriptions where user_id = ${userId} and expires_at > now()`;
  return r?.until ? { plan: 'paid', until: new Date(r.until).toISOString() } : { plan: 'free', until: null };
}

/** Limit error for turning on one more bus alert of this class, else null. exceptId = the alert being re-enabled. */
export async function busLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null): Promise<string | null> {
  const today = kstNow(new Date()).date;
  const [{ n }] = await sql`
    select count(*)::int as n from alerts where user_id = ${userId} and active and id is distinct from ${exceptId}
      and ${cls === 'last' ? sql`kind = 'last'` : cls === 'once' ? sql`kind = 'arrival' and once_on >= ${today}::date` : sql`kind = 'arrival' and once_on is null`}`;
  return alertLimitError(limitPlan((await planOf(sql, userId)).plan, plansOn()), cls, 'bus', n);
}

export async function subwayLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null): Promise<string | null> {
  const [{ n }] = await sql`
    select count(*)::int as n from subway_alerts where user_id = ${userId} and active and id is distinct from ${exceptId}
      and kind = any(${cls === 'last' ? ['last'] : ['arrival', 'first']}::text[])`; // 첫차 counts as regular
  return alertLimitError(limitPlan((await planOf(sql, userId)).plan, plansOn()), cls, 'subway', n);
}

/** 400 body for a limit error: upgrade tells the screen to offer the subscription. */
export const limitResponse = (error: string) => Response.json({ error, upgrade: true }, { status: 400 });
