// 서울 버스정보(ws.bus.go.kr) API. fetch only, so the Worker can use it too.
import type { Arrival } from './alert-logic.ts';
import { fetchHedged } from './http.ts';

const BASE = 'http://ws.bus.go.kr/api/rest';

/** Stops away from arrmsg: "6분후[2번째 전]" → 2, "곧 도착" → 1, "운행종료"/"출발대기" → null. */
function stops(msg: unknown): number | null {
  const s = String(msg ?? '');
  const m = s.match(/\[(\d+)번째 전\]/);
  if (m) return Number(m[1]);
  return s.includes('곧 도착') ? 1 : null;
}

const str = (v: unknown) => (v === '' || v == null || v === ' ' ? null : String(v));

export function parseSeoulArrivals(json: unknown): Arrival[] | null {
  const code = (json as any)?.msgHeader?.headerCd;
  if (code === '4') return []; // 결과 없음
  if (code !== '0') return null;
  const list = (json as any).msgBody?.itemList ?? [];
  return (Array.isArray(list) ? list : [list]).map((r: any): Arrival => {
    const loc1 = stops(r.arrmsg1), loc2 = stops(r.arrmsg2);
    return {
      routeId: Number(r.busRouteId), routeName: String(r.rtNm), routeDestName: String(r.adirection ?? ''), staOrder: Number(r.staOrd),
      locationNo1: loc1, predictTimeSec1: loc1 === null ? null : Number(r.traTime1), remainSeatCnt1: null, plateNo1: str(r.plainNo1), last1: r.isLast1 === '1',
      locationNo2: loc2, predictTimeSec2: loc2 === null ? null : Number(r.traTime2), remainSeatCnt2: null, plateNo2: str(r.plainNo2), last2: r.isLast2 === '1',
    };
  });
}

/** arsId = 5-digit stop number (stored as stations.mobile_no). null = API failed; retry next round. */
export async function fetchSeoulArrivals(arsId: string, serviceKey: string, hedgeMs?: number): Promise<Arrival[] | null> {
  // serviceKey is already URL-encoded: append raw.
  const url = `${BASE}/stationinfo/getStationByUid?serviceKey=${serviceKey}&arsId=${encodeURIComponent(arsId)}&resultType=json`;
  let text = '';
  try {
    const r = await fetchHedged(url, { hedgeMs });
    text = await r.text();
    const parsed = parseSeoulArrivals(JSON.parse(text));
    if (!parsed) console.error('seoul arrivals error', r.status, text.slice(0, 200));
    return parsed;
  } catch (e) {
    console.error('seoul arrivals failed', (e as Error).message, text.slice(0, 200));
    return null;
  }
}
