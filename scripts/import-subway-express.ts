// Builds lib/subway-express.json: stations where express trains stop, per line. Re-run when either source changes (the API yearly).
// - 1호선, 수인분당, 경의중앙, 경춘: 국토교통부 수도권 도시철도 급행노선 (data.go.kr 15122969, api.odcloud.kr, 2026-06-17 version),
//   one row per stop of each express service; a line's list is the union of its services.
// - 9호선: the weekday timetable (trains that skip stations), because the API's 9호선 service lacks 석촌·올림픽공원·마곡나루.
// - Left out: 공항철도 (the API's 직통 isn't in the realtime feeds; their AREX "급행" stops elsewhere) and 4호선 (no express train in the
//   feeds when checked on 2026-11-17; add it once one shows).
// Read-only on the DB; the timetable calls aren't counted in seoul_subway_tt. Usage: npm run import-subway-express [-- --dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { LINES } from '../lib/subway.ts';
import { ttUrl } from '../lib/subway-last.ts';
import { expressStopsFromRows, expressStopsFromTrains, type ExpressStops, type TtTrain } from '../lib/subway-express.ts';
import type { Graph } from '../lib/subway-graph.ts';

const API = 'https://api.odcloud.kr/api/15122969/v1/uddi:1ab2c9d1-7342-455b-9b9d-bdd337b78d1b';
/** 급행명 → line (subwayId); '' = left out. A name not here stops the import. */
const SERVICES: Record<string, string> = {
  '용산-동인천(급행)': '1001', '용산-동인천(특급)': '1001', '청량리-신창': '1001', '서울역-신창': '1001', '동두천-인천': '1001',
  '왕십리-고색': '1075',
  '문산-용문': '1063', '문산-서울역': '1063',
  '청량리-춘천': '1067',
  '중앙보훈병원-김포공항': '', // 9호선 comes from the timetable
  '불암산-오이도': '', // 4호선: no express in the feeds yet
  '서울역-인천공항2터미널': '', // 공항철도 직통: not in the feeds
};
const dry = process.argv.includes('--dry');
const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const namesOf = (line: string) => [...new Set(Object.values(g.stations).filter(s => s.line === line).map(s => s.name))];
const order = (line: string, names: string[]) => { const ns = namesOf(line); return [...names].sort((a, b) => ns.indexOf(a) - ns.indexOf(b)); };

// The API wants the key as issued (not URL-encoded).
const res = await fetch(`${API}?page=1&perPage=1000&serviceKey=${process.env.DATA_GO_KR_SERVICE_KEY}`);
if (!res.ok) throw new Error(`급행노선 API ${res.status}: ${(await res.text()).slice(0, 200)}`);
const api = (await res.json()) as { totalCount: number; data: { 급행명: string; 역명: string }[] };
if (api.data.length !== api.totalCount) throw new Error(`got ${api.data.length} of ${api.totalCount} rows`);
const fromApi = expressStopsFromRows(api.data, SERVICES, namesOf);
if (fromApi.unknown.length) throw new Error(`SERVICES에 없는 급행명: ${fromApi.unknown.join(', ')}`);
if (fromApi.unmatched.length) throw new Error(`역에 못 붙은 이름: ${fromApi.unmatched.join(', ')}`);

const out: ExpressStops = {};
for (const [line, names] of Object.entries(fromApi.stops)) out[line] = order(line, names);

// 9호선 from the timetable: ~80 calls.
const KEY = process.env.SEOUL_SUBWAY_ARRIVAL_KEY!;
type Row = { TRAIN_NO: string; ARRIVETIME: string; LEFTTIME: string };
const sql = getSql();
for (const line of ['1009']) {
  const st = await sql`select name, station_cd from subway_lines where line = ${LINES[line].tt} order by station_cd`;
  const trains = new Map<string, TtTrain>();
  const known = new Set<string>();
  let failed = 0;
  for (let i = 0; i < st.length; i += 8) {
    await Promise.all(st.slice(i, i + 8).flatMap(s => ([1, 2] as const).map(async inout => {
      const j = await fetch(ttUrl(KEY, s.station_cd, 1, inout)).then(r => r.json()).catch(() => null);
      const code = j?.SearchSTNTimeTableByIDService?.RESULT?.CODE ?? j?.RESULT?.CODE;
      if (code !== 'INFO-000' && code !== 'INFO-200') { failed++; return; }
      const rows: Row[] = j?.SearchSTNTimeTableByIDService?.row ?? [];
      if (rows.length) known.add(s.name);
      for (const r of rows) {
        const k = `${inout}|${r.TRAIN_NO}`;
        (trains.get(k) ?? trains.set(k, { no: r.TRAIN_NO, stops: [] }).get(k)!).stops.push({ name: s.name, t: r.LEFTTIME !== '00:00:00' ? r.LEFTTIME : r.ARRIVETIME });
      }
    })));
  }
  if (failed) throw new Error(`${failed} timetable calls failed; run again`);
  out[line] = order(line, expressStopsFromTrains(g, line, [...trains.values()], known));
}
await sql.end();

for (const [line, names] of Object.entries(out)) console.log(`${LINES[line]?.name ?? line}: 급행 정차 ${names.length}/${namesOf(line).length}\n  ${names.join(' ')}`);
if (!dry) writeFileSync(new URL('../lib/subway-express.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
