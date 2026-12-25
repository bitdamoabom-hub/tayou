// Builds lib/subway-express.json: stations where express trains stop, per line, and lib/subway-express-services.json: stops per
// express service on lines with several (1호선's 급행·특급 and 경인·경부·경원 services, 경의중앙's two branches stop at different stations).
// Re-run when either source changes (the API yearly).
// - 1호선, 수인분당, 경의중앙, 경춘: 국토교통부 수도권 도시철도 급행노선 (data.go.kr 15122969, api.odcloud.kr, 2026-06-17 version),
//   one row per stop of each express service; a line's list is the union of its services.
// - 9호선: the weekday timetable (trains that skip stations), because the API's 9호선 service lacks 석촌·올림픽공원·마곡나루.
// - 공항철도 직통: in the services only, so it isn't shown or rung for where it passes, and no 급행 features (it has its own fare). It is the feeds'
//   "급행" (A1…): a 도착 of 7~13 s at the stations between, if any, against 44~60 s for the others (2026-12-25).
// - Left out: 4호선 (no express train in the feeds when checked on 2026-11-17; add it once one shows).
// Read-only on the DB; the timetable calls aren't counted in seoul_subway_tt. Usage: npm run import-subway-express [-- --dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { LINES } from '../lib/subway.ts';
import { ttUrl } from '../lib/subway-last.ts';
import { expressStopsFromRows, expressStopsFromTrains, type ExpressServices, type ExpressStops, type TtTrain } from '../lib/subway-express.ts';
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
  '서울역-인천공항2터미널': '', // 공항철도 직통: in `services` below
};
/** Rows the 2026-06-17 data lacks (청량리-신창's 급행구성순서 skips 1–11, 20, 22–25, 37): 청량리~남영, where it stops everywhere, and
 *  the gaps. 1–11 and 37 have exactly that many stations in between; 20 and 22–25 are the 경부선 급행 stops (코레일 정차역). */
const MISSING: Record<string, string[]> = {
  '청량리-신창': ['청량리(서울시립대입구)', '제기동', '신설동', '동묘앞', '동대문', '종로5가', '종로3가', '종각', '시청', '서울역', '남영',
    '금천구청', '금정', '군포', '의왕', '성균관대', '탕정'],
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
const rows = [...api.data, ...Object.entries(MISSING).flatMap(([급행명, names]) => names.map(역명 => ({ 급행명, 역명 })))];
const fromApi = expressStopsFromRows(rows, SERVICES, namesOf);
if (fromApi.unknown.length) throw new Error(`SERVICES에 없는 급행명: ${fromApi.unknown.join(', ')}`);
if (fromApi.unmatched.length) throw new Error(`역에 못 붙은 이름: ${fromApi.unmatched.join(', ')}`);
// Lines with more than one service (1호선, 경의중앙) get their stops per service.
const services: ExpressServices = {};
for (const line of new Set(Object.values(SERVICES).filter(Boolean))) {
  const names = Object.keys(SERVICES).filter(k => SERVICES[k] === line);
  if (names.length < 2) continue;
  services[line] = names.map(name => ({
    name, special: name.includes('(특급)'),
    stops: order(line, expressStopsFromRows(rows.filter(r => r.급행명 === name), SERVICES, namesOf).stops[line] ?? []),
  }));
}
// Named by what the feeds call its ends (서울).
services['1065'] = [{ name: '서울-인천공항2터미널(직통)', special: false, stops: ['서울역', '인천공항1터미널', '인천공항2터미널'] }];
for (const s of Object.values(services).flat()) if (!s.stops.length) throw new Error(`${s.name}: 정차역 없음`);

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
for (const [line, ss] of Object.entries(services)) for (const s of ss) console.log(`  ${LINES[line]?.name ?? line} ${s.name}: ${s.stops.join(' ')}`);
if (!dry) writeFileSync(new URL('../lib/subway-express.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
if (!dry) writeFileSync(new URL('../lib/subway-express-services.json', import.meta.url), JSON.stringify(services, null, 1) + '\n');
