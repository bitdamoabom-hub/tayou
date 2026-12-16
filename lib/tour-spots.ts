// 지도 탭 빈 검색창 바로가기: popular sights (coords from the attractions table, 2026-11-29), shown when there are no sights
// near me, and the airports' stations. Picking one starts directions there (components/BusMap.tsx).
import type { Lang } from './i18n/index.ts';
import { distM, type LatLng } from './geo.ts';

export type Spot = { key: string; lng: number; lat: number; name: Record<Lang, string> };

export const SPOTS: Spot[] = [
  { key: 'gyeongbokgung', lng: 126.9769, lat: 37.57761, name: { ko: '경복궁', en: 'Gyeongbokgung', zh: '景福宫', tw: '景福宮', ja: '景福宮' } },
  { key: 'myeongdong', lng: 126.98574, lat: 37.56084, name: { ko: '명동', en: 'Myeongdong', zh: '明洞', tw: '明洞', ja: '明洞' } },
  { key: 'nseoultower', lng: 126.98821, lat: 37.55127, name: { ko: 'N서울타워', en: 'N Seoul Tower', zh: 'N首尔塔', tw: 'N首爾塔', ja: 'Nソウルタワー' } },
  { key: 'bukchon', lng: 126.98481, lat: 37.58177, name: { ko: '북촌한옥마을', en: 'Bukchon Hanok Village', zh: '北村韩屋村', tw: '北村韓屋村', ja: '北村韓屋村' } },
  { key: 'hongdae', lng: 126.92367, lat: 37.55689, name: { ko: '홍대', en: 'Hongdae', zh: '弘大', tw: '弘大', ja: '弘大' } },
  { key: 'lotteworldtower', lng: 127.10256, lat: 37.5126, name: { ko: '롯데월드타워', en: 'Lotte World Tower', zh: '乐天世界塔', tw: '樂天世界塔', ja: 'ロッテワールドタワー' } },
];

/** 2026 trending Seoul neighborhood quick-chips for TravelHome (keeps SPOTS contract intact for nearbySights). */
export const TRENDING_SPOTS: Spot[] = [
  { key: 'seongsu', lng: 127.05606, lat: 37.54458, name: { ko: '성수', en: 'Seongsu', zh: '圣水洞', tw: '聖水洞', ja: '聖水' } },
  SPOTS[1], // Myeongdong
  SPOTS[4], // Hongdae
  SPOTS[0], // Gyeongbokgung
  { key: 'ikseon', lng: 126.98967, lat: 37.57435, name: { ko: '익선동', en: 'Ikseon-dong', zh: '益善洞', tw: '益善洞', ja: '益善洞' } },
  { key: 'hannam', lng: 127.0018, lat: 37.53495, name: { ko: '한남·이태원', en: 'Hannam · Itaewon', zh: '汉南·梨泰院', tw: '漢南·梨泰院', ja: '漢南・梨泰院' } },
  { key: 'thehyundai', lng: 126.9284, lat: 37.5259, name: { ko: '더현대 서울', en: 'The Hyundai Seoul', zh: '现代首尔百货', tw: '現代首爾百貨', ja: 'ザ・現代ソウル' } },
];

// at the stations, where AREX and the airport buses both stop
export const AIRPORTS: Spot[] = [
  { key: 'icn1', lng: 126.45251, lat: 37.44746, name: { ko: '인천공항 1터미널', en: 'Incheon Airport T1', zh: '仁川机场T1', tw: '仁川機場T1', ja: '仁川空港T1' } },
  { key: 'icn2', lng: 126.44144, lat: 37.4607, name: { ko: '인천공항 2터미널', en: 'Incheon Airport T2', zh: '仁川机场T2', tw: '仁川機場T2', ja: '仁川空港T2' } },
  { key: 'gmp', lng: 126.80226, lat: 37.56204, name: { ko: '김포공항', en: 'Gimpo Airport', zh: '金浦机场', tw: '金浦機場', ja: '金浦空港' } },
];

const SAME_M = 300; // an attraction this close to a popular sight is that sight (경복궁 in both lists)

/** 근처 갈만한 곳: the popular sights within maxM of me first, nearest first, then the nearest other sights; n in all.
 *  The nearest alone are often a gallery or a shop next door while 경복궁 is 900 m away. */
export function nearbySights<T extends LatLng>(me: LatLng, near: T[], maxM = 2000, n = 5): (Spot | T)[] {
  const spots = SPOTS.filter(s => distM(me, s) <= maxM).sort((a, b) => distM(me, a) - distM(me, b));
  return [...spots, ...near.filter(p => !spots.some(s => distM(s, p) < SAME_M))].slice(0, n);
}
