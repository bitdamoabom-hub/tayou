// Collects official subway station exit coordinates (lat/lng) via Kakao Local keyword search ("OO역 N번출구")
// into lib/subway-exits.json, covering all 수도권 + 대전 stations in lib/transit-graph.json.
// Results are cached incrementally in .cache/kakao-exits.json so re-runs cost zero API calls.
// Usage: node --env-file=.env scripts/import-subway-exits.ts [--refresh] [--dry]
import fs from 'node:fs';
import { compareExitNo } from '../lib/escalators.ts';
import { distM } from '../lib/geo.ts';
import { parseKakaoExit, sameStationKey, type ExitsMap, type ExitTuple } from '../lib/subway-exits.ts';
import { matchKey } from '../lib/subway-stations.ts';

const KEY = process.env.KAKAO_REST_API_KEY;
if (!KEY) {
  console.error('Missing KAKAO_REST_API_KEY in environment');
  process.exit(1);
}

const OUT = 'lib/subway-exits.json';
const GRAPH = 'lib/transit-graph.json';
const CACHE = '.cache/kakao-exits.json';
const OSM = '.cache/osm-subway-exits.json';
const REFRESH = process.argv.includes('--refresh');
const DRY = process.argv.includes('--dry');

const CONCURRENCY = 8;
const MAX_EXIT_NO = 25;

type KakaoDoc = { place_name?: string; category_name?: string; x?: string; y?: string; distance?: string };

const g = JSON.parse(fs.readFileSync(GRAPH, 'utf8')) as { subway: Record<string, [number, number]> };
const entries = Object.entries(g.subway);

// Count how many distinct stations share a matchKey (e.g. 시청 vs 시청(대전), 신촌 vs 신촌(경의중앙선))
const keyCounts = new Map<string, number>();
for (const [name] of entries) {
  const k = matchKey(name);
  keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
}

// Collect known sub-exits (e.g. "9-1", "8-2") from OSM cache so we also query Kakao for them
const knownSubExits = new Map<string, Set<string>>();
if (fs.existsSync(OSM)) {
  const osm = JSON.parse(fs.readFileSync(OSM, 'utf8')) as { elements?: { lat: number; lon: number; tags?: { ref?: string } }[] };
  for (const e of osm.elements ?? []) {
    const ref = e.tags?.ref?.trim();
    if (!ref || !/^\d{1,2}-\d{1,2}$/.test(ref)) continue;
    let bestName: string | null = null, bestD = 600;
    for (const [name, [lng5, lat5]] of entries) {
      const d = distM({ lng: lng5 / 1e5, lat: lat5 / 1e5 }, { lng: e.lon, lat: e.lat });
      if (d < bestD) { bestD = d; bestName = name; }
    }
    if (bestName) {
      let s = knownSubExits.get(bestName);
      if (!s) knownSubExits.set(bestName, (s = new Set()));
      s.add(ref);
    }
  }
}

const cache: Record<string, ExitTuple[]> = !REFRESH && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const saveCache = () => { fs.mkdirSync('.cache', { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(cache)); };

let apiCalls = 0;
async function kakaoSearch(query: string, lng: number, lat: number): Promise<KakaoDoc[]> {
  const url = `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(query)}&x=${lng}&y=${lat}&radius=650&size=15`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    apiCalls++;
    try {
      const r = await fetch(url, { headers: { Authorization: `KakaoAK ${KEY}` } });
      if (r.ok) {
        const d = (await r.json()) as { documents?: KakaoDoc[] };
        return d.documents ?? [];
      }
      if (r.status === 429 || r.status >= 500) {
        await new Promise(res => setTimeout(res, attempt * 500));
        continue;
      }
      return [];
    } catch {
      await new Promise(res => setTimeout(res, attempt * 500));
    }
  }
  return [];
}

/** Candidate Korean station names to search for a given transit-graph station name. */
function searchNames(name: string): string[] {
  const base = name.replace(/\([^)]*\)/g, '').trim();
  const paren = /\(([^)]+)\)/.exec(name)?.[1]?.trim();
  const out = new Set<string>();
  const add = (s: string) => {
    if (!s) return;
    out.add(s.endsWith('역') ? s : `${s}역`);
  };
  add(base);
  if (base.includes('.')) add(base.replace(/\./g, '·'));
  if (paren && !/^(대전|성산|경의중앙선|국립중앙박물관|무역센터|법원\.검찰청)$/.test(paren)) add(paren);
  if (base === '운동장.송담대') add('용인중앙시장');
  if (base === '자양') add('뚝섬유원지');
  if (base === '지제') add('평택지제');
  if (base === '화전') add('한국항공대');
  return [...out];
}

async function fetchStationExits(name: string, lng: number, lat: number): Promise<ExitTuple[]> {
  const myKey = matchKey(name.replace(/\([^)]*\)/g, ''));
  const wantLine = name.includes('(경의중앙선)') ? '경의중앙' : name.includes('(대전)') ? '대전' : null;
  const found = new Map<string, { lng5: number; lat5: number; d: number }>();

  const tryQuery = async (stnQuery: string, exitLabel: string): Promise<boolean> => {
    const docs = await kakaoSearch(`${stnQuery} ${exitLabel}번출구`, lng, lat);
    let hit = false;
    for (const doc of docs) {
      const place = doc.place_name ?? '';
      if (wantLine && !place.includes(wantLine)) continue;
      const parsed = parseKakaoExit(place, doc.category_name ?? '');
      if (!parsed || !sameStationKey(parsed.stationKey, myKey)) continue;
      if (parsed.no !== exitLabel && !parsed.no.startsWith(`${exitLabel}-`)) continue;
      const x = Number(doc.x), y = Number(doc.y);
      if (!(x > 120 && y > 30)) continue;
      const d = distM({ lng, lat }, { lng: x, lat: y });
      if (d > 550) continue;
      const prev = found.get(parsed.no);
      if (!prev || d < prev.d) found.set(parsed.no, { lng5: Math.round(x * 1e5), lat5: Math.round(y * 1e5), d });
      if (parsed.no === exitLabel) hit = true;
    }
    return hit;
  };

  for (const stnQuery of searchNames(name)) {
    let misses = 0;
    for (let n = 1; n <= MAX_EXIT_NO; n++) {
      const hit = await tryQuery(stnQuery, String(n));
      if (hit) {
        misses = 0;
      } else {
        misses++;
        if (n >= 3 && misses >= 3) break;
      }
    }
    if (found.size > 0) {
      // Check any known sub-exits (e.g. 9-1, 8-2) for this station
      for (const sub of knownSubExits.get(name) ?? []) {
        if (!found.has(sub)) await tryQuery(stnQuery, sub);
      }
      break;
    }
  }

  return [...found.entries()]
    .sort(([a], [b]) => compareExitNo(a, b))
    .map(([no, v]) => [no, v.lng5, v.lat5]);
}

const todo = entries.filter(([name]) => !cache[name]);
console.log(`Total stations: ${entries.length}, cached: ${entries.length - todo.length}, to fetch: ${todo.length}`);

let done = 0;
let cursor = 0;
async function worker() {
  while (cursor < todo.length) {
    const idx = cursor++;
    const [name, [lng5, lat5]] = todo[idx];
    cache[name] = await fetchStationExits(name, lng5 / 1e5, lat5 / 1e5);
    done++;
    if (done % 50 === 0 || done === todo.length) {
      saveCache();
      console.log(`Progress: ${done}/${todo.length} (API calls: ${apiCalls})`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
if (todo.length) saveCache();

// Build output map: use matchKey when unique, exact name when multiple stations share a matchKey.
const out: ExitsMap = {};
let stationsWithExits = 0, totalExits = 0;
const missing: string[] = [];

for (const [name] of [...entries].sort((a, b) => a[0].localeCompare(b[0]))) {
  const list = cache[name] ?? [];
  if (!list.length) { missing.push(name); continue; }
  const k = matchKey(name);
  const storeKey = (keyCounts.get(k) ?? 0) > 1 ? name : k;
  out[storeKey] = list;
  // Mirror Seoul/Daejeon/Isu aliases when unambiguous
  if (storeKey === '총신대입구' && !out['이수']) out['이수'] = list;
  if (storeKey === '자양' && !out['뚝섬유원지']) out['뚝섬유원지'] = list;
  stationsWithExits++;
  totalExits += list.length;
}

const json = JSON.stringify(out);
console.log(`Done! Stations with exits: ${stationsWithExits}/${entries.length}, Total exits: ${totalExits}, API calls: ${apiCalls}, JSON: ${(json.length / 1024).toFixed(1)} KB`);
if (missing.length) console.log(`Missing (${missing.length}):`, missing.slice(0, 30).join(', '));

if (!DRY) {
  fs.writeFileSync(OUT, json);
  console.log(`Wrote ${OUT}`);
}
