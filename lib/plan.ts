// Free vs paid (monthly subscription in the Android app): how many *active* alerts of each class, per mode (bus / subway).
import { t, type Lang } from './i18n/index.ts';
export type Plan = 'free' | 'paid';
export type AlertClass = 'regular' | 'once' | 'last';
export type AlertMode = 'bus' | 'subway';

/** Paid regular (기본) alerts, bus + subway together; routine alerts don't count (user ruling 2026-11-18). */
export const PAID_REGULAR = 6; // 4 → 6 on 2026-11-24 (user)
/** Free = logged in, no subscription. Applies now, switch or not (user ruling 2026-11-26, open-beta allowance; tighten when usage grows). */
export const LIMITS: Record<Plan, Record<AlertClass, number>> = {
  free: { regular: 1, once: 2, last: 1 },
  paid: { regular: PAID_REGULAR, once: 6, last: 1 },
};

/** Commute sets (출근 + 퇴근, each leg with its own alert). Free 0 → 1 on 2026-11-26 (user). Spec: 2026-11-18-routine-alerts-design.md */
export const ROUTINE_SETS: Record<Plan, number> = { free: 1, paid: 4 }; // paid 2 → 4 on 2026-11-23 (db/035)

/** Saved stops / stations, each list on its own (bus, subway). Free 4 since 2026-11-26 (user); saved ones over the limit stay. */
export const FAVORITES: Record<Plan, number> = { free: 4, paid: 8 };

/** 탔어요 starts per KST day (bus + subway together); replacing the ride I'm on doesn't count. 2026-11-26 (user). */
export const RIDES_PER_DAY: Record<Plan, number> = { free: 2, paid: Infinity };

const CLASS_KEY = { regular: 'err.limitRegular', once: 'err.limitOnce', last: 'err.limitLast' } as const;

/** Error to show when one more active alert of this class doesn't fit, else null. activeCount = the user's active ones now
 *  (regular: bus + subway together). The subscribe hint only once there is something to subscribe to. */
export function alertLimitError(plan: Plan, cls: AlertClass, activeCount: number, lang: Lang = 'ko'): string | null {
  const max = LIMITS[plan][cls];
  if (activeCount < max) return null;
  const hint = plan === 'free' && plansOn() ? t(lang, 'err.subHint') : '';
  return t(lang, CLASS_KEY[cls], { n: max }) + hint;
}

export const busAlertClass = (row: { kind: string; once_on: string | null }): AlertClass =>
  row.kind === 'last' ? 'last' : row.once_on ? 'once' : 'regular';

/** 첫차 counts as a regular alert (ruling 2026-11-18: so 막차 and 첫차 can both be on). */
export const subwayAlertClass = (kind: 'arrival' | 'last' | 'first', once = false): AlertClass => (kind === 'last' ? 'last' : once ? 'once' : 'regular');

/** Launch switch (docs/PROJECT_SUMMARY.md 8-3): off until the Android app ships. Unset = off. A function so the Worker can import this file. */
export const plansOn = () => process.env.NEXT_PUBLIC_PLANS_ON === '1';

/** Paid-only extras (the Worker's 놓쳤어요 button): everyone gets them while the switch is off. Limits use the real plan (2026-11-26). */
export const limitPlan = (plan: Plan, on: boolean): Plan => (on ? plan : 'paid');
