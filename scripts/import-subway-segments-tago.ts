// Adds the lines outside 1~9호선 to lib/subway-segments.json from the TAGO timetable (국토교통부 SubwayInfo): the Seoul timetable
// API has only 1~9호선. TAGO rows carry no train number, so a run A→B is the median gap from each departure at A to the first
// arrival at B after it (pairedRun). Keys already in the file are kept. ~330 searches + ~660 timetables on DATA_GO_KR_SERVICE_KEY.
// Re-run after import-subway-segments (which rewrites the file with 1~9호선 only). Usage: npm run import-subway-segments-tago [-- --dry]
import { readFileSync, writeFileSync } from 'node:fs';
import type { Graph } from '../lib/subway-graph.ts';
import { medianDwell, pairedRun, tagoName, tagoSeconds, tagoToward, type Times } from '../lib/subway-segments.ts';
import { LINES } from '../lib/subway.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded: appended raw, never printed
const BASE = 'https://apis.data.go.kr/1613000/SubwayInfo';
const DRY = process.argv.includes('--dry');
const ROUTE: Record<string, string> = { // subwayRouteName as TAGO sent it on 2026-11-18 → our line id
  경의중앙: '1063', 공항: '1065', 경춘: '1067', 수인분당: '1075', 신분당: '1077', 경강: '1081', 우이신설: '1092', 서해선: '1093', 신림선: '1094', 'GTX-A': '1032',
};
const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const OUT = new URL('../lib/subway-segments.json', import.meta.url);
const old: Times = JSON.parse(readFileSync(OUT, 'utf8'));

type Item = Record<string, string>;
let calls = 0, failed = 0;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
/** One call, retried with backoff: TAGO answers too many calls per second with an error body (returnReasonCode 23), not items. */
async function get(op: string, q: Record<string, string>): Promise<{ items: Item[]; total: number }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    calls++;
    const j = await fetch(`${BASE}/${op}?serviceKey=${KEY}&_type=json&${new URLSearchParams(q)}`).then(r => r.json()).catch(() => null) as any;
    const body = j?.response?.body;
    if (body) { const i = body.items?.item; return { items: i ? (Array.isArray(i) ? i : [i]) : [], total: Number(body.totalCount ?? 0) }; }
    await sleep(500 * 2 ** attempt);
  }
  failed++;
  return { items: [], total: 0 };
}
async function inBatches<T>(xs: T[], f: (x: T) => Promise<void>) { // one at a time: the key allows only a few calls per second
  for (const x of xs) { await f(x); await sleep(100); }
}

// 1. Our station id → TAGO station id, one search per name.
const ids = Object.keys(g.stations).filter(id => Object.values(ROUTE).includes(g.stations[id].line));
const tagoOf = new Map<string, string>();
await inBatches([...new Set(ids.map(id => tagoName(g.stations[id].name)))], async name => {
  const { items } = await get('GetKwrdFndSubwaySttnList', { subwayStationName: name, numOfRows: '100', pageNo: '1' });
  for (const id of ids) if (tagoName(g.stations[id].name) === name) {
    const hit = items.find(x => ROUTE[x.subwayRouteName] === g.stations[id].line && tagoName(x.subwayStationName ?? '') === name);
    if (hit) tagoOf.set(id, hit.subwayStationId);
  }
});

// 2. Weekday timetable both ways at every matched station.
type Row = { dep: number | null; arr: number | null; end: string };
const tt = new Map<string, Row[]>(); // `${our id}|U` / `|D`
await inBatches([...tagoOf].flatMap(([id, tid]) => (['U', 'D'] as const).map(ud => ({ id, tid, ud }))), async ({ id, tid, ud }) => {
  const rows: Row[] = [];
  for (let page = 1; ; page++) {
    const { items, total } = await get('GetSubwaySttnAcctoSchdulList',
      { subwayStationId: tid, dailyTypeCode: '01', upDownTypeCode: ud, numOfRows: '1000', pageNo: String(page) });
    rows.push(...items.map(x => ({ dep: tagoSeconds(x.depTime ?? ''), arr: tagoSeconds(x.arrTime ?? ''), end: x.endSubwayStationNm ?? '' })));
    if (!items.length || page * 1000 >= total) break;
  }
  tt.set(`${id}|${ud}`, rows);
});

// 3. Every graph edge of these lines. Rows are picked one by one by their terminal (tagoToward), from U and D together:
//    on some lines each list holds both directions.
const rowsAt = (id: string): Row[] => [...new Map([...(tt.get(`${id}|U`) ?? []), ...(tt.get(`${id}|D`) ?? [])].map(r => [`${r.dep}|${r.arr}|${r.end}`, r])).values()];
const towardMemo = new Map<string, boolean>();
const toward = (a: string, updn: string, end: string) => {
  const k = `${a}|${updn}|${end}`;
  return towardMemo.get(k) ?? towardMemo.set(k, tagoToward(g, a, updn, end)).get(k)!;
};
const run: Record<string, number> = {}, dwell: Record<string, number> = {};
const stat = new Map<string, { edges: number; filled: number }>();
for (const [key, nexts] of Object.entries(g.next)) {
  const [a, updn] = key.split('|');
  const line = g.stations[a]?.line;
  if (!ids.includes(a)) continue;
  const st = stat.get(line) ?? stat.set(line, { edges: 0, filled: 0 }).get(line)!;
  st.edges += nexts.length;
  const rowsA = rowsAt(a).filter(r => toward(a, updn, r.end));
  const dw = medianDwell(rowsA);
  if (dw !== null) dwell[key] = dw;
  const deps = rowsA.flatMap(r => (r.dep === null ? [] : [r.dep]));
  for (const b of nexts) {
    const arrs = rowsAt(b).filter(r => toward(a, updn, r.end)).flatMap(r => (r.arr === null ? [] : [r.arr]));
    const sec = pairedRun(deps, arrs);
    if (sec !== null) { run[`${a}>${b}`] = sec; st.filled++; }
  }
}

console.log(`calls ${calls} (failed ${failed}), stations matched ${tagoOf.size}/${ids.length}`);
const missed = ids.filter(id => !tagoOf.has(id)).map(id => `${LINES[g.stations[id].line]?.name} ${g.stations[id].name}`);
if (missed.length) console.log(`not found in TAGO: ${missed.join(', ')}`);
for (const [line, s] of [...stat].sort()) console.log(`${line} ${LINES[line]?.name}: ${s.filled}/${s.edges} edges`);
const idOf = (name: string, line: string) => ids.find(id => g.stations[id].name === name && g.stations[id].line === line);
for (const [x, y, line, want] of [['선릉', '선정릉', '1075', 90], ['공덕', '효창공원앞', '1063', 120], ['공덕', '서강대', '1063', 150], ['신사', '논현', '1077', 69]] as const) {
  console.log(`check ${x}→${y}: ${run[`${idOf(x, line)}>${idOf(y, line)}`] ?? '-'}s (hand-checked 2026-11-18: ${want}s)`);
}

const sortObj = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([p], [q]) => p.localeCompare(q)));
const merged = { run: sortObj({ ...run, ...old.run }), dwell: sortObj({ ...dwell, ...old.dwell }) }; // existing keys win
if (DRY) console.log(`--dry: would add ${Object.keys(merged.run).length - Object.keys(old.run).length} runs, ${Object.keys(merged.dwell).length - Object.keys(old.dwell).length} dwells`);
else { writeFileSync(OUT, JSON.stringify(merged) + '\n'); console.log(`wrote ${OUT.pathname}`); }
