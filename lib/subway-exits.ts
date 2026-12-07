// Subway station exit coordinates lookup (built from Kakao Local 지하철출구 by scripts/import-subway-exits.ts).
// Pure functions so scripts/import-subway-exits.ts, route handlers and tests share the same logic.
import { distM, type LatLng } from './geo.ts';
import { compareExitNo, parseSingleExit } from './escalators.ts';
import { matchKey } from './subway-stations.ts';

/** Compact exit tuple stored in lib/subway-exits.json: [exitNo, lng * 1e5, lat * 1e5]. */
export type ExitTuple = [no: string, lng5: number, lat5: number];
export type ExitsMap = Record<string, ExitTuple[]>;
export type OsmEntrance = { lat: number; lng: number; ref?: string; name?: string; desc?: string };

const STATION_ALIASES: Record<string, string[]> = {
  자양: ['자양', '뚝섬유원지'],
  뚝섬유원지: ['자양', '뚝섬유원지'],
  이수: ['이수', '총신대입구'],
  총신대입구: ['이수', '총신대입구'],
  서울역: ['서울'],
  서울: ['서울'],
  대전역: ['대전'],
  대전: ['대전'],
  운동장송담대: ['운동장송담대', '용인중앙시장'],
  용인중앙시장: ['운동장송담대', '용인중앙시장'],
  지제: ['지제', '평택지제'],
  평택지제: ['지제', '평택지제'],
  화전: ['화전', '한국항공대'],
  한국항공대: ['화전', '한국항공대'],
};

const UNDERGROUND_MALL = /지하상가|지하쇼핑|지하도상가|시티스타몰|쇼핑몰/;

export function sameStationKey(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return (STATION_ALIASES[a]?.includes(b) ?? false) || (STATION_ALIASES[b]?.includes(a) ?? false);
}

/** Parse a Kakao Local document with category "교통,수송 > 지하철,전철 > 지하철출구"
 *  e.g. "종로5가역 1호선 8번출구", "시청역 대전1호선 4번출구", "고속터미널역 3호선 8-1번출구". */
export function parseKakaoExit(placeName: string, categoryName: string): { stationKey: string; no: string } | null {
  if (!categoryName.includes('지하철출구')) return null;
  const m = /^(\S+?)(?:역)?\s+(?:.+\s+)?(\d{1,2}(?:-\d{1,2})?)\s*번\s*출구$/.exec(placeName.trim());
  if (!m) return null;
  let stn = m[1].trim();
  if (stn.length >= 2 && stn.endsWith('역') && stn !== '서울역' && stn !== '대전역') stn = stn.slice(0, -1);
  const stationKey = matchKey(stn);
  return stationKey ? { stationKey, no: m[2] } : null;
}

const extractExitNo = (n: OsmEntrance): string | null => {
  const fromRef = parseSingleExit(n.ref ?? '');
  if (fromRef) return fromRef;
  const text = `${n.desc ?? ''} ${n.name ?? ''}`;
  const m = /(?:^|[\s(])(\d{1,2}(?:-\d{1,2})?)\s*번\s*(?:출입구|출구)/.exec(text);
  return m ? m[1] : null;
};

/** Extract station name prefix from descriptions like "정부과천청사역 2번출구" or "강남역 10번 출구". */
const descStationKey = (text: string): string | null => {
  const m = /^([가-힣A-Za-z0-9.·]+?)(?:역)?\s*(?:\([^)]*\))?\s*\d{1,2}(?:-\d{1,2})?\s*번?\s*(?:출입구|출구)/.exec(text.trim());
  if (!m) return null;
  let s = m[1].trim();
  if (s.length >= 3 && s.endsWith('역') && s !== '서울역') s = s.slice(0, -1);
  return matchKey(s) || null;
};

/** Build stationKey → ExitTuple[] from OSM subway_entrance nodes and known station coordinates. */
export function buildSubwayExits(
  stationCoords: Record<string, LatLng>,
  osmNodes: OsmEntrance[],
  maxDistM = 550,
): ExitsMap {
  const stationList = Object.entries(stationCoords);
  const byStation = new Map<string, Map<string, { lat: number; lng: number; d: number }>>();

  const add = (key: string, no: string, lat: number, lng: number, d: number) => {
    for (const alias of STATION_ALIASES[key] ?? [key]) {
      let m = byStation.get(alias);
      if (!m) byStation.set(alias, (m = new Map()));
      const prev = m.get(no);
      if (!prev || d < prev.d) m.set(no, { lat, lng, d });
    }
  };

  for (const n of osmNodes) {
    if (UNDERGROUND_MALL.test(`${n.desc ?? ''} ${n.name ?? ''}`)) continue;
    const no = extractExitNo(n);
    if (!no || !(n.lat > 30 && n.lng > 120)) continue;

    // 1. Prefer an explicitly named station in the OSM description when within 800 m.
    const namedKey = descStationKey(n.desc ?? '') ?? descStationKey(n.name ?? '');
    if (namedKey) {
      const targetKey = (STATION_ALIASES[namedKey] ?? [namedKey]).find(k => stationCoords[k]);
      if (targetKey) {
        const d = distM(stationCoords[targetKey], n);
        if (d <= 800) { add(targetKey, no, n.lat, n.lng, d); continue; }
      }
    }

    // 2. Otherwise assign to the closest station within maxDistM.
    let bestKey: string | null = null;
    let bestDist = maxDistM;
    for (const [k, pos] of stationList) {
      if (Math.abs(pos.lat - n.lat) > 0.007 || Math.abs(pos.lng - n.lng) > 0.009) continue;
      const d = distM(pos, n);
      if (d < bestDist) { bestDist = d; bestKey = k; }
    }
    if (bestKey) add(bestKey, no, n.lat, n.lng, bestDist);
  }

  const out: ExitsMap = {};
  for (const [key, m] of [...byStation.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out[key] = [...m.entries()]
      .sort(([a], [b]) => compareExitNo(a, b))
      .map(([no, v]) => [no, Math.round(v.lng * 1e5), Math.round(v.lat * 1e5)]);
  }
  return out;
}

/** Nearest exit number of `stationName` to `point` (within maxDistM), or null when unknown/too far.
 *  Looks up exact stationName first so same-name stations (e.g. 시청 vs 시청(대전), 신촌 vs 신촌(경의중앙선)) stay separate. */
export function nearestExit(exits: ExitsMap, stationName: string, point: LatLng, maxDistM = 1200): string | null {
  const list = exits[stationName] ?? exits[matchKey(stationName)];
  if (!list?.length) return null;
  let bestNo: string | null = null;
  let bestDist = maxDistM;
  for (const [no, lng5, lat5] of list) {
    const d = distM(point, { lng: lng5 / 1e5, lat: lat5 / 1e5 });
    if (d < bestDist) { bestDist = d; bestNo = no; }
  }
  return bestNo;
}
