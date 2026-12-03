import { geocode } from '@/lib/naver-geocode.ts';
import { pickLang } from '@/lib/i18n/index.ts';
import { errText } from '@/lib/i18n/server.ts';

// GET /api/places/address?q=월드컵북로 396[&lang=en] → { places } from 네이버 Geocoding (lib/naver-geocode.ts), for 집 찾기.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const q = (p.get('q') ?? '').trim();
  if (!q || q.length > 80) return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  const places = await geocode(q, pickLang(p.get('lang'), req.headers.get('accept-language')));
  if (!places) return Response.json({ error: 'upstream', message: errText(req, 'err.placeFail') }, { status: 502 });
  return Response.json({ places }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
