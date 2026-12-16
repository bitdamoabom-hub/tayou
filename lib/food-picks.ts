// 주인장 픽 맛집 (2026-11-29, user): restaurants Koreans go to and rate well, in four languages — 19 around 서울역·남대문·명동,
// 10 at 경동시장 (청량리·제기동, 2026-12-01). rating 0 = Naver shows none.
// The data is lib/food-picks.json, made from scripts/data/food-picks.csv by `npm run import-food-picks` — no DB, no API call.
// Shown in the place search (/api/places) and, near one of them, under the 동네 tab's 맛집 chip.
import { distM, type LatLng } from './geo.ts';
import type { Lang } from './i18n/index.ts';
import type { Place } from './attractions.ts';

export type PickText = { name: string; cat: string; addr: string; hours: string; intro: string; menu: string[] };
export type PickLang = 'ko' | 'en' | 'zh' | 'ja';
export type FoodAreaCode = 'hannam' | 'itaewon' | 'sinsa';
export type FoodCuisineCode = 'korean' | 'bbq' | 'western' | 'japanese' | 'seafood' | 'cafe' | 'bar';

export type FoodMenuItem = {
  name: string;
  price: number | null;
  priceText: string;
  repr: boolean;
  desc?: string;
};

export type FoodHourEntry = {
  /** 0 = Sun, 1 = Mon, ..., 6 = Sat, null = daily */
  dow: number | null;
  start: string | null;
  end: string | null;
  breaks: [string, string][];
  lastOrder: string | null;
  closed: boolean;
  note?: string;
};

export type FoodPick = {
  id: string;
  lat: number;
  lng: number;
  phone: string;
  rating: number;
  reviews: number;
  t: Record<PickLang, PickText>;
  // Rich Supabase `food_picks` fields
  areaCode?: FoodAreaCode;
  cuisineCode?: FoodCuisineCode;
  stationName?: string;
  walkMin?: number;
  images?: string[];
  menuItems?: FoodMenuItem[];
  hoursSchedule?: FoodHourEntry[];
  story?: string;
  naverPlaceId?: string;
  priceLevel?: number;
};

const NEAR_M = 3000; // a food word lists the picks this close to me
const AREA_M = 1000; // the 동네 tab shows them when one is this close
const FOOD_WORDS = ['맛집', '식당', '음식', '밥집', 'restaurant', 'food', 'eat', 'dining', '美食', '餐厅', '饭店', '餐馆', 'グルメ', 'レストラン', '食事', 'ご飯', '食堂'];

/** RFC 4180 CSV: quoted fields may hold commas, "" and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/** "A (S/M/L) / B (x / y)" → ["A (S/M/L)", "B (x / y)"]: a slash with a space after it separates, outside brackets only;
 *  zh/ja write "）/ " with no space before. */
export function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '（') depth++;
    else if ((c === ')' || c === '）') && depth > 0) depth--;
    else if (c === '/' && depth === 0 && /\s/.test(s[i + 1] ?? '')) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from));
  return out.map(x => x.trim()).filter(Boolean);
}

const SUFFIX: Record<PickLang, string> = { ko: 'KO', en: 'EN', zh: 'ZH', ja: 'JA' };

/** The CSV's rows (header first) as picks, ids p1… in file order. */
export function toPicks(rows: string[][]): FoodPick[] {
  const [head, ...body] = rows;
  const col = (r: string[], name: string) => (r[head.indexOf(name)] ?? '').trim();
  const num = (s: string) => Number(s.replace(/,/g, ''));
  return body.filter(r => r.some(Boolean)).map((r, i) => ({
    id: `p${i + 1}`, lat: num(col(r, '위도')), lng: num(col(r, '경도')), phone: col(r, '전화번호'), rating: num(col(r, '별점')), reviews: num(col(r, '리뷰수')),
    t: Object.fromEntries((Object.keys(SUFFIX) as PickLang[]).map(l => {
      const v = (k: string) => col(r, `${k}_${SUFFIX[l]}`);
      return [l, { name: v('상호명'), cat: v('음식_카테고리'), addr: v('주소'), hours: v('영업시간'), intro: v('매장_소개_및_특징'), menu: splitList(v('전체_메뉴_및_가격')) }];
    })) as Record<PickLang, PickText>,
  }));
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·・()（）.,'-]/g, '');

/** Picks for a search: a name in any language anywhere in Seoul; a food word or a dish (칼국수, 中餐) only near me. Nearest first. */
export function searchPicks(picks: FoodPick[], q: string, near: LatLng | null): FoodPick[] {
  const n = norm(q);
  if (n.length < 2) return [];
  const all = (p: FoodPick) => Object.values(p.t);
  const byName = picks.filter(p => all(p).some(x => norm(x.name).includes(n)));
  const food = FOOD_WORDS.some(w => n.includes(norm(w)));
  const byKind = picks.filter(p => !byName.includes(p) && (food || all(p).some(x => norm(x.cat).includes(n))) && (!near || distM(near, p) <= NEAR_M));
  const d = (p: FoodPick) => (near ? distM(near, p) : 0);
  return [...byName, ...byKind].sort((a, b) => d(a) - d(b));
}

/** Near a cluster (one pick within 1 km): that cluster's picks within 3 km, nearest first, with their distance. Elsewhere none. */
export function picksInArea(picks: FoodPick[], me: LatLng): (FoodPick & { dist: number })[] {
  const list = picks.map(p => ({ ...p, dist: Math.round(distM(me, p)) })).filter(p => p.dist <= NEAR_M).sort((a, b) => a.dist - b.dist);
  return list.length && list[0].dist <= AREA_M ? list : [];
}

/** A pick as a place-search row in the app's language (tw falls back to zh). */
export function pickPlace(p: FoodPick, lang: Lang, near: LatLng | null): Place {
  const k: PickLang = lang === 'tw' ? 'zh' : lang;
  return { id: `pick:${p.id}`, pick: p.id, name: p.t[k].name, ko: p.t.ko.name, addr: p.t[k].addr, cat: p.t[k].cat, lng: p.lng, lat: p.lat,
    dist: near ? Math.round(distM(near, p)) : null };
}
