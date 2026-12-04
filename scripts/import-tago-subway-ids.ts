// Writes lib/subway-tago-stations.json: TAGO 지하철정보 station id per (line, station) for the lines without real-time arrivals
// (인천1·2, 에버라인, 의정부, 김포골드, 진접), whose timetables come from TAGO (lib/subway-tago.ts). Reads subway_stations, writes
// nothing to the DB. ~100 TAGO calls. Usage: npm run import-tago-subway-ids
import { writeFileSync } from 'node:fs';
import { DJ1_LINE, DJ1_STATIONS } from '../lib/daejeon-subway.ts';
import { getSql } from '../lib/db.ts';
import { TT_LINES } from '../lib/subway-tago.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
const sql = getSql();
const base = (name: string) => name.replace(/\(.*\)$/, '').trim();
// Renamed stations TAGO knows by the new name (2026-11-20): 서구청 → 서해구청, 운동장·송담대 → 용인중앙시장.
const OVERRIDES: Record<string, string> = { '인천2호선|서구청': 'MTRICI2210', '에버라인선|운동장.송담대': 'MTREVE1Y120' };

const out: Record<string, Record<string, string>> = {};
const missing: string[] = [];
for (const [, l] of Object.entries(TT_LINES)) {
  out[l.master] = l.master === DJ1_LINE ? Object.fromEntries(DJ1_STATIONS.map(s => [s.name, s.tago])) : {};
  if (l.master === DJ1_LINE) continue;
  const rows = await sql`select name from subway_stations where ${l.master} = any(lines) order by name`;
  for (const { name } of rows) {
    if (OVERRIDES[`${l.master}|${name}`]) { out[l.master][name] = OVERRIDES[`${l.master}|${name}`]; continue; }
    const url = `https://apis.data.go.kr/1613000/SubwayInfo/GetKwrdFndSubwaySttnList?serviceKey=${KEY}&_type=json&numOfRows=50&pageNo=1&subwayStationName=${encodeURIComponent(base(name))}`;
    const j = await fetch(url).then(r => r.json()).catch(() => null);
    const items: { subwayStationId: string; subwayStationName: string }[] = [].concat(j?.response?.body?.items?.item ?? []);
    const hit = items.find(i => i.subwayStationId.startsWith(l.route) && i.subwayStationName === base(name))
      ?? items.find(i => i.subwayStationId.startsWith(l.route));
    if (hit) out[l.master][name] = hit.subwayStationId;
    else missing.push(`${l.master} ${name} → ${items.map(i => `${i.subwayStationName}/${i.subwayStationId}`).join(', ') || '없음'}`);
  }
}
writeFileSync('lib/subway-tago-stations.json', JSON.stringify(out, null, 1) + '\n');
console.log(Object.entries(out).map(([l, s]) => `${l} ${Object.keys(s).length}`).join(' · '));
if (missing.length) console.log('못 찾음:\n' + missing.join('\n'));
await sql.end();
