// Free vs paid (monthly subscription in the Android app): how many *active* alerts of each class, per mode (bus / subway).
export type Plan = 'free' | 'paid';
export type AlertClass = 'regular' | 'once' | 'last';
export type AlertMode = 'bus' | 'subway';

/** shortcut: 2~6 not decided yet (2026-11-16), change this one number when it is. */
export const PAID_REGULAR = 6;
export const LIMITS: Record<Plan, Record<AlertClass, number>> = {
  free: { regular: 1, once: 0, last: 0 },
  paid: { regular: PAID_REGULAR, once: 6, last: 1 },
};

/** 출퇴근 루틴 per plan (user ruling 2026-11-18). */
export const ROUTINE_LIMIT: Record<Plan, number> = { free: 2, paid: 6 };

const MODE = { bus: '버스', subway: '지하철' } as const;
const CLASS = { regular: '정기', once: '한 번만', last: '막차' } as const;

/** Error to show when one more active alert of this class doesn't fit, else null. activeCount = the user's active ones now. */
export function alertLimitError(plan: Plan, cls: AlertClass, mode: AlertMode, activeCount: number): string | null {
  const max = LIMITS[plan][cls];
  if (activeCount < max) return null;
  if (plan === 'free') {
    return cls === 'regular'
      ? `무료는 ${MODE[mode]} 정기 알림 1개까지예요. 구독하면 ${PAID_REGULAR}개까지 쓸 수 있어요.`
      : `${CLASS[cls]} 알림은 구독하면 쓸 수 있어요.`;
  }
  return `${CLASS[cls]} 알림은 ${max}개까지 켤 수 있어요.`;
}

export const busAlertClass = (row: { kind: string; once_on: string | null }): AlertClass =>
  row.kind === 'last' ? 'last' : row.once_on ? 'once' : 'regular';

/** 첫차 counts as a regular alert (ruling 2026-11-18: so 막차 and 첫차 can both be on). */
export const subwayAlertClass = (kind: 'arrival' | 'last' | 'first'): AlertClass => (kind === 'last' ? 'last' : 'regular');

/** Launch switch (docs/launch-todo.md §3): off until the Android app ships. Unset = off. A function so the Worker can import this file. */
export const plansOn = () => process.env.NEXT_PUBLIC_PLANS_ON === '1';

/** The plan whose limits apply: while the switch is off nobody can subscribe, so everyone gets the paid limits. */
export const limitPlan = (plan: Plan, on: boolean): Plan => (on ? plan : 'paid');
