// Builds subway_stations rows from 서울시 역사마스터 (one row per station per line) and the real-time API's station names.
// Spec §6-2. Used by scripts/import-subway-stations.ts.

/** Lines the real-time arrival API doesn't cover: stations on only these get realtime = false. */
export const NO_REALTIME = ['인천1호선', '인천2호선', '에버라인선', '의정부선', '김포골드라인', '진접선', '대전1호선'];

/** Joins a station's real-time names in api_name (live names can hold commas: "남한산성입구(성남법원,검찰청)"). */
export const API_NAME_SEP = '|';

export type MasterRow = { BLDN_NM: string; ROUTE: string; LAT: string; LOT: string };
export type SubwayStationRow = { name: string; apiName: string; lines: string[]; realtime: boolean; lat: number; lng: number };

/** Same station across the two sources: "천호(풍납토성)" = "천호", "4.19 민주묘지" = "4·19민주묘지", "서울역" = "서울". (대전) stays: that
 *  station only shares its name with a Seoul one (lib/daejeon-subway.ts). */
export function matchKey(name: string): string {
  const k = name.replace(/\((?!대전\)).*\)$/, '').replace(/[\s.·]/g, '');
  return k === '서울역' ? '서울' : k;
}

/** 역사마스터 name fixes: GTX-A's 서울역 is listed as "서울"; the 경의중앙선 신촌 is a separate station ~300 m from 2호선 신촌. */
export function fixMaster(r: MasterRow): MasterRow {
  const name = r.BLDN_NM === '서울' ? '서울역' : r.BLDN_NM === '신촌' && r.ROUTE === '경의중앙선' ? '신촌(경의중앙선)' : r.BLDN_NM;
  return name === r.BLDN_NM ? r : { ...r, BLDN_NM: name };
}

/**
 * aliases: real-time name → 역사마스터 name, for pairs matchKey can't see ("응암순환(상선)" → "응암").
 * Each real-time name goes to one station: its alias, else the station of the same name, else the shortest same-key name.
 * apiName is every real-time name of the station, joined by API_NAME_SEP: the API splits some stations by line ("올림픽공원" 9호선, "올림픽공원(한국체대)" 5호선).
 */
export function buildStations(master: MasterRow[], realtimeNames: string[], aliases: Record<string, string>): { rows: SubwayStationRow[]; unmatched: string[] } {
  const groups = new Map<string, MasterRow[]>();
  for (const r of master) (groups.get(r.BLDN_NM) ?? groups.set(r.BLDN_NM, []).get(r.BLDN_NM)!).push(r);

  const byKey = new Map<string, string[]>(); // matchKey → station names
  for (const g of groups.keys()) (byKey.get(matchKey(g)) ?? byKey.set(matchKey(g), []).get(matchKey(g))!).push(g);
  const rtNames = [...new Set(realtimeNames)];
  const stationOf = new Map<string, string>();
  for (const n of rtNames) {
    const cands = byKey.get(matchKey(n)) ?? [];
    const t = n in aliases ? (groups.has(aliases[n]) ? aliases[n] : undefined)
      : cands.includes(n) ? n : [...cands].sort((a, b) => a.length - b.length)[0];
    if (t) stationOf.set(n, t);
  }

  const rows = [...groups].map(([name, rs]) => {
    const names = rtNames.filter(n => stationOf.get(n) === name);
    const apiName = names.length ? names.join(API_NAME_SEP) : name;
    const lines = [...new Set(rs.map(r => r.ROUTE))];
    const avg = (f: (r: MasterRow) => string) => rs.reduce((s, r) => s + Number(f(r)), 0) / rs.length;
    return { name, apiName, lines, realtime: lines.some(l => !NO_REALTIME.includes(l)), lat: avg(r => r.LAT), lng: avg(r => r.LOT) };
  });
  return { rows, unmatched: rtNames.filter(n => !stationOf.has(n)) };
}

export type LineInfoRow = { STATION_CD: string; STATION_NM: string; LINE_NUM: string };

/**
 * Timetable station codes (SearchSTNBySubwayLineInfo) → our stations, same rule as buildStations: the override
 * ("역명|LINE_NUM" → station), else the station of the same name, else the shortest same-key name. One code per (station, line).
 */
export function buildLineCodes(rows: LineInfoRow[], stationNames: string[], overrides: Record<string, string>):
  { rows: { name: string; line: string; stationCd: string }[]; unmatched: string[] } {
  const byKey = new Map<string, string[]>();
  for (const n of stationNames) (byKey.get(matchKey(n)) ?? byKey.set(matchKey(n), []).get(matchKey(n))!).push(n);
  const out: { name: string; line: string; stationCd: string }[] = [];
  const unmatched: string[] = [];
  for (const r of rows) {
    const cands = byKey.get(matchKey(r.STATION_NM)) ?? [];
    const o = overrides[`${r.STATION_NM}|${r.LINE_NUM}`];
    const name = o ? (stationNames.includes(o) ? o : undefined) : cands.includes(r.STATION_NM) ? r.STATION_NM : [...cands].sort((a, b) => a.length - b.length)[0];
    if (!name) { unmatched.push(`${r.STATION_NM} ${r.LINE_NUM}`); continue; }
    if (!out.some(x => x.name === name && x.line === r.LINE_NUM)) out.push({ name, line: r.LINE_NUM, stationCd: r.STATION_CD });
  }
  return { rows: out, unmatched };
}
