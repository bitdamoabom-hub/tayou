import { parseLngLat, snapNear } from '@/lib/geo.ts';
import { getSql } from '@/lib/db.ts';
import { nearAttractions, type NearRow } from '@/lib/attractions.ts';
import { pickLang } from '@/lib/i18n/index.ts';
import { errText } from '@/lib/i18n/server.ts';

// GET /api/places/near?at=lng,lat[&lang=en] — 서울 관광 명소 within 1 km of the 길찾기 destination (2026-11-27, user), for markers on
// the map. DB only, no upstream call. at is snapped to ~100 m and lang is in the URL, so one CDN copy a day serves everyone there.
// &mine=1 — 지도 탭 빈 검색창의 "근처 갈만한 곳" (2026-11-29, user): within 2 km of me, the place I'm at included, the luggage
// storage and tourist information rows left out.
const MINE = { m: 2000, n: 5, dLat: 0.019, dLng: 0.023 }; // box ~2.1 km at Seoul
const NEAR = { m: 1000, n: 8, dLat: 0.01, dLng: 0.0125 };
const NOT_SIGHTS = '보관|창고|안내소|정보센터'; // luggage storage (물품보관소, 미니창고), tourist information

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const raw = parseLngLat(p.get('at'));
  if (!raw) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const at = snapNear(raw), lang = pickLang(p.get('lang'), req.headers.get('accept-language'));
  const mine = p.get('mine') === '1', k = mine ? MINE : NEAR, sql = getSql();
  // a box first, exact distance in nearAttractions
  let failed = false;
  const rows = await sql<NearRow[]>`
    select code, lang, name, use_time, closed, subway_info, lng, lat from attractions
    where lng is not null and lat between ${at.lat - k.dLat} and ${at.lat + k.dLat} and lng between ${at.lng - k.dLng} and ${at.lng + k.dLng}
    ${mine ? sql`and code not in (select code from attractions where lang = 'ko' and name ~ ${NOT_SIGHTS})` : sql``}`
    .catch(e => { console.error('attractions near', e); failed = true; return [] as NearRow[]; }); // the map goes on without them
  // A failed read is not cached, or the CDN would keep "none here" for a day; a real "none here" is.
  return Response.json({ places: nearAttractions(rows, at, lang, k.m, k.n, mine ? 0 : undefined) },
    { headers: { 'Cache-Control': failed ? 'no-store' : 'public, max-age=3600, s-maxage=86400' } });
}
