// Builds subway_stations rows from 서울시 역사마스터 (one row per station per line) and the real-time API's station names.
// Spec §6-2. Used by scripts/import-subway-stations.ts.

/** Lines the real-time arrival API doesn't cover: stations on only these get realtime = false. */
export const NO_REALTIME = ['인천1호선', '인천2호선', '에버라인선', '의정부선', '김포골드라인', '진접선'];

/** Joins a station's real-time names in api_name (live names can hold commas: "남한산성입구(성남법원,검찰청)"). */
export const API_NAME_SEP = '|';

export type MasterRow = { BLDN_NM: string; ROUTE: string; LAT: string; LOT: string };
export type SubwayStationRow = { name: string; apiName: string; lines: string[]; realtime: boolean; lat: number; lng: number };

/** Same station across the two sources: "천호(풍납토성)" = "천호", "4.19 민주묘지" = "4·19민주묘지", "서울역" = "서울". */
export function matchKey(name: string): string {
  const k = name.replace(/\(.*\)$/, '').replace(/[\s.·]/g, '');
  return k === '서울역' ? '서울' : k;
}

/**
 * aliases: real-time name → 역사마스터 name, for pairs matchKey can't see ("응암순환(상선)" → "응암"); an aliased name only goes there.
 * apiName is every real-time name of the station, joined by API_NAME_SEP: the API splits some stations by line ("올림픽공원" 9호선, "올림픽공원(한국체대)" 5호선).
 */
export function buildStations(master: MasterRow[], realtimeNames: string[], aliases: Record<string, string>): { rows: SubwayStationRow[]; unmatched: string[] } {
  const groups = new Map<string, MasterRow[]>();
  for (const r of master) (groups.get(r.BLDN_NM) ?? groups.set(r.BLDN_NM, []).get(r.BLDN_NM)!).push(r);

  const rtNames = [...new Set(realtimeNames)];
  const byKey = new Map<string, string[]>();
  for (const n of rtNames) if (!(n in aliases)) (byKey.get(matchKey(n)) ?? byKey.set(matchKey(n), []).get(matchKey(n))!).push(n);
  const used = new Set<string>();

  const rows = [...groups].map(([name, rs]) => {
    const names = [...(byKey.get(matchKey(name)) ?? []), ...rtNames.filter(n => aliases[n] === name)];
    names.forEach(n => used.add(n));
    const apiName = names.length ? names.join(API_NAME_SEP) : name;
    const lines = [...new Set(rs.map(r => r.ROUTE))];
    const avg = (f: (r: MasterRow) => string) => rs.reduce((s, r) => s + Number(f(r)), 0) / rs.length;
    return { name, apiName, lines, realtime: lines.some(l => !NO_REALTIME.includes(l)), lat: avg(r => r.LAT), lng: avg(r => r.LOT) };
  });
  return { rows, unmatched: rtNames.filter(n => !used.has(n)) };
}
