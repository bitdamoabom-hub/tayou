// Free vs paid (monthly subscription in the Android app): how many *active* alerts of each class, per mode (bus / subway).
export type Plan = 'free' | 'paid';
export type AlertClass = 'regular' | 'once' | 'last';
export type AlertMode = 'bus' | 'subway';

/** Paid regular (기본) alerts, bus + subway together; routine alerts don't count (user ruling 2026-11-18). */
export const PAID_REGULAR = 6; // 4 → 6 on 2026-11-24 (user)
export const LIMITS: Record<Plan, Record<AlertClass, number>> = {
  free: { regular: 1, once: 0, last: 0 },
  paid: { regular: PAID_REGULAR, once: 6, last: 1 },
};

/** Commute sets (출근 + 퇴근, each leg with its own alert): subscribers only, also before the launch switch (user ruling 2026-11-24). Spec: 2026-11-18-routine-alerts-design.md */
export const ROUTINE_SETS: Record<Plan, number> = { free: 0, paid: 4 }; // paid 2 → 4 on 2026-11-23 (db/035)

/** The active regular alerts a limit is checked against: paid counts bus + subway together, free each mode on its own. */
export const regularCount = (plan: Plan, modeCount: number, totalCount: number) => (plan === 'paid' ? totalCount : modeCount);

const MODE = { bus: '버스', subway: '지하철' } as const;
const CLASS = { regular: '정기', once: '한 번만', last: '막차' } as const;

/** Error to show when one more active alert of this class doesn't fit, else null. activeCount = the user's active ones now. */
export function alertLimitError(plan: Plan, cls: AlertClass, mode: AlertMode, activeCount: number): string | null {
  const max = LIMITS[plan][cls];
  if (activeCount < max) return null;
  if (plan === 'free') {
    return cls === 'regular'
      ? `무료는 ${MODE[mode]} 정기 알림 1개까지예요. 구독하면 버스·지하철 합쳐서 ${PAID_REGULAR}개까지 쓸 수 있어요.`
      : `${CLASS[cls]} 알림은 구독하면 쓸 수 있어요.`;
  }
  return cls === 'regular' ? `기본 알림은 버스·지하철 합쳐서 ${max}개까지 켤 수 있어요.` : `${CLASS[cls]} 알림은 ${max}개까지 켤 수 있어요.`;
}

export const busAlertClass = (row: { kind: string; once_on: string | null }): AlertClass =>
  row.kind === 'last' ? 'last' : row.once_on ? 'once' : 'regular';

/** 첫차 counts as a regular alert (ruling 2026-11-18: so 막차 and 첫차 can both be on). */
export const subwayAlertClass = (kind: 'arrival' | 'last' | 'first'): AlertClass => (kind === 'last' ? 'last' : 'regular');

/** Launch switch (docs/PROJECT_SUMMARY.md 8-3): off until the Android app ships. Unset = off. A function so the Worker can import this file. */
export const plansOn = () => process.env.NEXT_PUBLIC_PLANS_ON === '1';

/** The plan whose limits apply: while the switch is off nobody can subscribe, so everyone gets the paid limits. */
export const limitPlan = (plan: Plan, on: boolean): Plan => (on ? plan : 'paid');
