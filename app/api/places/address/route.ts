import { geocode } from '@/lib/naver-geocode.ts';
import { addressAt } from '@/lib/address-at.ts';
import { parseLngLat } from '@/lib/geo.ts';
import { pickLang } from '@/lib/i18n/index.ts';
import { errText } from '@/lib/i18n/server.ts';

const inKorea = (p: { lng: number; lat: number }) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;

// GET /api/places/address?q=월드컵북로 396[&lang=en] → { places } from 네이버 Geocoding (lib/naver-geocode.ts), for 집 찾기;
// ?at=lng,lat → the one address there (lib/address-at.ts), for 집 찾기 "지도에서 고르기".
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const cache = { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' };
  if (p.has('at')) {
    const at = parseLngLat(p.get('at'));
    if (!at || !inKorea(at)) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
    const place = await addressAt({ lng: Math.round(at.lng * 1e5) / 1e5, lat: Math.round(at.lat * 1e5) / 1e5 }); // ~1 m: CDN-friendly
    if (place === undefined) return Response.json({ error: 'upstream', message: errText(req, 'err.placeFail') }, { status: 502 });
    return Response.json({ places: place ? [place] : [] }, { headers: cache });
  }
  const q = (p.get('q') ?? '').trim();
  if (!q || q.length > 80) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const places = await geocode(q, pickLang(p.get('lang'), req.headers.get('accept-language')));
  if (!places) return Response.json({ error: 'upstream', message: errText(req, 'err.placeFail') }, { status: 502 });
  return Response.json({ places }, { headers: cache });
}
