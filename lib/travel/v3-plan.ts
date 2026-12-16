// TAYOU v3 offline-first travel intelligence engine (zero API cost, deterministic, 100% unit-tested).
// Covers: (1) Airport hotel-area advisor, (2) 3-second Transit Card & eSIM calculators,
// (3) Korea instant Tax Refund net-price estimator, (4) Local Food Collections grouping,
// (5) Hotel last-train KST countdown helper.
import type { TerminalId } from './geo-zone.ts';
import type { AirportRouteKey } from './icn-data.ts';
import type {
  FoodAreaCode,
  FoodCuisineCode,
  FoodHourEntry,
  FoodPick,
} from '../food-picks.ts';
import foodPicksDbJson from '../food-picks-db.json' with { type: 'json' };

export const FOOD_PICKS = foodPicksDbJson as FoodPick[];

// ---------------------------------------------------------------------------
// 1. Incheon Airport -> Seoul Hotel-Area 1-Tap Advisor (2026 Verified)
// ---------------------------------------------------------------------------
export type AirportAreaId = 'hongdae' | 'myeongdong' | 'seoul' | 'gangnam' | 'dongdaemun';

export const AIRPORT_AREA_IDS: readonly AirportAreaId[] = [
  'seoul',
  'hongdae',
  'myeongdong',
  'gangnam',
  'dongdaemun',
];

export type AirportAreaSpec = {
  id: AirportAreaId;
  recommendedTab: AirportRouteKey;
  /** Primary limousine bus number for this neighborhood (e.g. 6002 for Hongdae, 6015 for Myeongdong). */
  limousineNo: string;
  /** Closest tracked live bus in airport-bus-live.ts when user taps Bus tab. */
  liveBusFallback: '6001' | '6702';
  /** One-way best-route ride time (minutes) from T1 / T2. */
  bestRideMin: Record<TerminalId, number>;
  /** One-way best-route fare (KRW) from T1 / T2. */
  bestFareKrw: Record<TerminalId, number>;
  /** Approximate T1 1F / T2 B1 bus gate hint for the area's primary limousine. */
  busGate: Record<TerminalId, string>;
  /** True when AREX All-Stop goes directly without transfer (Seoul Stn / Hongdae). */
  arexAllStopDirect: boolean;
  /** Coordinates for direct route fallback or map centering. */
  lat: number;
  lng: number;
};

export const AIRPORT_AREAS: Record<AirportAreaId, AirportAreaSpec> = {
  seoul: {
    id: 'seoul',
    recommendedTab: 'express',
    limousineNo: '6001',
    liveBusFallback: '6001',
    bestRideMin: { T1: 43, T2: 51 },
    bestFareKrw: { T1: 13000, T2: 13000 },
    busGate: { T1: '1F 5B', T2: 'B1 29' },
    arexAllStopDirect: true,
    lat: 37.554722,
    lng: 126.970833,
  },
  hongdae: {
    id: 'hongdae',
    recommendedTab: 'allstop',
    limousineNo: '6002',
    liveBusFallback: '6001',
    bestRideMin: { T1: 53, T2: 59 },
    bestFareKrw: { T1: 4450, T2: 4750 },
    busGate: { T1: '1F 5B', T2: 'B1 30' },
    arexAllStopDirect: true,
    lat: 37.55689,
    lng: 126.92367,
  },
  myeongdong: {
    id: 'myeongdong',
    recommendedTab: 'bus',
    limousineNo: '6015 / 6001',
    liveBusFallback: '6001',
    bestRideMin: { T1: 70, T2: 80 },
    bestFareKrw: { T1: 17000, T2: 17000 },
    busGate: { T1: '1F 5B', T2: 'B1 28–29' },
    arexAllStopDirect: false,
    lat: 37.56084,
    lng: 126.98574,
  },
  gangnam: {
    id: 'gangnam',
    recommendedTab: 'bus',
    limousineNo: '6009 / 6020',
    liveBusFallback: '6702',
    bestRideMin: { T1: 75, T2: 85 },
    bestFareKrw: { T1: 17000, T2: 17000 },
    busGate: { T1: '1F 4A–4B', T2: 'B1 15–16' },
    arexAllStopDirect: false,
    lat: 37.49794,
    lng: 127.02762,
  },
  dongdaemun: {
    id: 'dongdaemun',
    recommendedTab: 'bus',
    limousineNo: '6001 / 6702',
    liveBusFallback: '6702',
    bestRideMin: { T1: 78, T2: 88 },
    bestFareKrw: { T1: 17000, T2: 17000 },
    busGate: { T1: '1F 5B / 3B', T2: 'B1 29 / 18' },
    arexAllStopDirect: false,
    lat: 37.56629,
    lng: 127.00945,
  },
};

export function isAirportArea(v: unknown): v is AirportAreaId {
  return typeof v === 'string' && Object.hasOwn(AIRPORT_AREAS, v);
}

// ---------------------------------------------------------------------------
// 2. 3-Second Korea Transit Card Calculator (DocentPro eSIM-style "Our Pick")
// ---------------------------------------------------------------------------
export type TravelIntensity = 'light' | 'seoul' | 'nationwide';
export type PhoneOs = 'ios' | 'android';
export type TransitPickKind =
  | 'tmoney_climate'
  | 'tmoney_only'
  | 'tmoney_nationwide'
  | 'apple_pay_tmoney';

export type ClimatePassOption = {
  days: 1 | 2 | 3 | 5 | 7;
  priceKrw: number;
};

// Official 2026 Seoul Climate Card short-term tourist pass tiers (card shell ₩3,000 + pass charge).
export const CLIMATE_PASS_TIERS: readonly ClimatePassOption[] = [
  { days: 1, priceKrw: 5000 },
  { days: 2, priceKrw: 8000 },
  { days: 3, priceKrw: 10000 },
  { days: 5, priceKrw: 15000 },
  { days: 7, priceKrw: 20000 },
];

export type TransitPickResult = {
  kind: TransitPickKind;
  days: number;
  estRides: number;
  baselineKrw: number;
  totalKrw: number;
  perDayKrw: number;
  savedKrw: number;
  climateDays: 1 | 2 | 3 | 5 | 7 | null;
  climatePriceKrw: number;
  visaWarning: boolean;
  /** True when the Climate Card covers the return AREX All-Stop exit at ICN for ₩0. */
  freeReturnArex: boolean;
};

export function clampStayDays(raw: number): number {
  if (!Number.isFinite(raw)) return 4;
  return Math.max(1, Math.min(30, Math.round(raw)));
}

export function pickClimatePass(cityDays: number): ClimatePassOption {
  const target = Math.max(1, Math.min(7, cityDays));
  for (const tier of CLIMATE_PASS_TIERS) {
    if (tier.days >= target) return tier;
  }
  return CLIMATE_PASS_TIERS[CLIMATE_PASS_TIERS.length - 1];
}

export function calculateTransitPick(input: {
  days: number;
  intensity: TravelIntensity;
  os: PhoneOs;
  visaOnly: boolean;
  terminal?: TerminalId;
}): TransitPickResult {
  const days = clampStayDays(input.days);
  const terminal: TerminalId = input.terminal ?? 'T2';
  const arexOneWay = terminal === 'T1' ? 4750 : 5350;
  const ridesPerDay = input.intensity === 'light' ? 2.5 : input.intensity === 'seoul' ? 4.5 : 3.5;
  const estRides = Math.max(2, Math.round(days * ridesPerDay));
  const avgCityRide = 1550;
  // Baseline pay-as-you-go: roundtrip AREX All-Stop + city rides + card purchase (₩3,000)
  const baselineKrw = arexOneWay * 2 + estRides * avgCityRide + 3000;
  const visaWarning = input.os === 'ios' && input.visaOnly;

  // Nationwide (Busan/Jeju/Suwon/Gyeongju): Climate Card does NOT work outside Seoul -> T-money / WOWPASS wins!
  if (input.intensity === 'nationwide') {
    const preloaded = 15000; // ₩10,000 fare credit included
    const extraFare = Math.max(0, arexOneWay * 2 + estRides * avgCityRide - 10000);
    const topUp = Math.ceil(extraFare / 5000) * 5000;
    const totalKrw = preloaded + topUp;
    return {
      kind: 'tmoney_nationwide',
      days,
      estRides,
      baselineKrw,
      totalKrw,
      perDayKrw: Math.round(totalKrw / days),
      savedKrw: 0,
      climateDays: null,
      climatePriceKrw: 0,
      visaWarning,
      freeReturnArex: false,
    };
  }

  // Seoul-focused 2~8 days: B1 Preloaded T-money (₩15k) for arrival + Climate Card short-term pass (includes FREE ICN return!)
  if (input.intensity === 'seoul' && days >= 2 && days <= 8) {
    const cityDays = Math.min(7, Math.max(1, days - 1));
    const pass = pickClimatePass(cityDays);
    // B1 ₩15,000 T-money (covers arrival AREX + day-1 rides) + Climate Card pass (covers days 2..N + FREE return AREX exit!)
    const totalKrw = 15000 + pass.priceKrw;
    const savedKrw = Math.max(0, baselineKrw - totalKrw);
    return {
      kind: 'tmoney_climate',
      days,
      estRides,
      baselineKrw,
      totalKrw,
      perDayKrw: Math.round(totalKrw / days),
      savedKrw,
      climateDays: pass.days,
      climatePriceKrw: pass.priceKrw,
      visaWarning,
      freeReturnArex: true,
    };
  }

  // iPhone without Visa-only issue on very short/light trip -> Apple Pay T-money saves card fee!
  if (input.os === 'ios' && !input.visaOnly && days <= 2 && input.intensity === 'light') {
    const totalKrw = Math.ceil((arexOneWay * 2 + estRides * avgCityRide) / 1000) * 1000;
    const savedKrw = Math.max(0, baselineKrw - totalKrw);
    return {
      kind: 'apple_pay_tmoney',
      days,
      estRides,
      baselineKrw,
      totalKrw,
      perDayKrw: Math.round(totalKrw / days),
      savedKrw,
      climateDays: null,
      climatePriceKrw: 0,
      visaWarning: false,
      freeReturnArex: false,
    };
  }

  // Default: B1 Preloaded T-money (₩15,000) + minimal cash top-up if needed
  const neededFare = arexOneWay * 2 + estRides * avgCityRide;
  const shortfall = Math.max(0, neededFare - 10000);
  const topUp = shortfall > 0 ? Math.ceil(shortfall / 1000) * 1000 : 0;
  const totalKrw = 15000 + topUp;
  return {
    kind: 'tmoney_only',
    days,
    estRides,
    baselineKrw,
    totalKrw,
    perDayKrw: Math.round(totalKrw / days),
    savedKrw: Math.max(0, baselineKrw - totalKrw),
    climateDays: null,
    climatePriceKrw: 0,
    visaWarning,
    freeReturnArex: false,
  };
}

// ---------------------------------------------------------------------------
// 3. Companion Korea 5G eSIM 3-Second Calculator (DocentPro eSIM UX)
// ---------------------------------------------------------------------------
export type EsimUsage = 'light' | 'normal' | 'heavy';

export type EsimPickResult = {
  days: number;
  usage: EsimUsage;
  gbPerDay: number;
  neededGb: number;
  planDays: number;
  planGb: number | 'unlimited';
  priceUsd: number;
  perDayUsd: number;
  priceKrw: number;
  carrier: string;
};

export function calculateEsimPick(daysRaw: number, usage: EsimUsage): EsimPickResult {
  const days = clampStayDays(daysRaw);
  const gbPerDay = usage === 'light' ? 0.5 : usage === 'normal' ? 1 : 2;
  const neededGb = Math.max(1, Math.ceil(days * gbPerDay));
  // Standard Korea tourist eSIM tiers (KT / LG U+ 5G)
  const planDays = days <= 3 ? 3 : days <= 5 ? 5 : days <= 7 ? 7 : days <= 10 ? 10 : days <= 15 ? 15 : 30;
  const isUnlimited = usage === 'heavy' || neededGb >= 10;
  const planGb: number | 'unlimited' = isUnlimited ? 'unlimited' : (neededGb <= 3 ? 3 : neededGb <= 5 ? 5 : 10);

  // Realistic 2026 Korea eSIM market benchmark prices (USD)
  const basePerDay = isUnlimited ? 2.45 : (usage === 'light' ? 1.65 : 2.05);
  const priceUsd = Number((planDays * basePerDay).toFixed(2));
  const perDayUsd = Number((priceUsd / days).toFixed(2));
  const priceKrw = Math.round(priceUsd * 1380);

  return {
    days,
    usage,
    gbPerDay,
    neededGb,
    planDays,
    planGb,
    priceUsd,
    perDayUsd,
    priceKrw,
    carrier: 'KT · LG U+ 5G',
  };
}

// ---------------------------------------------------------------------------
// 4. Korea Instant Tax Refund Estimator (₩15,000+ with passport at Olive Young / Dept Stores)
// ---------------------------------------------------------------------------
export type TaxRefundEstimate = {
  eligible: boolean;
  grossKrw: number;
  refundKrw: number;
  netKrw: number;
  shortfallKrw: number;
  capped: boolean;
};

export const TAX_REFUND_MIN_KRW = 15_000;
/** Official Korea TRS single-receipt immediate tax refund ceiling (KRW 1,000,000 per receipt). */
export const TAX_REFUND_SINGLE_CAP_KRW = 1_000_000;

export function estimateTaxRefund(krw: number): TaxRefundEstimate {
  const grossKrw = Number.isFinite(krw) && krw > 0 ? Math.round(krw) : 0;
  if (grossKrw < TAX_REFUND_MIN_KRW) {
    return {
      eligible: false,
      grossKrw,
      refundKrw: 0,
      netKrw: grossKrw,
      shortfallKrw: Math.max(0, TAX_REFUND_MIN_KRW - grossKrw),
      capped: false,
    };
  }
  const capped = grossKrw > TAX_REFUND_SINGLE_CAP_KRW;
  const eligibleBase = Math.min(grossKrw, TAX_REFUND_SINGLE_CAP_KRW);
  // Standard Korea TRS immediate tax refund brackets (~6%–7% after operator handling fee, capped per single receipt)
  const rate = eligibleBase >= 500_000 ? 0.07 : eligibleBase >= 100_000 ? 0.065 : 0.06;
  const refundKrw = Math.max(1000, Math.floor((eligibleBase * rate) / 500) * 500);
  return {
    eligible: true,
    grossKrw,
    refundKrw,
    netKrw: Math.max(0, grossKrw - refundKrw),
    shortfallKrw: 0,
    capped,
  };
}

// ---------------------------------------------------------------------------
// 5. Local Curated Food Collections (Powered by 75 Supabase DB Hannam / Itaewon / Sinsa picks with real photos)
// ---------------------------------------------------------------------------
export type LocalCollectionId = 'hannam-dining' | 'hannam-cafe' | 'itaewon-sinsa';
export type PickCategoryFilter = 'all' | 'korean' | 'western' | 'japanese' | 'bar';

export type LocalCollectionMeta = {
  id: LocalCollectionId;
  pickIds: readonly string[];
  center: { lat: number; lng: number };
  baseSavedCount: number;
  accentHex: string;
  bentoColors: readonly [string, string, string];
  coverImages: readonly [string, string, string];
};

const isHannamPick = (p: FoodPick) => p.areaCode === 'hannam' || p.t.en.addr.startsWith('Hannam-dong');
const isCafePick = (p: FoodPick) => p.cuisineCode === 'cafe' || p.t.en.cat === 'Cafe & Brunch';

const HANNAM_DINING_PICKS = FOOD_PICKS.filter(p => isHannamPick(p) && !isCafePick(p));
const HANNAM_CAFE_PICKS = FOOD_PICKS.filter(p => isHannamPick(p) && isCafePick(p));
const ITAEWON_SINSA_PICKS = FOOD_PICKS.filter(p => !isHannamPick(p));

function topCoverImages(list: FoodPick[]): readonly [string, string, string] {
  const imgs = list.map(p => p.images?.[0]).filter((u): u is string => Boolean(u));
  return [imgs[0] ?? '', imgs[1] ?? imgs[0] ?? '', imgs[2] ?? imgs[0] ?? ''];
}

export const LOCAL_COLLECTIONS: readonly LocalCollectionMeta[] = [
  {
    id: 'hannam-dining',
    pickIds: HANNAM_DINING_PICKS.map(p => p.id),
    center: { lat: 37.5356, lng: 127.0046 },
    baseSavedCount: 184,
    accentHex: '#9E421B',
    bentoColors: ['#9E421B', '#9A5114', '#5A2214'],
    coverImages: topCoverImages(HANNAM_DINING_PICKS),
  },
  {
    id: 'hannam-cafe',
    pickIds: HANNAM_CAFE_PICKS.map(p => p.id),
    center: { lat: 37.5382, lng: 127.0018 },
    baseSavedCount: 142,
    accentHex: '#1D6345',
    bentoColors: ['#1D6345', '#216A4B', '#123A2E'],
    coverImages: topCoverImages(HANNAM_CAFE_PICKS),
  },
  {
    id: 'itaewon-sinsa',
    pickIds: ITAEWON_SINSA_PICKS.map(p => p.id),
    center: { lat: 37.5262, lng: 127.0085 },
    baseSavedCount: 96,
    accentHex: '#1E3A8A',
    bentoColors: ['#1E3A8A', '#312E81', '#172554'],
    coverImages: topCoverImages(ITAEWON_SINSA_PICKS),
  },
];

export function collectionById(id: string | null | undefined): LocalCollectionMeta {
  return LOCAL_COLLECTIONS.find(c => c.id === id) ?? LOCAL_COLLECTIONS[0];
}

export function classifyPickCategory(pick: FoodPick): Exclude<PickCategoryFilter, 'all'> {
  const cat = pick.t.en.cat.toLowerCase();
  if (/izakaya|pub/.test(cat)) return 'bar';
  if (/japanese|seafood|sashimi/.test(cat)) return 'japanese';
  if (/western|bistro|cafe|brunch/.test(cat)) return 'western';
  return 'korean';
}

export function picksForCollection(id: LocalCollectionId, filter: PickCategoryFilter = 'all'): FoodPick[] {
  const meta = collectionById(id);
  const idSet = new Set(meta.pickIds);
  const list = FOOD_PICKS.filter(p => idSet.has(p.id));
  if (filter === 'all') return list;
  return list.filter(p => classifyPickCategory(p) === filter);
}

// ---------------------------------------------------------------------------
// 5b. Live KST Open/Break/Closed Status, 7-Cuisine Filtering, Sorting & Pagination
// ---------------------------------------------------------------------------
export type OpenStatus = {
  state: 'open' | 'break' | 'closed' | 'unknown';
  until?: string;
  nextOpen?: string;
  lastOrder?: string;
  closedToday?: boolean;
};

function parseHm(hm: string | null | undefined): number | null {
  if (!hm) return null;
  const m = hm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24 && min === 0) return 1440;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function evaluateOpenStatus(
  schedule: readonly FoodHourEntry[] | undefined,
  now: Date = new Date(),
): OpenStatus {
  if (!schedule || schedule.length === 0) return { state: 'unknown' };
  const safeNow = Number.isFinite(now.getTime()) ? now : new Date();
  const kst = new Date(safeNow.getTime() + 9 * 3600_000);
  const dow = kst.getUTCDay(); // 0=Sun..6=Sat
  const prevDow = (dow + 6) % 7;
  const curMin = kst.getUTCHours() * 60 + kst.getUTCMinutes();

  const findForDow = (d: number) => schedule.find(h => h.dow === d) ?? schedule.find(h => h.dow === null);

  // Check if yesterday's overnight shift (e.g. 17:00–02:00) is still open right now
  const yest = findForDow(prevDow);
  if (yest && !yest.closed) {
    const ys = parseHm(yest.start);
    const ye = parseHm(yest.end);
    if (ys !== null && ye !== null && ye < ys && curMin < ye) {
      return {
        state: 'open',
        until: yest.end ?? undefined,
        lastOrder: yest.lastOrder ?? undefined,
      };
    }
  }

  const today = findForDow(dow);
  if (!today) return { state: 'unknown' };
  if (today.closed) return { state: 'closed', closedToday: true };

  const start = parseHm(today.start);
  const end = parseHm(today.end);
  if (start === null || end === null) return { state: 'unknown' };

  // 24h open
  if (start === 0 && end === 1440) {
    for (const [bs, be] of today.breaks) {
      const bsm = parseHm(bs);
      const bem = parseHm(be);
      if (bsm !== null && bem !== null && curMin >= bsm && curMin < bem) {
        return { state: 'break', nextOpen: be };
      }
    }
    return { state: 'open', until: '24:00' };
  }

  const normEnd = end <= start ? end + 1440 : end;
  if (curMin >= start && curMin < normEnd) {
    for (const [bs, be] of today.breaks) {
      const bsm = parseHm(bs);
      const bem = parseHm(be);
      if (bsm !== null && bem !== null && curMin >= bsm && curMin < bem) {
        return { state: 'break', nextOpen: be };
      }
    }
    return {
      state: 'open',
      until: today.end ?? undefined,
      lastOrder: today.lastOrder ?? undefined,
    };
  }

  return {
    state: 'closed',
    nextOpen: curMin < start ? (today.start ?? undefined) : undefined,
  };
}

export type FoodAreaFilter = 'all' | FoodAreaCode;
export type FoodCuisineFilter = 'all' | FoodCuisineCode;
export type FoodSortKey = 'rating' | 'reviews' | 'walk';

export const FOOD_CUISINES: readonly FoodCuisineCode[] = [
  'korean',
  'bbq',
  'western',
  'japanese',
  'seafood',
  'cafe',
  'bar',
];

export function filterAndSortFoodPicks(
  picks: readonly FoodPick[],
  opts: {
    area?: FoodAreaFilter;
    cuisine?: FoodCuisineFilter;
    openNow?: boolean;
    query?: string;
    sort?: FoodSortKey;
    now?: Date;
  },
): FoodPick[] {
  const area = opts.area ?? 'all';
  const cuisine = opts.cuisine ?? 'all';
  const q = (opts.query ?? '').trim().toLowerCase();
  const sort = opts.sort ?? 'rating';
  const now = opts.now ?? new Date();

  const filtered = picks.filter(p => {
    if (area !== 'all' && p.areaCode !== area) return false;
    if (cuisine !== 'all' && p.cuisineCode !== cuisine) return false;
    if (opts.openNow && evaluateOpenStatus(p.hoursSchedule, now).state !== 'open') return false;
    if (q) {
      const hay = [
        p.t.ko.name,
        p.t.en.name,
        p.t.ja.name,
        p.t.zh.name,
        p.t.ko.cat,
        p.t.en.cat,
        p.stationName ?? '',
        ...(p.menuItems?.slice(0, 12).map(m => m.name) ?? p.t.ko.menu),
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sort === 'reviews') return (b.reviews - a.reviews) || (b.rating - a.rating);
    if (sort === 'walk') {
      const aw = a.walkMin ?? 99;
      const bw = b.walkMin ?? 99;
      return (aw - bw) || (b.rating - a.rating);
    }
    // rating desc (unrated 0 goes after rated, ties broken by reviews)
    return (b.rating - a.rating) || (b.reviews - a.reviews);
  });
}

export type PaginatedResult<T> = {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
  startIdx: number;
  endIdx: number;
};

export function paginateItems<T>(items: readonly T[], rawPage: number, pageSize = 8): PaginatedResult<T> {
  const size = Math.max(1, Math.round(pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(totalPages, Math.round(rawPage))) : 1;
  const startIdx = (page - 1) * size;
  const endIdx = Math.min(total, startIdx + size);
  return {
    items: items.slice(startIdx, endIdx),
    page,
    totalPages,
    total,
    startIdx,
    endIdx,
  };
}

// ---------------------------------------------------------------------------
// 6. Hotel Last-Train KST Countdown Helper (Zero-API fallback + live override)
// ---------------------------------------------------------------------------
export type LastTrainStatus =
  | { state: 'ok'; cutoffHHMM: string; minsLeft: number }
  | { state: 'urgent'; cutoffHHMM: string; minsLeft: number }
  | { state: 'ended'; cutoffHHMM: string; minsLeft: 0 };

/** Compute remaining minutes until Seoul subway last train cutoff (default 23:38 KST, or live API HH:MM). */
export function computeLastTrainCountdown(now: Date = new Date(), cutoffHHMM = '23:38'): LastTrainStatus {
  const safeNow = Number.isFinite(now.getTime()) ? now : new Date();
  const kstMs = safeNow.getTime() + 9 * 3600_000;
  const d = new Date(kstMs);
  const curMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const m = typeof cutoffHHMM === 'string' ? cutoffHHMM.match(/^(\d{1,2}):(\d{2})$/) : null;
  const rawH = m ? Number(m[1]) : -1;
  const rawM = m ? Number(m[2]) : -1;
  const validCut = rawH >= 0 && rawH <= 23 && rawM >= 0 && rawM <= 59;
  const cutH = validCut ? rawH : 23;
  const cutM = validCut ? rawM : 38;
  const displayCut = validCut
    ? `${String(cutH).padStart(2, '0')}:${String(cutM).padStart(2, '0')}`
    : '23:38';

  // Normalize 00:00..03:59 as post-midnight (24:00..27:59) so 01:15 cutoffs compare cleanly.
  const normCut = (cutH < 4 ? cutH + 24 : cutH) * 60 + cutM;
  const normCur = (d.getUTCHours() < 4 ? d.getUTCHours() + 24 : d.getUTCHours()) * 60 + d.getUTCMinutes();

  // Between 04:00 and 05:00 KST, Seoul metro is always between last train and first train.
  if (curMin >= 240 && curMin < 300) {
    return { state: 'ended', cutoffHHMM: displayCut, minsLeft: 0 };
  }
  const diff = normCut - normCur;
  if (diff <= 0) return { state: 'ended', cutoffHHMM: displayCut, minsLeft: 0 };
  return {
    state: diff <= 90 ? 'urgent' : 'ok',
    cutoffHHMM: displayCut,
    minsLeft: diff,
  };
}

/** Browser-safe clipboard copy helper with textarea execCommand fallback for HTTP / Android WebView. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through to legacy execCommand fallback */
    }
  }
  if (typeof document !== 'undefined' && document.body) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}
