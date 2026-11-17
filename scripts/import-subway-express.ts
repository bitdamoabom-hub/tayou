// Builds lib/subway-express.json: stations where express trains stop on 9호선, from the weekday timetable. A train that skips
// stations between its first and last stop is express (lib/subway-express.ts). 1호선 is left out: its timetable lists only local
// runs on the 경인 side (K1037 "D" stops at both 구로 and 구일) and the 경부 express platforms at 구로·신도림 sit under other
// station codes, so the result misses most stops (2026-11-17). Other lines' timetables are empty (경의중앙·수인분당·공항철도).
// ~80 timetable calls, read-only on the DB (not counted in seoul_subway_tt, the counter doesn't move).
// Re-run when timetables change, or after import-subway-graph. Usage: npm run import-subway-express [-- --dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { LINES } from '../lib/subway.ts';
import { ttUrl } from '../lib/subway-last.ts';
import { expressStopsFromTrains, type ExpressStops, type TtTrain } from '../lib/subway-express.ts';
import type { Graph } from '../lib/subway-graph.ts';

const KEY = process.env.SEOUL_SUBWAY_ARRIVAL_KEY!;
const LINE_IDS = ['1009'];
const dry = process.argv.includes('--dry');
const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
type Row = { TRAIN_NO: string; ARRIVETIME: string; LEFTTIME: string };

const sql = getSql();
const out: ExpressStops = {};
for (const line of LINE_IDS) {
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
        const t = r.LEFTTIME !== '00:00:00' ? r.LEFTTIME : r.ARRIVETIME;
        const k = `${inout}|${r.TRAIN_NO}`;
        (trains.get(k) ?? trains.set(k, { no: r.TRAIN_NO, stops: [] }).get(k)!).stops.push({ name: s.name, t });
      }
    })));
  }
  if (failed) throw new Error(`${failed} timetable calls failed; run again`);
  const order = new Map(st.map((s, i) => [s.name as string, i]));
  out[line] = expressStopsFromTrains(g, line, [...trains.values()], known).sort((a, b) => order.get(a)! - order.get(b)!);
  console.log(`${LINES[line].name}: 역 ${st.length} · 시간표 있는 역 ${known.size} · 열차 ${trains.size} · 급행 정차 ${out[line].length}\n  ${out[line].join(' ')}`);
}
await sql.end();
if (!dry) writeFileSync(new URL('../lib/subway-express.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
