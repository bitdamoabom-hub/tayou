// Writes lib/subway-exit-info.json: what each exit of a station leads to (places from TAGO 지하철정보, buses from lib/transit-graph.json by the
// exit nearest to their stop, lib/subway-exits.json). Rules: lib/subway-exit-info.ts. Run after npm run build-transit-graph (about monthly), then commit.
// TAGO's answers are kept in .cache/tago-exits.json (~1,650 calls, half a minute): --refresh asks again. No DB.
// Usage: npm run import-subway-exit-info [-- --refresh]
import fs from 'node:fs';
import { busesByExit, exitsOf, type BusStop, type ExitInfo } from '../lib/subway-exit-info.ts';
import { distM, type LatLng } from '../lib/geo.ts';
import { busTone } from '../lib/near-stops.ts';
import type { Graph } from '../lib/subway-graph.ts';
import { sameStationKey, type ExitsMap } from '../lib/subway-exits.ts';
import { matchKey } from '../lib/subway-stations.ts';
import type { TransitFile } from '../lib/transit-graph.ts';

type Row = { id: string; name: string; route: string; places: [string, string][]; bus: [string, string][] };
const CACHE = '.cache/tago-exits.json', OUT = 'lib/subway-exit-info.json';
const ROUTES: Record<string, string> = { '1호선': '1001', '2호선': '1002', '3호선': '1003', '4호선': '1004', '5호선': '1005', '6호선': '1006', '7호선': '1007', '8호선': '1008', '9호선': '1009',
  'GTX-A': '1032', 경의중앙: '1063', 공항: '1065', 경춘: '1067', 수인분당: '1075', 신분당: '1077', 경강: '1081', 우이신설: '1092', 서해선: '1093', 신림선: '1094' };
const FAR_M = 900; // farther from the station than this: a wrong hit

async function pull(): Promise<Row[]> {
  const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
  const get = async (op: string, id = '') => {
    for (let k = 0; ; k++) {
      try {
        const j = await fetch(`https://apis.data.go.kr/1613000/SubwayInfo/${op}?serviceKey=${KEY}&_type=json&numOfRows=3000&pageNo=1${id && `&subwayStationId=${id}`}`, { signal: AbortSignal.timeout(20_000) }).then(r => r.json());
        if (j?.response?.header?.resultCode !== '00') throw new Error(`${op} ${id} ${JSON.stringify(j).slice(0, 100)}`);
        return [].concat(j.response.body?.items?.item ?? []) as Record<string, unknown>[];
      } catch (e) { if (k >= 2) throw e; await new Promise(r => setTimeout(r, 800 * (k + 1))); }
    }
  };
  // other cities have a 1호선 too
  const all = (await get('GetKwrdFndSubwaySttnList')).filter(s => ROUTES[String(s.subwayRouteName)] && !/^MTR(BS|DG|DJ|GJ)/.test(String(s.subwayStationId)));
  const out: Row[] = []; let i = 0;
  await Promise.all(Array.from({ length: 14 }, async () => {
    while (i < all.length) {
      const s = all[i++], id = String(s.subwayStationId);
      const [f, b] = await Promise.all([get('GetSubwaySttnExitAcctoCfrFcltyList', id), get('GetSubwaySttnExitAcctoBusRouteList', id)]);
      out.push({ id, name: String(s.subwayStationName), route: String(s.subwayRouteName), places: f.map(x => [String(x.exitNo), String(x.dirDesc)]), bus: b.map(x => [String(x.exitNo), String(x.busRouteNo)]) });
    }
  }));
  fs.mkdirSync('.cache', { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(out));
  return out;
}

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(f, 'utf8'));
const rows = process.argv.includes('--refresh') || !fs.existsSync(CACHE) ? await pull() : read<Row[]>(CACHE);
const g = read<Graph>('lib/subway-graph.json'), t = read<TransitFile>('lib/transit-graph.json'), exits = read<ExitsMap>('lib/subway-exits.json');
const at = (lng5: number, lat5: number): LatLng => ({ lng: lng5 / 1e5, lat: lat5 / 1e5 });

const stops: BusStop[] = t.stops.map(([, lng, lat]) => ({ ...at(lng, lat), routes: [] }));
for (const [, no, tp, , , , , idx] of t.routes) for (const i of new Set(idx)) stops[i].routes.push({ no, tone: busTone(tp) });

const linesOf = new Map<string, string[]>();
for (const s of Object.values(g.stations)) linesOf.set(s.name, [...(linesOf.get(s.name) ?? []), s.line]);
const out: Record<string, ExitInfo> = {}, none: string[] = [];
for (const [name, lines] of [...linesOf].sort(([a], [b]) => a.localeCompare(b, 'ko'))) {
  const key = matchKey(name), mid = t.subway[name] ? at(...t.subway[name]) : null;
  const twins = [...linesOf.keys()].filter(n => n !== name && matchKey(n) === key && t.subway[n]).map(n => at(...t.subway[n])); // 신촌 and 신촌(경의중앙선) share their exits' key
  const mine = rows.filter(r => sameStationKey(matchKey(r.name), key) && lines.includes(ROUTES[r.route]));
  const doors = (exits[key] ?? []).map(([no, lng, lat]) => ({ no, ...at(lng, lat) })).filter(e => !mid || (distM(mid, e) <= FAR_M && twins.every(x => distM(mid, e) <= distM(x, e))));
  const info: ExitInfo = {
    exits: exitsOf(mine.map(r => ({ lineId: ROUTES[r.route], places: r.places }))),
    buses: busesByExit(doors, stops.filter(s => s.routes.length && doors.some(e => Math.abs(e.lat - s.lat) < 0.003 && Math.abs(e.lng - s.lng) < 0.004)), mine.flatMap(r => r.bus.map(([exit, bus]) => ({ exit, bus })))),
  };
  if (info.exits.length || info.buses.length) out[name] = info; else none.push(name);
}
fs.writeFileSync(OUT, `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`); // a line per station: the monthly diff stays readable
const n = (f: (i: ExitInfo) => boolean) => Object.values(out).filter(f).length;
console.log(`역 ${linesOf.size}곳 중 장소 ${n(i => i.exits.length > 0)}곳, 버스 ${n(i => i.buses.length > 0)}곳${none.length ? `\n자료 없음: ${none.join(', ')}` : ''}`);
