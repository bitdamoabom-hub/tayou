import { parseLngLat, snapNear } from '@/lib/geo.ts';
import { getSql } from '@/lib/db.ts';
import { nearAttractions, type NearRow } from '@/lib/attractions.ts';
import { pickLang } from '@/lib/i18n/index.ts';
import { errText } from '@/lib/i18n/server.ts';

// GET /api/places/near?at=lng,lat[&lang=en] — 서울 관광 명소 within 1 km of the 길찾기 destination (2026-11-27, user), for markers on
// the map. DB only, no upstream call. at is snapped to ~100 m and lang is in the URL, so one CDN copy a day serves everyone there.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const raw = parseLngLat(p.get('at'));
  if (!raw) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const at = snapNear(raw), lang = pickLang(p.get('lang'), req.headers.get('accept-language'));
  // ~1.1 km box first (lat 0.01°, lng 0.0125° at Seoul), exact distance in nearAttractions
  let failed = false;
  const rows = await getSql()<NearRow[]>`
    select code, lang, name, use_time, closed, lng, lat from attractions
    where lng is not null and lat between ${at.lat - 0.01} and ${at.lat + 0.01} and lng between ${at.lng - 0.0125} and ${at.lng + 0.0125}`
    .catch(e => { console.error('attractions near', e); failed = true; return [] as NearRow[]; }); // the map goes on without them
  // A failed read is not cached, or the CDN would keep "none here" for a day; a real "none here" is.
  return Response.json({ places: nearAttractions(rows, at, lang) },
    { headers: { 'Cache-Control': failed ? 'no-store' : 'public, max-age=3600, s-maxage=86400' } });
}
