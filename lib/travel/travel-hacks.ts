// Practical, verified Korea traveler hacks & live fare-math helpers (zero-API, offline-first).
import type { TerminalId } from './geo-zone.ts';
import { DAY_ROUTES } from './icn-data.ts';

export const PRELOADED_TMONEY_PRICE_KRW = 15_000;
export const PRELOADED_TMONEY_CREDIT_KRW = 10_000;

export type RoundtripBudget = {
  terminal: TerminalId;
  oneWayKrw: number;
  roundTripKrw: number;
  creditKrw: number;
  fitsInPreloaded: boolean;
  surplusKrw: number;
  shortfallKrw: number;
  recommendedTopUpKrw: number;
};

/** Exact round-trip AREX All-Stop math for the B1 ₩15,000 preloaded T-money card (₩10,000 fare credit). */
export function roundtripArexBudget(terminal: TerminalId): RoundtripBudget {
  const oneWayKrw = DAY_ROUTES.allstop.fareKrw[terminal];
  const roundTripKrw = oneWayKrw * 2;
  const creditKrw = PRELOADED_TMONEY_CREDIT_KRW;
  const fitsInPreloaded = roundTripKrw <= creditKrw;
  const surplusKrw = Math.max(0, creditKrw - roundTripKrw);
  const shortfallKrw = Math.max(0, roundTripKrw - creditKrw);
  const recommendedTopUpKrw = shortfallKrw > 0 ? Math.ceil(shortfallKrw / 1000) * 1000 : 0;
  return {
    terminal,
    oneWayKrw,
    roundTripKrw,
    creditKrw,
    fitsInPreloaded,
    surplusKrw,
    shortfallKrw,
    recommendedTopUpKrw,
  };
}

export type ExpressBreakEven = {
  allstopBetter: boolean;
  savedKrw: number;
  expressTotalMin: number;
  allstopTotalMin: number;
  /** Positive means All-Stop is slower by N min; <= 0 means All-Stop actually arrives earlier or tied! */
  extraMinForAllStop: number;
};

/** Live break-even check: when Express wait is long, All-Stop saves ~₩8k and arrives about the same time or faster. */
export function compareExpressVsAllStop(
  terminal: TerminalId,
  expressWaitMin: number | null,
  allstopWaitMin: number | null,
): ExpressBreakEven | null {
  if (expressWaitMin === null || allstopWaitMin === null) return null;
  if (!Number.isFinite(expressWaitMin) || !Number.isFinite(allstopWaitMin)) return null;
  if (expressWaitMin < 0 || allstopWaitMin < 0) return null;

  const expressTotalMin = expressWaitMin + DAY_ROUTES.express.durationMin[terminal];
  const allstopTotalMin = allstopWaitMin + DAY_ROUTES.allstop.durationMin[terminal];
  const savedKrw = DAY_ROUTES.express.fareKrw[terminal] - DAY_ROUTES.allstop.fareKrw[terminal];
  const extraMinForAllStop = allstopTotalMin - expressTotalMin;
  // Recommend All-Stop if Express wait is >= 15m AND All-Stop arrives within 6m of Express (or faster!)
  const allstopBetter = expressWaitMin >= 15 && extraMinForAllStop <= 6;
  return { allstopBetter, savedKrw, expressTotalMin, allstopTotalMin, extraMinForAllStop };
}

export type TravelHackId =
  | 'roundtrip'
  | 'climate_return'
  | 'express_math'
  | 'bus_tag'
  | 'cash_min'
  | 'seoul_b7'
  | 'reboard15';

export type HackTone = 'teal' | 'green' | 'amber' | 'blue' | 'purple';

export type TravelHackMeta = {
  id: TravelHackId;
  icon: string;
  tone: HackTone;
  action?: 'card_map' | 'card_cmp' | 'allstop' | 'seoul';
};

export const TRAVEL_HACKS: readonly TravelHackMeta[] = [
  { id: 'roundtrip', icon: '🎟️', tone: 'teal', action: 'card_map' },
  { id: 'climate_return', icon: '♻️', tone: 'green', action: 'card_cmp' },
  { id: 'express_math', icon: '⚡', tone: 'amber', action: 'allstop' },
  { id: 'bus_tag', icon: '🚌', tone: 'blue' },
  { id: 'cash_min', icon: '💳', tone: 'teal' },
  { id: 'seoul_b7', icon: '🛗', tone: 'purple', action: 'seoul' },
  { id: 'reboard15', icon: '🚇', tone: 'blue' },
];

const ORDER_BY_CTX: Record<'airport' | 'city' | 'kit', readonly TravelHackId[]> = {
  airport: ['roundtrip', 'climate_return', 'express_math', 'bus_tag', 'cash_min', 'seoul_b7', 'reboard15'],
  city: ['bus_tag', 'climate_return', 'reboard15', 'cash_min', 'seoul_b7', 'roundtrip'],
  kit: ['roundtrip', 'climate_return', 'bus_tag', 'express_math', 'cash_min', 'seoul_b7', 'reboard15'],
};

export function hacksForContext(ctx: 'airport' | 'city' | 'kit'): TravelHackMeta[] {
  const byId = new Map(TRAVEL_HACKS.map(h => [h.id, h]));
  return ORDER_BY_CTX[ctx].map(id => byId.get(id)!).filter(Boolean);
}
