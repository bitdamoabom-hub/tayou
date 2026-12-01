// 10-second Korea transit card recommender (Climate Card tourist pass vs T-money vs WOWPASS).
// Fares verified against 2025/2026 Seoul Metro & Climate Card official rates:
//   - Seoul subway T-money adult base fare: KRW 1,550 (bus 1,500; we use 1,550 avg per ride)
//   - Incheon Airport Railroad (AREX) all-stop T1 ↔ Seoul Station: KRW 4,450
//   - Climate Card short-term tourist pass: 1d 5,000 / 2d 8,000 / 3d 10,000 / 5d 15,000 / 7d 20,000 (+ KRW 3,000 physical card)
//   - Climate Card covers Seoul → Incheon Airport all-stop DROP-OFF (free!), but NOT Incheon Airport → Seoul boarding.

export const FARE_RIDE = 1550;
export const FARE_AREX_ALLSTOP = 4450;
export const CARD_FEE_CLIMATE = 3000;
export const CARD_FEE_TMONEY = 3000;
export const CARD_FEE_WOWPASS = 5000;

export const TRIP_DAYS = [1, 2, 3, 4, 5, 7] as const;
export type TripDays = (typeof TRIP_DAYS)[number];

export const RIDE_LEVELS = [2, 4, 6] as const;
export type RideLevel = (typeof RIDE_LEVELS)[number];

export type CardKind = 'climate' | 'tmoney' | 'wowpass';

export type ClimateTier = { passDays: 1 | 2 | 3 | 5 | 7; price: number };

const CLIMATE_TIERS: readonly ClimateTier[] = [
  { passDays: 1, price: 5000 },
  { passDays: 2, price: 8000 },
  { passDays: 3, price: 10000 },
  { passDays: 5, price: 15000 },
  { passDays: 7, price: 20000 },
];

export type CardInput = {
  days: TripDays;
  ridesPerDay: RideLevel;
  outsideSeoul: boolean;
  /** Taking AREX all-stop train from Seoul to Incheon Airport on departure (free drop-off with Climate Card). */
  airportReturn: boolean;
  /** Wants cashless prepaid card + currency exchange all-in-one (WOWPASS). */
  wantPrepaid: boolean;
  /** Already owns a T-money / Climate Card physical card. */
  hasCard?: boolean;
};

export type CardRecommendation = {
  winner: CardKind;
  /** Best Climate Card tourist tier for the trip length. */
  climateTier: ClimateTier;
  climateEligible: boolean;
  /** Estimated total KRW for each card (including card fee if !hasCard; excludes inbound Airport→Seoul leg common to all). */
  costs: { climate: number | null; tmoney: number; wowpass: number };
  /** KRW saved by Climate Card vs T-money (positive when Climate Card is cheaper). */
  climateSavings: number;
  /** Suggested initial cash top-up for T-money / WOWPASS (rounded up to nearest KRW 1,000). */
  suggestedTopUp: number;
  /** Korean ShowCard line the traveler can flash at a convenience store or station office. */
  buyCardKo: string;
  /** Extra shopping tip when Climate Card wins on transit AND user also wants prepaid card convenience. */
  pairWowpass: boolean;
};

/** Smallest Climate Card tourist pass covering `days` (4 days maps to the 5-day pass at 15,000 KRW). */
export function bestClimateTier(days: number): ClimateTier {
  return CLIMATE_TIERS.find(t => t.passDays >= days) ?? CLIMATE_TIERS[CLIMATE_TIERS.length - 1];
}

/** Round up to nearest KRW 1,000 for clean convenience-store top-up amounts. */
export function roundTopUp(krw: number): number {
  return Math.max(5000, Math.ceil(krw / 1000) * 1000);
}

/** Compute costs, savings, suggested top-up, and the winning transit card. */
export function recommendTransitCard(input: CardInput): CardRecommendation {
  const tier = bestClimateTier(input.days);
  const rideCost = input.days * input.ridesPerDay * FARE_RIDE + (input.airportReturn ? FARE_AREX_ALLSTOP : 0);
  const feeClimate = input.hasCard ? 0 : CARD_FEE_CLIMATE;
  const feeTmoney = input.hasCard ? 0 : CARD_FEE_TMONEY;

  const tmoney = feeTmoney + rideCost;
  const wowpass = CARD_FEE_WOWPASS + rideCost;
  const climateEligible = !input.outsideSeoul;
  const climate = climateEligible ? feeClimate + tier.price : null;
  const climateSavings = climate !== null ? tmoney - climate : 0;
  const suggestedTopUp = roundTopUp(rideCost);

  let winner: CardKind;
  if (climateEligible && climate !== null && climateSavings >= 1500 && (!input.wantPrepaid || climateSavings >= 4000)) {
    winner = 'climate';
  } else if (input.wantPrepaid) {
    winner = 'wowpass';
  } else if (climateEligible && climate !== null && climateSavings > 0) {
    winner = 'climate';
  } else {
    winner = 'tmoney';
  }

  const pairWowpass = winner === 'climate' && input.wantPrepaid;

  const buyCardKo = winner === 'climate'
    ? `기후동행카드 주세요!\n단기권 ${tier.passDays}일권 충전할게요`
    : winner === 'wowpass'
      ? `티머니(WOWPASS) ${suggestedTopUp.toLocaleString('en-US')}원\n충전해 주세요!`
      : `티머니 카드 주세요!\n${suggestedTopUp.toLocaleString('en-US')}원 충전해 주세요`;

  return {
    winner,
    climateTier: tier,
    climateEligible,
    costs: { climate, tmoney, wowpass },
    climateSavings,
    suggestedTopUp,
    buyCardKo,
    pairWowpass,
  };
}
