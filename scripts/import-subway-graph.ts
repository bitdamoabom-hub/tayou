// Builds lib/subway-graph.json from the arrival ALL feed (previous/next station ids) and the position feed (which way
// updnLine 0/1 points on each line). Rounds are merged with the existing file, since one snapshot misses edges where no
// train happens to be. Reads subway_stations only. Usage: npm run import-subway-graph -- [rounds=3] [gapSec=120]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DJ1_GRAPH } from '../lib/daejeon-subway.ts';
import { getSql } from '../lib/db.ts';
import { API_NAME_SEP } from '../lib/subway-stations.ts';
import { buildGraph, JINJEOP, mergeGraphs, positionUrl, POSITION_LINES, type ArrivalRow, type Graph, type PositionRow } from '../lib/subway-graph.ts';

const ARR = process.env.SEOUL_SUBWAY_ARRIVAL_KEY!, POS = process.env.SEOUL_SUBWAY_POSITION_KEY!;
const OUT = new URL('../lib/subway-graph.json', import.meta.url);
const [rounds = 3, gapSec = 120] = process.argv.slice(2).map(Number);

const sql = getSql();
const nameRows = await sql`select name, api_name from subway_stations`;
await sql.end();
const byApi = new Map<string, string>();
for (const r of nameRows) for (const api of String(r.api_name).split(API_NAME_SEP)) byApi.set(api, r.name);

const json = async (url: string) => (await fetch(url)).json() as Promise<any>;
let graph: Graph = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { stations: {}, next: {}, express: [], posUpdn: {} };
const posIds = new Set<string>();
const unnamed = new Set<string>();

for (let i = 0; i < rounds; i++) {
  if (i) await new Promise(r => setTimeout(r, gapSec * 1000));
  const rows: ArrivalRow[] = [];
  // The feed holds ~3,000 rows and gives at most 1,000 per call: page until its total.
  for (let start = 0, total = 1; start < total; start += 1000) {
    const j = await json(`http://swopenapi.seoul.go.kr/api/subway/${ARR}/json/realtimeStationArrival/${start}/${start + 999}/ALL`);
    total = j.errorMessage?.total ?? 0;
    rows.push(...(j.realtimeArrivalList ?? []));
  }
  const positions: PositionRow[] = [];
  for (const line of Object.values(POSITION_LINES)) positions.push(...((await json(positionUrl(POS, line))).realtimePositionList ?? []));
  for (const p of positions) posIds.add(p.statnId);
  for (const r of rows) if (!byApi.has(r.statnNm)) unnamed.add(r.statnNm);
  graph = mergeGraphs(graph, buildGraph(rows, positions, api => byApi.get(api)));
  console.log(`round ${i + 1}/${rounds}: arrival rows ${rows.length}, trains ${positions.length}`);
}

graph = mergeGraphs(mergeGraphs(graph, JINJEOP), DJ1_GRAPH); // not in the feeds
// Sorted keys so re-runs give small diffs.
const sortObj = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
writeFileSync(OUT, JSON.stringify({ stations: sortObj(graph.stations), next: sortObj(graph.next), express: graph.express, posUpdn: sortObj(graph.posUpdn) }) + '\n');

const edges = Object.values(graph.next).reduce((n, v) => n + v.length, 0);
console.log(`stations ${Object.keys(graph.stations).length}, edges ${edges}, express stops ${graph.express.length}`);
console.log('posUpdn', JSON.stringify(graph.posUpdn));
const noDir = Object.keys(POSITION_LINES).filter(l => !graph.posUpdn[l]);
if (noDir.length) console.log(`lines without posUpdn (run again later): ${noDir.join(', ')}`);
if (unnamed.size) console.log(`real-time names with no station: ${[...unnamed].join(', ')}`);
const missing = [...posIds].filter(id => !graph.stations[id]);
if (missing.length) console.log(`position statnIds missing from the graph: ${missing.join(', ')}`);
