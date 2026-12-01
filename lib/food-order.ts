// Local food picks: deterministic 4-language menu parser + Korean order card builder (zero AI cost, instant).
// Pairs each localized menu line in lib/food-picks.json with its Korean counterpart so travelers can pick dishes in
// their own language and flash a giant, unmistakable Korean order sheet to the restaurant owner.
import type { FoodPick } from './food-picks.ts';
import type { Lang, Key } from './i18n/index.ts';

export type FoodArea = 'all' | 'namdaemun' | 'gyeongdong';
export const FOOD_AREAS: readonly FoodArea[] = ['all', 'namdaemun', 'gyeongdong'];

/** Cluster each pick by longitude: < 127.01 = Namdaemun/Myeongdong/Seoul Stn, >= 127.01 = Gyeongdong Market/Cheongnyangni. */
export function pickArea(p: Pick<FoodPick, 'lng'>): Exclude<FoodArea, 'all'> {
  return p.lng >= 127.01 ? 'gyeongdong' : 'namdaemun';
}

export function filterPicksByArea<T extends Pick<FoodPick, 'lng'>>(picks: T[], area: FoodArea): T[] {
  return area === 'all' ? picks : picks.filter(p => pickArea(p) === area);
}

export type OrderUnit = '개' | '인분';

export type ParsedMenuItem = {
  idx: number;
  koRaw: string;
  /** Clean Korean dish name for the owner's order card (preserves size tags like (중)/(특), strips (1인)/(개당)). */
  koName: string;
  /** Dish name in the screen's language. */
  label: string;
  /** Localized price string (e.g. "14,000ウォン", "KRW 14,000"), or null when omitted. */
  priceText: string | null;
  /** Trailing localized note (e.g. "Popular / min. 2 orders"), or null. */
  note: string | null;
  /** Lowest numeric KRW price for estimating the total, or null for market-price / unlisted items. */
  priceKrw: number | null;
  /** True when the price is a range (e.g. 9,000 ~ 10,000원 or S/M/L). */
  priceRange: boolean;
  signature: boolean;
  spicy: boolean;
  minQty: number;
  unit: OrderUnit;
};

const SIG_RE = /대표메뉴|시그니처|인기메뉴/;
const SPICY_RE = /김치|짬뽕|두루치기|떡볶이|매운|쭈꾸미|갈치조림|고등어조림|제육|마라|사천|땡초|청양|육개장|비빔국수|양념|코다리|낙지볶음|디아볼라|무침/;
const MIN2_RE = /2인\s*이상/;
const SERVING_RE = /\(1인\)|1인\s*기준|2인\s*이상|오겹살|목살|돼지갈비/;
const STRIP_KO_PAREN_RE = /\s*\((?:1인|개당|런치한정|1기준|1접시\s*기준|한마리\s*기준|안주)\)/g;

/** Split a single menu line into name, price and trailing parenthetical note. Handles ":" and full-width "：". */
function splitLine(raw: string): { name: string; price: string | null; note: string | null } {
  const s = raw.trim();
  const colon = s.search(/[:：]/);
  if (colon < 0) return { name: s, price: null, note: null };
  const name = s.slice(0, colon).trim();
  let rest = s.slice(colon + 1).trim();

  // Pull trailing parenthetical note(s) like "(대표메뉴 / 2인 이상 주문)" or "（主打）" off the price portion.
  const notes: string[] = [];
  while (rest.endsWith(')') || rest.endsWith('）')) {
    const close = rest[rest.length - 1];
    const open = close === ')' ? '(' : '（';
    let depth = 0;
    let start = -1;
    for (let i = rest.length - 1; i >= 0; i--) {
      if (rest[i] === close) depth++;
      else if (rest[i] === open) {
        depth--;
        if (depth === 0) { start = i; break; }
      }
    }
    if (start <= 0) break; // keep if parens wrap the whole price like "(문의)"
    const inner = rest.slice(start + 1, -1).trim();
    const before = rest.slice(0, start).trim();
    // Don't strip "(문의)" from "변동(문의)원" — only strip when preceded by space, digit, currency, or closing paren.
    if (!before || /변동$/.test(before)) break;
    notes.unshift(inner);
    rest = before;
  }
  return { name, price: rest || null, note: notes.length ? notes.join(' · ') : null };
}

/** Extract the starting KRW integer and whether a Korean price string is a range. */
function parseKrw(koPrice: string | null): { krw: number | null; range: boolean } {
  if (!koPrice) return { krw: null, range: false };
  const nums = [...koPrice.matchAll(/\d{1,3}(?:,\d{3})+/g)].map(m => Number(m[0].replace(/,/g, '')));
  if (!nums.length) return { krw: null, range: false };
  const range = nums.length > 1 || /[~～/]/.test(koPrice);
  return { krw: nums[0], range };
}

/** Parse all menu items of a pick in `lang`, aligned 1:1 with the Korean menu for accurate ordering. */
export function parsePickMenu(pick: FoodPick, lang: Lang): ParsedMenuItem[] {
  const koList = pick.t.ko.menu;
  const locList = pick.t[lang].menu;
  const n = Math.min(koList.length, locList.length);
  const out: ParsedMenuItem[] = [];
  for (let i = 0; i < n; i++) {
    const koRaw = koList[i];
    const locRaw = locList[i];
    const koPart = splitLine(koRaw);
    const locPart = splitLine(locRaw);
    const koName = koPart.name.replace(STRIP_KO_PAREN_RE, '').trim() || koPart.name;
    const { krw, range } = parseKrw(koPart.price);
    out.push({
      idx: i,
      koRaw,
      koName,
      label: locPart.name,
      priceText: locPart.price,
      note: locPart.note,
      priceKrw: krw,
      priceRange: range,
      signature: SIG_RE.test(koRaw),
      spicy: SPICY_RE.test(koPart.name),
      minQty: MIN2_RE.test(koRaw) ? 2 : 1,
      unit: SERVING_RE.test(koRaw) ? '인분' : '개',
    });
  }
  return out;
}

export type OrderOptId = 'lessSpicy' | 'takeout' | 'noPork' | 'noSeafood' | 'extraRice';

export const ORDER_OPTS: readonly { id: OrderOptId; labelKey: Key; ko: string }[] = [
  { id: 'lessSpicy', labelKey: 'food.opt.lessSpicy', ko: '덜 맵게 해주세요' },
  { id: 'takeout', labelKey: 'food.opt.takeout', ko: '포장해 주세요' },
  { id: 'noPork', labelKey: 'food.opt.noPork', ko: '돼지고기 빼주세요' },
  { id: 'noSeafood', labelKey: 'food.opt.noSeafood', ko: '해산물 빼주세요' },
  { id: 'extraRice', labelKey: 'food.opt.extraRice', ko: '공기밥 추가해 주세요' },
] as const;

export type OrderLine = {
  idx: number;
  ko: string;
  local: string;
  qty: number;
  unit: OrderUnit;
  priceKrw: number | null;
};

export type BuiltOrder = {
  koRestaurant: string;
  localRestaurant: string;
  lines: OrderLine[];
  koRequests: string[];
  totalKrw: number;
  partialTotal: boolean;
  itemCount: number;
};

/** Step item quantity while respecting minQty (0 → minQty, minQty → 0). */
export function stepQty(current: number, delta: 1 | -1, minQty: number): number {
  if (delta > 0) return current === 0 ? Math.max(1, minQty) : current + 1;
  if (current <= Math.max(1, minQty)) return 0;
  return current - 1;
}

/** Build the structured Korean order card from selected item counts and dining requests. */
export function buildOrderCard(
  pick: FoodPick,
  lang: Lang,
  items: ParsedMenuItem[],
  counts: Record<number, number>,
  opts: ReadonlySet<OrderOptId>,
): BuiltOrder {
  const lines: OrderLine[] = [];
  let totalKrw = 0;
  let partialTotal = false;
  let itemCount = 0;

  for (const it of items) {
    const qty = counts[it.idx] ?? 0;
    if (qty <= 0) continue;
    lines.push({ idx: it.idx, ko: it.koName, local: it.label, qty, unit: it.unit, priceKrw: it.priceKrw });
    itemCount += qty;
    if (it.priceKrw != null) {
      totalKrw += it.priceKrw * qty;
      if (it.priceRange) partialTotal = true;
    } else {
      partialTotal = true;
    }
  }

  const koRequests = ORDER_OPTS.filter(o => opts.has(o.id)).map(o => o.ko);
  return {
    koRestaurant: pick.t.ko.name,
    localRestaurant: pick.t[lang].name,
    lines,
    koRequests,
    totalKrw,
    partialTotal,
    itemCount,
  };
}

/** Format a KRW integer cleanly ("28,000원"). */
export const formatKrw = (n: number): string => `${Math.round(n).toLocaleString('en-US')}원`;
