// 지도 탭 빈 검색창 바로가기: popular sights (coords from the attractions table, 2026-11-29), shown when there are no sights
// near me, and the airports' stations. Picking one starts directions there (components/BusMap.tsx).
import type { Lang } from './i18n/index.ts';
import { distM, type LatLng } from './geo.ts';

export type Spot = { key: string; lng: number; lat: number; name: Record<Lang, string> };

export const SPOTS: Spot[] = [
  { key: 'gyeongbokgung', lng: 126.9769, lat: 37.57761, name: { ko: '경복궁', en: 'Gyeongbokgung', zh: '景福宫', ja: '景福宮' } },
  { key: 'myeongdong', lng: 126.98574, lat: 37.56084, name: { ko: '명동', en: 'Myeongdong', zh: '明洞', ja: '明洞' } },
  { key: 'nseoultower', lng: 126.98821, lat: 37.55127, name: { ko: 'N서울타워', en: 'N Seoul Tower', zh: 'N首尔塔', ja: 'Nソウルタワー' } },
  { key: 'bukchon', lng: 126.98481, lat: 37.58177, name: { ko: '북촌한옥마을', en: 'Bukchon Hanok Village', zh: '北村韩屋村', ja: '北村韓屋村' } },
  { key: 'hongdae', lng: 126.92367, lat: 37.55689, name: { ko: '홍대', en: 'Hongdae', zh: '弘大', ja: '弘大' } },
  { key: 'lotteworldtower', lng: 127.10256, lat: 37.5126, name: { ko: '롯데월드타워', en: 'Lotte World Tower', zh: '乐天世界塔', ja: 'ロッテワールドタワー' } },
];

// at the stations, where AREX and the airport buses both stop
export const AIRPORTS: Spot[] = [
  { key: 'icn1', lng: 126.45251, lat: 37.44746, name: { ko: '인천공항 1터미널', en: 'Incheon Airport T1', zh: '仁川机场T1', ja: '仁川空港T1' } },
  { key: 'icn2', lng: 126.44144, lat: 37.4607, name: { ko: '인천공항 2터미널', en: 'Incheon Airport T2', zh: '仁川机场T2', ja: '仁川空港T2' } },
  { key: 'gmp', lng: 126.80226, lat: 37.56204, name: { ko: '김포공항', en: 'Gimpo Airport', zh: '金浦机场', ja: '金浦空港' } },
];

const SAME_M = 300; // an attraction this close to a popular sight is that sight (경복궁 in both lists)

/** 근처 갈만한 곳: the popular sights within maxM of me first, nearest first, then the nearest other sights; n in all.
 *  The nearest alone are often a gallery or a shop next door while 경복궁 is 900 m away. */
export function nearbySights<T extends LatLng>(me: LatLng, near: T[], maxM = 2000, n = 5): (Spot | T)[] {
  const spots = SPOTS.filter(s => distM(me, s) <= maxM).sort((a, b) => distM(me, a) - distM(me, b));
  return [...spots, ...near.filter(p => !spots.some(s => distM(s, p) < SAME_M))].slice(0, n);
}
