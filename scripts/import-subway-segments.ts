// Builds lib/subway-segments.json: scheduled stop-to-stop and dwell times (weekday timetable) for every graph edge, the
// start values of the live collector's ETA. ~1,500 timetable calls (counted as seoul_subway_tt). Re-run when timetables
// change (about once or twice a year) or after import-subway-graph. Usage: npm run import-subway-segments
// It rewrites the file with 1~9호선 only: run import-subway-segments-tago after it for the other lines.
// scripts/data/subway-measured-runs.json (measured from the position feed) wins over both timetables.
import { readFileSync, writeFileSync } from 'node:fs';
import { countCall, getSql, SUBWAY_TT_LIMIT } from '../lib/db.ts';
import { LINES } from '../lib/subway.ts';
import { ttUrl } from '../lib/subway-last.ts';
import { inoutOf } from '../lib/subway-tt.ts';
import { DJ1_RUN } from '../lib/daejeon-subway.ts';
import { directionsAt, JINJEOP_RUN, stationIds, type Graph } from '../lib/subway-graph.ts';
import { segmentTimes, ttSeconds, type Times, type TtStop } from '../lib/subway-segments.ts';

const KEY = process.env.SEOUL_SUBWAY_ARRIVAL_KEY!;
const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const measured: Times = JSON.parse(readFileSync(new URL('./data/subway-measured-runs.json', import.meta.url), 'utf8'));
const OUT = new URL('../lib/subway-segments.json', import.meta.url);
const lineOfTt = new Map(Object.entries(LINES).map(([id, l]) => [l.tt, id]));
const graphLines = new Set(Object.values(g.stations).map(s => s.line));

const sql = getSql();
const rows = (await sql`select name, line, station_cd from subway_lines`).filter(r => graphLines.has(lineOfTt.get(r.line) ?? ''));
const jobs = rows.flatMap(r => ([1, 2] as const).map(inout => ({ name: r.name as string, line: lineOfTt.get(r.line)!, cd: r.station_cd as string, inout })));
if ((await countCall(sql, 'seoul_subway_tt', jobs.length)) > SUBWAY_TT_LIMIT) throw new Error('timetable daily limit reached');

const stops: TtStop[] = [];
const noTimetable = new Map<string, number>();
let failed = 0;
for (let i = 0; i < jobs.length; i += 8) {
  await Promise.all(jobs.slice(i, i + 8).map(async j => {
    const id = stationIds(g, j.name).find(x => g.stations[x].line === j.line);
    const updn = id && directionsAt(g, id).find(d => inoutOf(d) === j.inout);
    if (!id || !updn) return;
    try {
      const body = await (await fetch(ttUrl(KEY, j.cd, 1, j.inout))).json() as any;
      const tt = body?.SearchSTNTimeTableByIDService?.row ?? [];
      if (!tt.length) noTimetable.set(j.line, (noTimetable.get(j.line) ?? 0) + 1);
      for (const r of tt) stops.push({ statnId: id, updn, trainNo: r.TRAIN_NO, arrive: ttSeconds(r.ARRIVETIME), leave: ttSeconds(r.LEFTTIME) });
    } catch { failed++; }
  }));
}
await sql.end();

const t = segmentTimes(stops, g);
const sortObj = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
writeFileSync(OUT, JSON.stringify({ run: sortObj({ ...JINJEOP_RUN, ...DJ1_RUN, ...t.run, ...measured.run }), dwell: sortObj({ ...t.dwell, ...measured.dwell }) }) + '\n'); // 진접선, 대전: not in the Seoul timetable

console.log(`calls ${jobs.length} (failed ${failed}), timetable rows ${stops.length}, runs ${Object.keys(t.run).length}, dwells ${Object.keys(t.dwell).length}`);
for (const line of [...graphLines].sort()) {
  const edges = Object.entries(g.next).filter(([k]) => g.stations[k.split('|')[0]]?.line === line).reduce((n, [, v]) => n + v.length, 0);
  const filled = Object.keys(t.run).filter(k => g.stations[k.split('>')[0]]?.line === line).length;
  console.log(`${line} ${LINES[line]?.name ?? ''}: ${filled}/${edges} edges${noTimetable.has(line) ? `, ${noTimetable.get(line)} empty timetables` : ''}`);
}
