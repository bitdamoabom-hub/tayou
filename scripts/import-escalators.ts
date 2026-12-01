// Imports 국토교통부 전국 도시광역철도 역사 에스컬레이터 현황 (.xlsx) + OSM subway_entrance coords into lib/subway-escalators.json.
// Usage:
//   npm run import-escalators -- [--xlsx path] [--osm path] [--dry]
// Default paths: .cache/escalators.xlsx and .cache/osm-subway-exits.json (gitignored).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { attachExitCoords, buildEscalators, type OsmExitNode, type RawEscalatorRow } from '../lib/escalators.ts';
import type { LatLng } from '../lib/geo.ts';
import { matchKey } from '../lib/subway-stations.ts';

const OUT = 'lib/subway-escalators.json';
const GRAPH = 'lib/transit-graph.json';

function argVal(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

/** Minimal ZIP reader (Central Directory + deflate/stored) so reading .xlsx needs zero external npm deps. */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  // Locate End of Central Directory signature (0x06054b50)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid ZIP/xlsx file');
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdEntries = buf.readUInt16LE(eocd + 10);
  let p = cdOffset;
  for (let i = 0; i < cdEntries; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== 'xl/sharedStrings.xml' && name !== 'xl/worksheets/sheet1.xml') continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    entries.set(name, method === 8 ? zlib.inflateRawSync(raw) : raw);
  }
  return entries;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function colIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    let text = '';
    let tm: RegExpExecArray | null;
    tRe.lastIndex = 0;
    while ((tm = tRe.exec(m[1]))) text += unescapeXml(tm[1]);
    out.push(text);
  }
  return out;
}

function parseSheetRows(xml: string, ss: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRe = /<c\b([^/>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml))) {
    const arr = new Array<string>(17).fill('');
    let cm: RegExpExecArray | null;
    cellRe.lastIndex = 0;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1];
      const body = cm[2] ?? '';
      const refM = /\br="([A-Z]+\d+)"/.exec(attrs);
      if (!refM) continue;
      const idx = colIndex(refM[1]);
      if (idx < 0 || idx >= 17) continue;
      const typeM = /\bt="([^"]+)"/.exec(attrs);
      const t = typeM?.[1];
      if (t === 's') {
        const vm = /<v>(\d+)<\/v>/.exec(body);
        if (vm) arr[idx] = ss[Number(vm[1])] ?? '';
      } else if (t === 'inlineStr') {
        const tm = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body);
        if (tm) arr[idx] = unescapeXml(tm[1]);
      } else {
        const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (vm) arr[idx] = unescapeXml(vm[1]);
      }
    }
    rows.push(arr);
  }
  return rows;
}

function loadXlsxRows(path: string): RawEscalatorRow[] {
  const entries = readZipEntries(fs.readFileSync(path));
  const ssXml = entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const sheetXml = entries.get('xl/worksheets/sheet1.xml')?.toString('utf8');
  if (!sheetXml) throw new Error('xl/worksheets/sheet1.xml not found in xlsx');
  const ss = ssXml ? parseSharedStrings(ssXml) : [];
  const raw = parseSheetRows(sheetXml, ss).slice(1); // drop header row
  return raw.map(r => ({
    operator: r[0],
    line: r[1],
    station: r[2],
    manageNo: r[3],
    dir: r[4],
    exit: r[5],
    startSide: r[6],
    startFloor: r[7],
    startLoc: r[8],
    endSide: r[9],
    endFloor: r[10],
    endLoc: r[11],
    status: r[12],
    note: r[16],
  }));
}

function loadStationCoords(): Record<string, LatLng> {
  const g = JSON.parse(fs.readFileSync(GRAPH, 'utf8')) as { subway: Record<string, [number, number]> };
  const coords: Record<string, LatLng> = {};
  for (const [name, [lng5, lat5]] of Object.entries(g.subway)) {
    const pos = { lat: lat5 / 1e5, lng: lng5 / 1e5 };
    const k = matchKey(name);
    if (!coords[k]) coords[k] = pos;
  }
  // Known station aliases
  if (coords['뚝섬유원지'] && !coords['자양']) coords['자양'] = coords['뚝섬유원지'];
  if (coords['자양'] && !coords['뚝섬유원지']) coords['뚝섬유원지'] = coords['자양'];
  if (coords['총신대입구'] && !coords['이수']) coords['이수'] = coords['총신대입구'];
  if (coords['이수'] && !coords['총신대입구']) coords['총신대입구'] = coords['이수'];
  return coords;
}

function loadOsmNodes(path: string): OsmExitNode[] {
  if (!fs.existsSync(path)) return [];
  const d = JSON.parse(fs.readFileSync(path, 'utf8')) as { elements?: { lat: number; lon: number; tags?: { ref?: string; name?: string } }[] };
  return (d.elements ?? []).map(e => ({ lat: e.lat, lng: e.lon, ref: e.tags?.ref, name: e.tags?.name }));
}

const xlsxPath = argVal('--xlsx', '.cache/escalators.xlsx');
const osmPath = argVal('--osm', '.cache/osm-subway-exits.json');
const dry = process.argv.includes('--dry');

const rawRows = loadXlsxRows(xlsxPath);
const data = buildEscalators(rawRows);
const coords = loadStationCoords();
const osmNodes = loadOsmNodes(osmPath);
const { matched, total } = attachExitCoords(data, coords, osmNodes);

const stationCount = Object.keys(data).length;
const insideCount = Object.values(data).reduce((s, v) => s + v.inside.length, 0);
const json = JSON.stringify(data);

console.log(`Raw rows: ${rawRows.length}`);
console.log(`Metropolitan stations: ${stationCount}`);
console.log(`Exit escalators: ${total} (OSM coords matched: ${matched}/${total} = ${total ? ((matched / total) * 100).toFixed(1) : '0'}%)`);
console.log(`Inside escalator groups: ${insideCount}`);
console.log(`JSON size: ${(json.length / 1024).toFixed(1)} KB`);

for (const sample of ['홍대입구', '강남', '명동', '광화문', '서울', '성수']) {
  const s = data[sample];
  if (!s) continue;
  console.log(`\n[${sample}] exits(${s.exits.length}):`, s.exits.map(e => `${e.no}(${e.dir},${e.line}${e.lat ? ',geo' : ''})`).join(', '));
  console.log(`  inside(${s.inside.length}):`, s.inside.map(i => `${i.kind}:${i.line} ${i.from}-${i.to} ${i.dir}${i.toLine ? ' ->' + i.toLine : ''}${i.doors ? ' ' + i.doors.map(d => d.toward + ' ' + d.door).join('/') : ''}`).join(' | '));
}

if (!dry) {
  fs.writeFileSync(OUT, json);
  console.log(`\nWrote ${OUT}`);
}
