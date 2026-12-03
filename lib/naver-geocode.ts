// 네이버 지도 Geocoding (Naver Cloud Platform, server side): an address typed in 집 찾기 → the real road / lot address and its point.
// Needs the NCP application's "Geocoding" API turned on and NAVER_MAP_CLIENT_SECRET (the client ID is NEXT_PUBLIC_NAVER_MAP_KEY_ID).
import type { Lang } from './i18n/index.ts';

const GEOCODE = 'https://maps.apigw.ntruss.com/map-geocode/v2/geocode';

export type NaverAddress = { roadAddress: string; jibunAddress: string; englishAddress: string; x: string; y: string };
export type AddrPlace = { id: string; name: string; addr: string; lng: number; lat: number };

/** 도로명 first (지번 under it); other languages: the English address. */
export function toAddrPlaces(list: NaverAddress[], lang: Lang): AddrPlace[] {
  return list.flatMap(a => {
    const lng = Number(a.x), lat = Number(a.y);
    const name = (lang === 'ko' ? a.roadAddress || a.jibunAddress : a.englishAddress || a.roadAddress) || '';
    if (!name || !Number.isFinite(lng) || !Number.isFinite(lat)) return [];
    const addr = lang === 'ko' ? (a.roadAddress ? a.jibunAddress : '') : a.roadAddress;
    return [{ id: `addr:${lng},${lat}`, name, addr: addr === name ? '' : addr, lng, lat }];
  });
}

/** null = Naver failed (no key, API off, down). */
export async function geocode(q: string, lang: Lang): Promise<AddrPlace[] | null> {
  const id = process.env.NEXT_PUBLIC_NAVER_MAP_KEY_ID, secret = process.env.NAVER_MAP_CLIENT_SECRET;
  if (!id || !secret) return null;
  const r = await fetch(`${GEOCODE}?${new URLSearchParams({ query: q, count: '5' })}`, {
    headers: { 'x-ncp-apigw-api-key-id': id, 'x-ncp-apigw-api-key': secret, Accept: 'application/json' }, signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!r?.ok) { console.error('geocode', r?.status); return null; }
  const d = (await r.json().catch(() => null)) as { addresses?: NaverAddress[] } | null;
  return toAddrPlaces(d?.addresses ?? [], lang);
}
