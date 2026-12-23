import type { Sql } from 'postgres';
import { alertLimitError, LIMITS, plansOn, RIDES_PER_DAY, type AlertClass, type Plan } from './plan.ts';
import { kstNow } from './alert-logic.ts';
import { serviceDay } from './subway-tt.ts';
import { t, type Lang } from './i18n/index.ts';

/** paid while any Play subscription row is unexpired; until = the latest expiry. */
export async function planOf(sql: Sql, userId: number): Promise<{ plan: Plan; until: string | null }> {
  const [r] = await sql`select max(expires_at) as until from subscriptions where user_id = ${userId} and expires_at > now()`;
  return r?.until ? { plan: 'paid', until: new Date(r.until).toISOString() } : { plan: 'free', until: null };
}

// Routine (출퇴근) alerts have their own count (ROUTINE_SETS) and never count here. A one-off whose window has passed no longer counts.
// except: the alert being re-enabled (left out of its own count).
async function alertCounts(sql: Sql, userId: number, except: { bus?: number | null; subway?: number | null } = {}) {
  const at = new Date(), now = kstNow(at), night = serviceDay(at).date, bus = except.bus ?? null, sub = except.subway ?? null;
  const [c] = await sql`select
    ((select count(*) from alerts where user_id = ${userId} and active and not routine and id is distinct from ${bus} and kind = 'arrival' and once_on is null)
      + (select count(*) from subway_alerts where user_id = ${userId} and active and not routine and id is distinct from ${sub}
         and once_on is null and kind = any(${['arrival', 'first']}::text[])))::int as regular,
    ((select count(*) from alerts where user_id = ${userId} and active and id is distinct from ${bus} and kind = 'arrival'
      and (once_on > ${now.date}::date or (once_on = ${now.date}::date and end_time > ${now.time}::time)))
      + (select count(*) from subway_alerts where user_id = ${userId} and active and id is distinct from ${sub} and once_on = ${night}::date
         and end_time > ${now.time}::time and (end_time < '04:00') = (${now.time}::time < '04:00')))::int as once, -- a service day spans midnight
    (select count(*) from alerts where user_id = ${userId} and active and id is distinct from ${bus} and kind = 'last')::int as "busLast",
    (select count(*) from subway_alerts where user_id = ${userId} and active and id is distinct from ${sub} and kind = 'last')::int as "subwayLast"`;
  return c as { regular: number; once: number; busLast: number; subwayLast: number }; // 첫차 counts as regular
}

/** Limit error for turning on one more bus alert of this class, else null. exceptId = the alert being re-enabled. */
export async function busLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null, lang: Lang = 'ko'): Promise<string | null> {
  const [{ plan }, c] = await Promise.all([planOf(sql, userId), alertCounts(sql, userId, { bus: exceptId })]);
  return alertLimitError(plan, cls, cls === 'regular' ? c.regular : cls === 'once' ? c.once : c.busLast, lang);
}

export async function subwayLimitError(sql: Sql, userId: number, cls: AlertClass, exceptId: number | null = null, lang: Lang = 'ko'): Promise<string | null> {
  const [{ plan }, c] = await Promise.all([planOf(sql, userId), alertCounts(sql, userId, { subway: exceptId })]);
  return alertLimitError(plan, cls, cls === 'regular' ? c.regular : cls === 'once' ? c.once : c.subwayLast, lang);
}

/** How many more of each the user can turn on now (the 알림 받기 sheet shows "N개 남음"). */
export type AlertsLeft = { regular: number; once: number; busLast: number; subwayLast: number };
export async function alertsLeft(sql: Sql, userId: number, plan: Plan): Promise<AlertsLeft> {
  const c = await alertCounts(sql, userId), l = LIMITS[plan], left = (max: number, n: number) => Math.max(0, max - n);
  return { regular: left(l.regular, c.regular), once: left(l.once, c.once), busLast: left(l.last, c.busLast), subwayLast: left(l.last, c.subwayLast) };
}

/** 탔어요: counts one more start today, or returns the limit error (nothing counted). Replacing the ride I'm on is free. */
export async function takeRide(sql: Sql, userId: number, lang: Lang = 'ko'): Promise<string | null> {
  const max = RIDES_PER_DAY[(await planOf(sql, userId)).plan];
  if (max === Infinity) return null;
  const [{ on }] = await sql`select exists (select 1 from bus_rides where user_id = ${userId} and expires_at > now())
    or exists (select 1 from subway_rides where user_id = ${userId} and expires_at > now()) as on`;
  if (on) return null;
  const today = kstNow(new Date()).date;
  const [ok] = await sql`
    update users set rides_n = case when rides_on = ${today}::date then rides_n + 1 else 1 end, rides_on = ${today}::date
    where id = ${userId} and (rides_on is distinct from ${today}::date or rides_n < ${max}) returning rides_n`;
  return ok ? null : t(lang, 'err.rideLimit', { n: max }) + (plansOn() ? t(lang, 'err.subHint') : '');
}

/** 400 body for a limit error: upgrade tells the screen to offer the subscription. */
export const limitResponse = (error: string) => Response.json({ error, upgrade: true }, { status: 400 });
