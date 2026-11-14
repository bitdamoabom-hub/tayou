// Builds subway_stations rows from 서울시 역사마스터 (one row per station per line) and the real-time API's station names.
// Spec §6-2. Used by scripts/import-subway-stations.ts.

/** Lines the real-time arrival API doesn't cover: stations on only these get realtime = false. */
export const NO_REALTIME = ['인천1호선', '인천2호선', '에버라인선', '의정부선', '김포골드라인', '진접선'];

export type MasterRow = { BLDN_NM: string; ROUTE: string; LAT: string; LOT: string };
export type SubwayStationRow = { name: string; apiName: string; lines: string[]; realtime: boolean; lat: number; lng: number };

/** Same station across the two sources: "천호(풍납토성)" = "천호", "4.19 민주묘지" = "4·19민주묘지", "서울역" = "서울". */
export function matchKey(name: string): string {
  const k = name.replace(/\(.*\)$/, '').replace(/[\s.·]/g, '');
  return k === '서울역' ? '서울' : k;
}

/** aliases: real-time name → 역사마스터 name, for pairs matchKey can't see ("응암순환(상선)" → "응암"). */
export function buildStations(master: MasterRow[], realtimeNames: string[], aliases: Record<string, string>): { rows: SubwayStationRow[]; unmatched: string[] } {
  const groups = new Map<string, MasterRow[]>();
  for (const r of master) (groups.get(r.BLDN_NM) ?? groups.set(r.BLDN_NM, []).get(r.BLDN_NM)!).push(r);

  const rtNames = [...new Set(realtimeNames)];
  const byKey = new Map(rtNames.map(n => [matchKey(n), n]));
  const byAlias = new Map(Object.entries(aliases).map(([rt, name]) => [name, rt]));
  const used = new Set<string>();

  const rows = [...groups].map(([name, rs]) => {
    const apiName = byKey.get(matchKey(name)) ?? (byAlias.has(name) && rtNames.includes(byAlias.get(name)!) ? byAlias.get(name)! : name);
    used.add(apiName);
    const lines = [...new Set(rs.map(r => r.ROUTE))];
    const avg = (f: (r: MasterRow) => string) => rs.reduce((s, r) => s + Number(f(r)), 0) / rs.length;
    return { name, apiName, lines, realtime: lines.some(l => !NO_REALTIME.includes(l)), lat: avg(r => r.LAT), lng: avg(r => r.LOT) };
  });
  return { rows, unmatched: rtNames.filter(n => !used.has(n)) };
}
