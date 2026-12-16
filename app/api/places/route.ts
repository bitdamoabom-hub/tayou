import { distM, parseLngLat, snapNear } from '@/lib/geo.ts';
import { getSql } from '@/lib/db.ts';
import { fromKakao, likePattern, mergePlaces, pickName, type Place } from '@/lib/attractions.ts';
import { DJ_BOX, inDaejeon, placeShown } from '@/lib/region.ts';
import { pickLang, t } from '@/lib/i18n/index.ts';
import { pickPlace, searchPicks, type FoodPick } from '@/lib/food-picks.ts';
import picksJson from '@/lib/food-picks.json' with { type: 'json' };
import picksDbJson from '@/lib/food-picks-db.json' with { type: 'json' };
import { errText } from '@/lib/i18n/server.ts';

const ALL_PICKS = [...(picksDbJson as FoodPick[]), ...(picksJson as FoodPick[])];

const KAKAO_KEYWORD = 'https://dapi.kakao.com/v2/local/search/keyword.json';
const ATTRACTIONS = 3, PICKS = 5;

// GET /api/places?q=코엑스[&near=lng,lat][&lang=zh] — 길찾기 destination search: Kakao Local keyword search (REST key, server side),
// nearest first around `near`, with up to 3 서울 관광 명소 on top whose name matches in any language (景福宫 → 경복궁; Kakao finds
// nothing for it). 주인장 픽 맛집 (lib/food-picks.ts) come first: by name anywhere, by 맛집·food·美食 or a dish only near me.
// near in Daejeon: only places there; on the Seoul network: none there (lib/region.ts, 2026-12-05).
// near is snapped to ~100 m so one CDN copy serves everyone close by; lang is in the URL for the same reason.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const q = (p.get('q') ?? '').trim();
  if (!q || q.length > 50) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const lang = pickLang(p.get('lang'), req.headers.get('accept-language'));
  const near = parseLngLat(p.get('near'));
  const [kakao, attr] = await Promise.all([kakaoPlaces(q, near), attractions(q, near, lang)]);
  const picks = searchPicks(ALL_PICKS, q, near).slice(0, PICKS).map(x => pickPlace(x, lang, near));
  const places = mergePlaces([...picks, ...attr], kakao);
  if (!places) return Response.json({ error: 'upstream', message: errText(req, 'err.placeFail') }, { status: 502 });
  return Response.json({ places: places.filter(placeShown(near)) }, { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' } });
}

async function kakaoPlaces(q: string, near: ReturnType<typeof parseLngLat>): Promise<Place[] | null> {
  const qs = new URLSearchParams({ query: q, size: '10' });
  if (near) { const s = snapNear(near); qs.set('x', String(s.lng)); qs.set('y', String(s.lat)); }
  if (near && inDaejeon(near)) qs.set('rect', [DJ_BOX.lng0, DJ_BOX.lat0, DJ_BOX.lng1, DJ_BOX.lat1].join(','));
  const r = await fetch(`${KAKAO_KEYWORD}?${qs}`, { headers: { Authorization: `KakaoAK ${process.env.KAKAO_REST_API_KEY}` }, signal: AbortSignal.timeout(5000) })
    .catch(() => null);
  if (!r?.ok) { console.error('places', r?.status); return null; }
  const d = (await r.json()) as { documents: Record<string, string>[] };
  return fromKakao(d.documents);
}

type Row = { code: string; lang: string; name: string; addr: string | null; lng: number; lat: number };

/** Places whose name in any language holds q, each shown in the app's language. A DB failure only drops them. */
async function attractions(q: string, near: ReturnType<typeof parseLngLat>, lang: ReturnType<typeof pickLang>): Promise<Place[]> {
  const rows = await getSql()<Row[]>`
    select code, lang, name, addr, lng, lat from attractions
    where lng is not null and code in (select code from attractions where name ilike ${likePattern(q)} group by code order by min(length(name)) limit ${ATTRACTIONS})` // shortest name first: 경복궁 before 경복궁 물품보관소
    .catch(e => { console.error('attractions', e); return [] as Row[]; });
  const byCode = Map.groupBy(rows, r => r.code);
  const shortest = (list: Row[]) => Math.min(...list.map(r => r.name.length));
  return [...byCode.values()].sort((a, b) => shortest(a) - shortest(b)).map(list => {
    const r = pickName(list, lang);
    return { id: `att:${r.code}`, name: r.name, ko: list.find(x => x.lang === 'ko')?.name, addr: r.addr ?? '', cat: t(lang, 'route.attraction'), lng: r.lng, lat: r.lat,
      dist: near ? Math.round(distM(near, r)) : null };
  });
}
