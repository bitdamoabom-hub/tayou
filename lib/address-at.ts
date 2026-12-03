// The address at a point picked on the map (집 찾기 "지도에서 고르기"): Kakao coord2address (REST key, server side) — it carries the
// building name ("하트스톤") that no name search finds for a plain 빌라. Korean only.
import type { AddrPlace } from './naver-geocode.ts';
import type { LatLng } from './geo.ts';

type Doc = { road_address: { address_name: string; building_name?: string } | null; address: { address_name: string } | null };

/** name: the building if it has one, else the road (then lot) address; addr: the address under it. */
export function fromCoord(doc: Doc | undefined, at: LatLng): AddrPlace | null {
  const road = doc?.road_address?.address_name ?? '', lot = doc?.address?.address_name ?? '', bld = doc?.road_address?.building_name?.trim() ?? '';
  const name = bld || road || lot;
  if (!name) return null;
  return { id: `at:${at.lng},${at.lat}`, name, addr: bld ? road || lot : road ? lot : '', lng: at.lng, lat: at.lat };
}

/** undefined = Kakao failed; null = no address there (the sea, a mountain). */
export async function addressAt(at: LatLng): Promise<AddrPlace | null | undefined> {
  const r = await fetch(`https://dapi.kakao.com/v2/local/geo/coord2address.json?x=${at.lng}&y=${at.lat}`,
    { headers: { Authorization: `KakaoAK ${process.env.KAKAO_REST_API_KEY}` }, signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!r?.ok) { console.error('coord2address', r?.status); return undefined; }
  const d = (await r.json().catch(() => null)) as { documents?: Doc[] } | null;
  return fromCoord(d?.documents?.[0], at);
}
