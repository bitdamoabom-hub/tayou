// 길찾기 관광지 검색 (2026-11-27, user): 서울시 관광 명소 (열린데이터 TbVwAttractions, 비짓서울) in five languages, given
// coordinates once by scripts/import-attractions.ts and searched by /api/places beside Kakao, which finds nothing for 景福宫.
// Plan: docs/superpowers/plans/2026-11-27-attraction-search.md
import { distM, type LatLng } from './geo.ts';
import type { Lang } from './i18n/index.ts';

/** A destination in the 길찾기 search list: a Kakao place, an attraction (id 'att:'+code) or a 주인장 픽 맛집 (pick = its id, lib/food-picks.ts). */
export type Place = { id: string; name: string; ko?: string; addr: string; cat: string; lng: number; lat: number; dist: number | null; pick?: string };

export type RawAttraction = { POST_URL: string; LANG_CODE_ID: string; POST_SJ: string; ADDRESS: string; NEW_ADDRESS: string;
  CMMN_USE_TIME: string; CMMN_RSTDE: string; SUBWAY_INFO: string; TAG: string };
export type AttractionRow = { code: string; lang: string; name: string; addr: string; useTime: string; closed: string; subwayInfo: string; tags: string; url: string };

const SAME_PLACE_M = 300;

/** One place's key in every language: the URL's last part without its language prefix (KOP5pejiz, ENP5pejiz → P5pejiz). */
export const placeCode = (postUrl: string) => postUrl.split('?')[0].split('/').pop()!.slice(2);

export function toRows(raw: RawAttraction[]): Map<string, AttractionRow[]> {
  const out = new Map<string, AttractionRow[]>();
  for (const r of raw) {
    const code = placeCode(r.POST_URL);
    const row: AttractionRow = { code, lang: r.LANG_CODE_ID, name: (r.POST_SJ ?? '').trim(), addr: (r.ADDRESS ?? '').trim(), useTime: (r.CMMN_USE_TIME ?? '').trim(),
      closed: (r.CMMN_RSTDE ?? '').trim(), subwayInfo: (r.SUBWAY_INFO ?? '').trim(), tags: (r.TAG ?? '').trim(), url: r.POST_URL.split('?')[0] };
    (out.get(code) ?? out.set(code, []).get(code)!).push(row);
  }
  return out;
}

export type FillRow = Pick<AttractionRow, 'name' | 'addr' | 'useTime' | 'closed' | 'subwayInfo'>;
/** Adds the languages the API left out from our own translations (scripts/data/attraction-fill.json); never replaces an API row. */
export function fillMissing(places: Map<string, AttractionRow[]>, fill: Record<string, Record<string, FillRow>>) {
  for (const [code, langs] of Object.entries(fill)) {
    const list = places.get(code);
    if (!list) continue; // gone from the API
    for (const [lang, f] of Object.entries(langs)) if (!list.some(r => r.lang === lang)) list.push({ code, lang, ...f, tags: '', url: list[0].url });
  }
  return places;
}

/** Kakao lookups to try in order: a Seoul-area address in Korean (서울대공원 is in 과천) (any language's row may carry one), then the Korean and English names. */
export function geocodeQueries(rows: AttractionRow[]): { kind: 'address' | 'keyword'; q: string }[] {
  const addr = rows.map(r => r.addr).find(a => /^(서울|경기|인천)/.test(a) && /[가-힣]/.test(a));
  const name = (lang: string) => rows.find(r => r.lang === lang)?.name;
  return [
    ...(addr ? [{ kind: 'address' as const, q: addr }] : []),
    ...[name('ko'), name('en')].filter((q): q is string => !!q).map(q => ({ kind: 'keyword' as const, q })),
  ];
}

const ORDER: Record<Lang, string[]> = { ko: ['ko', 'en'], en: ['en', 'ko'], ja: ['ja', 'en', 'ko'], zh: ['zh-CN', 'zh-TW', 'en', 'ko'], tw: ['zh-TW', 'zh-CN', 'en', 'ko'] };

/** The row to show in the app's language: then English, then Korean, then whatever there is. */
export function pickName<T extends { lang: string }>(rows: T[], lang: Lang): T {
  for (const l of ORDER[lang]) { const r = rows.find(x => x.lang === l); if (r) return r; }
  return rows[0];
}

/** A LIKE pattern matching q anywhere, with its own % _ \ taken literally. */
export const likePattern = (q: string) => `%${q.trim().replace(/[\\%_]/g, c => `\\${c}`)}%`;

const norm = (s: string) => s.replace(/\s+/g, '');

/** Attractions first; a Kakao result named like the attraction (shown name or Korean name) within 300 m is the same place.
 *  null only when Kakao failed and no attraction matched. */
export function mergePlaces(attr: Place[], kakao: Place[] | null): Place[] | null {
  if (!kakao && !attr.length) return null;
  const dup = (k: Place) => attr.some(a => (norm(a.name) === norm(k.name) || (a.ko && norm(a.ko) === norm(k.name))) && distM(a, k) <= SAME_PLACE_M);
  return [...attr, ...(kakao ?? []).filter(k => !dup(k))];
}

/** Kakao keyword-search documents as places. Subway stations (SW8) are left out: the map search lists our own station rows,
 *  whose panel has 길찾기 (2026-11-29 시안 B). */
export function fromKakao(docs: Record<string, string>[]): Place[] {
  return docs.filter(x => x.category_group_code !== 'SW8').map(x => ({
    id: x.id, name: x.place_name, addr: x.road_address_name || x.address_name,
    cat: x.category_group_name || x.category_name?.split(' > ').pop() || '', lng: Number(x.x), lat: Number(x.y), dist: x.distance ? Number(x.distance) : null,
  }));
}

// 도착지 근처 볼거리 (2026-11-27, user): markers around the 길찾기 destination. Plan: docs/superpowers/plans/2026-11-27-map-route.md
export type NearRow = { code: string; lang: string; name: string; use_time: string | null; closed: string | null; subway_info?: string | null; lng: number; lat: number };
export type NearPlace = { code: string; name: string; useTime: string; closed: string; subway: string; lng: number; lat: number; dist: number };
const SELF_M = 100; // nearer than this is the destination itself (at is snapped to ~100 m, up to ~70 m off)

/** "지하철 3호선 안국역 2번 출구, 780m" → "지하철 3호선 안국역 2번 출구": the way from the (first) station, without its distance,
 *  another station after it or the bus after it. */
export const subwayShort = (s: string | null | undefined) => (s ?? '').split(/→|에서|から|，换乘|，搭乘/)[0].replace(/[,，]\s*\d+\s*m\b.*$/, '').replace(/\s+/g, ' ').trim();

/** Places within maxM of at, nearest first, at most n, each named in the app's language; nearer than minM left out
 *  (by default the destination itself). */
export function nearAttractions(rows: NearRow[], at: LatLng, lang: Lang, maxM = 1000, n = 8, minM = SELF_M): NearPlace[] {
  return [...Map.groupBy(rows, r => r.code).values()]
    .map(list => { const r = pickName(list, lang); return { code: r.code, name: r.name, useTime: r.use_time ?? '', closed: r.closed ?? '', subway: subwayShort(r.subway_info), lng: r.lng, lat: r.lat, dist: Math.round(distM(at, r)) }; })
    .filter(p => p.dist >= minM && p.dist <= maxM)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, n);
}
