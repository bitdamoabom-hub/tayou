// Nationwide urban railway escalator parser & normalizer (국토교통부 도시철도 역사 편의시설 정보 + OSM subway_entrance coords).
// Pure functions so scripts/import-escalators.ts and tests/escalators.test.ts share the exact same logic.
import { distM, type LatLng } from './geo.ts';
import { matchKey } from './subway-stations.ts';

export type EscDir = 'both' | 'up' | 'down';

export type ExitEscalator = {
  no: string;
  dir: EscDir;
  line: string;
  lat?: number;
  lng?: number;
};

export type InsideKind = 'platform' | 'transfer' | 'exit_way' | 'concourse';

export type PlatformDoor = { toward: string; door: string };

export type InsideEscalator = {
  kind: InsideKind;
  line: string;
  from: string;
  to: string;
  dir: EscDir;
  doors?: PlatformDoor[];
  toLine?: string;
  exit?: string;
};

export type StationEscalators = {
  exits: ExitEscalator[];
  inside: InsideEscalator[];
};

/** 17 columns from 국토교통부 전국 도시광역철도 역사 에스컬레이터 현황. */
export type RawEscalatorRow = {
  operator: string;
  line: string;
  station: string;
  manageNo: string;
  dir: string;
  exit: string;
  startSide: string;
  startFloor: string;
  startLoc: string;
  endSide: string;
  endFloor: string;
  endLoc: string;
  status: string;
  note: string;
};

export type OsmExitNode = { lat: number; lng: number; ref?: string; name?: string };

const DROP_OPERATORS = new Set([
  '부산교통공사',
  '대구교통공사',
  '대구도시철도',
  '대전교통공사',
  '광주교통공사',
  '부산김해경전철',
  '인천국제공항공사', // 자기부상
]);

const DROP_KORAIL_LINES = new Set(['대경선', '동해선']);

const LINE_MAP: Record<string, string> = {
  '1호선': '1호선',
  '2호선': '2호선',
  '3호선': '3호선',
  '4호선': '4호선',
  '5호선': '5호선',
  '6호선': '6호선',
  '7호선': '7호선',
  '8호선': '8호선',
  '9호선': '9호선',
  'GTX-A': 'GTX-A',
  'GTX-A노선': 'GTX-A',
  공항철도선: '공항철도',
  공항철도: '공항철도',
  경의중앙선: '경의중앙',
  경의중앙: '경의중앙',
  경춘선: '경춘',
  경춘: '경춘',
  분당선: '수인분당',
  수인선: '수인분당',
  수인분당선: '수인분당',
  수인분당: '수인분당',
  신분당선: '신분당',
  신분당: '신분당',
  경강선: '경강',
  경강: '경강',
  우이신설선: '우이신설',
  우이신설: '우이신설',
  서해선: '서해',
  서해: '서해',
  신림선: '신림',
  신림: '신림',
  인천1호선: '인천1호선',
  인천2호선: '인천2호선',
  에버라인: '에버라인',
  에버라인선: '에버라인',
  의정부: '의정부경전철',
  의정부경전철: '의정부경전철',
  김포골드라인: '김포골드',
  김포골드: '김포골드',
  장항선: '1호선',
};

/** Normalize operator + raw line name into Tayou's canonical LINES name, or null if outside 수도권. */
export function normalizeLine(operator: string, rawLine: string, station: string): string | null {
  const op = operator.trim();
  const ln = rawLine.trim();
  const st = station.trim();
  if (DROP_OPERATORS.has(op)) return null;
  if (op === '코레일' && DROP_KORAIL_LINES.has(ln)) return null;
  // Known upstream typos in the nationwide Excel
  if (op === '신분당선' && /^\d{4}\.\d{2}\.\d{2}$/.test(ln)) return '신분당';
  if (op === '코레일' && ln === '코레일' && st.startsWith('도곡')) return '수인분당';
  if (op === '코레일' && ln === '2호선' && st.startsWith('광운대')) return '1호선';
  return LINE_MAP[ln] ?? null;
}

/** Known station name aliases that should point to the same matchKey (or mirror both). */
const STATION_ALIASES: Record<string, string[]> = {
  자양: ['자양', '뚝섬유원지'],
  뚝섬유원지: ['자양', '뚝섬유원지'],
  이수: ['이수', '총신대입구'],
  총신대입구: ['이수', '총신대입구'],
  서울역: ['서울'],
  서울: ['서울'],
};

/** Normalize raw station name from the Excel into matchKey(s) used by /api/subway/fast. */
export function stationKeys(rawName: string): string[] {
  let s = rawName.trim().replace(/\s+/g, '');
  // Strip trailing "(9)", "(1)", "(순천향대)" etc. then trailing "역" (for names >= 3 chars, e.g. 홍대입구역 → 홍대입구, 수원역 → 수원)
  s = s.replace(/\([^)]*\)/g, '');
  if (s.length >= 3 && s.endsWith('역') && s !== '서울역') s = s.slice(0, -1);
  const key = matchKey(s);
  if (!key) return [];
  return STATION_ALIASES[key] ?? [key];
}

export function parseDir(raw: string): EscDir | null {
  const s = raw.trim();
  if (!s || s === '해당없음') return null;
  const hasUp = s.includes('상');
  const hasDown = s.includes('하');
  if (hasUp && hasDown) return 'both';
  if (hasUp) return 'up';
  if (hasDown) return 'down';
  return null;
}

export function mergeDir(a: EscDir, b: EscDir): EscDir {
  return a === b ? a : 'both';
}

/** Normalize (side, floor, loc) → compact floor label like 'B3', 'BM', 'B1', '1F', '2F'. */
export function parseFloor(side: string, floor: string, loc: string): string {
  const s = side.trim();
  const f = floor.trim().toUpperCase();
  const isUnder = s.includes('지하');
  const isOver = s.includes('지상');

  if (f) {
    if (/^B\d+$/.test(f)) return f;
    if (/^B?M\d*$/.test(f) || f === '중층' || f === '중') return isOver ? '1M' : 'BM';
    if (/^\d+F$/.test(f)) return isUnder ? `B${f.slice(0, -1)}` : f;
    const num = /^(\d+)$/.exec(f)?.[1];
    if (num) return isUnder ? `B${num}` : `${num}F`;
  }
  // Fallback: inspect detail string like "(B2)", "(1F)", "지하 2층", "1층"
  const bMatch = /\(?(B\d+)\)?/i.exec(loc);
  if (bMatch) return bMatch[1].toUpperCase();
  const underMatch = /지하\s*(\d+)\s*층?/.exec(loc);
  if (underMatch) return `B${underMatch[1]}`;
  const fMatch = /\(?(\d+)F\)?/i.exec(loc);
  if (fMatch) return `${fMatch[1]}F`;
  const overMatch = /(?:지상\s*)?(\d+)\s*층/.exec(loc);
  if (overMatch) return isUnder ? `B${overMatch[1]}` : `${overMatch[1]}F`;
  if (isUnder) return 'B1';
  if (isOver) return '1F';
  return '';
}

function floorRank(f: string): number {
  if (!f) return 0;
  if (f === 'BM') return -1.5;
  if (f === '1M') return 1.5;
  const b = /^B(\d+)$/.exec(f);
  if (b) return -Number(b[1]);
  const a = /^(\d+)F$/.exec(f);
  if (a) return Number(a[1]);
  return 0;
}

/** Extract single exit number ('1', '9-1', '15') if valid; returns null for ranges or non-exit labels. */
export function parseSingleExit(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s || /^(내부|-|없음|해당없음|승강장|대합실|환승)/.test(s)) return null;
  if (/[~.,·/]/.test(s)) return null; // ranges like 1~4, 3.4, 1,2 are passage ways, not a single exit pin
  const cleaned = s.replace(/(?:번)?(?:출입구|출구)$/, '');
  return /^\d{1,2}(?:-\d{1,2})?$/.test(cleaned) ? cleaned : null;
}

function extractExitFromLoc(loc: string): string | null {
  // Match "(1F) 15번 출입구" or "3번출구 앞", avoiding "1~4번" or "3.4번"
  const m = /(?:^|[\s(])(\d{1,2}(?:-\d{1,2})?)\s*번\s*(?:출입구|출구)/.exec(loc);
  if (!m) return null;
  const before = loc.slice(Math.max(0, m.index - 2), m.index + 1);
  if (/[~.,·]/.test(before)) return null;
  return m[1];
}

function extractExitTag(rawExit: string, loc: string): string | undefined {
  const single = parseSingleExit(rawExit);
  if (single) return single;
  const range = /(\d{1,2}\s*[~.,·-]\s*\d{1,2})\s*번?\s*(?:출입구|출구)/.exec(`${rawExit} ${loc}`);
  if (range) return range[1].replace(/\s+/g, '').replace(/\./g, '·');
  return extractExitFromLoc(loc) ?? undefined;
}

/** Parse car-door hints like "신촌 방면7-3, 합정 방면4-2" or "인천공항 방향 6-3 출입문". */
export function parsePlatformDoors(loc: string): PlatformDoor[] {
  const out: PlatformDoor[] = [];
  const seen = new Set<string>();
  const re = /([가-힣A-Za-z0-9·.]+?)(?:역)?\s*(?:방면|방향)\s*(?:승강장\s*)?(\d{1,2}-\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(loc))) {
    let toward = m[1].replace(/^(?:지하\d+층|지상\d+층|\d+호선)/, '').trim();
    if (!toward || /^(상행|하행|내선|외선|승강장|출구)$/.test(toward)) continue;
    if (toward.length >= 3 && toward.endsWith('역') && toward !== '서울역') toward = toward.slice(0, -1);
    const door = m[2];
    const k = `${toward}|${door}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ toward, door });
    }
  }
  return out;
}

const TRANSFER_LINE_RE: [RegExp, string][] = [
  [/인천\s*1호선/, '인천1호선'],
  [/인천\s*2호선/, '인천2호선'],
  [/([1-9])호선/, '$1호선'],
  [/공항철도/, '공항철도'],
  [/경의중앙|경의선/, '경의중앙'],
  [/수인분당|분당선|수인선/, '수인분당'],
  [/신분당/, '신분당'],
  [/경춘/, '경춘'],
  [/경강/, '경강'],
  [/우이신설/, '우이신설'],
  [/서해선/, '서해'],
  [/신림선/, '신림'],
  [/김포골드/, '김포골드'],
  [/GTX-?A/i, 'GTX-A'],
];

function extractTransferLine(loc: string, ownLine: string): string | undefined {
  for (const [re, target] of TRANSFER_LINE_RE) {
    const m = re.exec(loc);
    if (!m) continue;
    const resolved = target.includes('$1') ? `${m[1]}호선` : target;
    if (resolved !== ownLine) return resolved;
  }
  return undefined;
}

/** Natural sort for exit numbers: '1' < '2' < '9' < '9-1' < '10' < '15'. */
export function compareExitNo(a: string, b: string): number {
  const [a1, a2 = 0] = a.split('-').map(Number);
  const [b1, b2 = 0] = b.split('-').map(Number);
  return a1 - b1 || a2 - b2;
}

const KIND_RANK: Record<InsideKind, number> = { platform: 0, transfer: 1, exit_way: 2, concourse: 3 };

/** Build grouped station escalator data from raw Excel rows. */
export function buildEscalators(rows: RawEscalatorRow[]): Record<string, StationEscalators> {
  type ExitAcc = { no: string; dir: EscDir; lineCounts: Map<string, number> };
  type InsideAcc = {
    kind: InsideKind;
    line: string;
    from: string;
    to: string;
    dir: EscDir;
    doors: Map<string, PlatformDoor>;
    toLine?: string;
    exit?: string;
  };
  const stations = new Map<string, { exits: Map<string, ExitAcc>; inside: Map<string, InsideAcc> }>();

  const getStation = (key: string) => {
    let s = stations.get(key);
    if (!s) stations.set(key, (s = { exits: new Map(), inside: new Map() }));
    return s;
  };

  for (const r of rows) {
    const status = r.status.trim();
    if (status && status !== '운행') continue;
    if (r.note.includes('철거') || r.manageNo.trim() === '해당없음') continue;

    const line = normalizeLine(r.operator, r.line, r.station);
    if (!line) continue;
    const dir = parseDir(r.dir);
    if (!dir) continue;
    const keys = stationKeys(r.station);
    if (!keys.length) continue;

    const loc1 = r.startLoc.trim();
    const loc2 = r.endLoc.trim();
    const locAll = `${loc1} ${loc2}`;

    const f1 = parseFloor(r.startSide, r.startFloor, loc1);
    const f2 = parseFloor(r.endSide, r.endFloor, loc2);
    const [from, to] = floorRank(f1) <= floorRank(f2) ? [f1 || f2, f2 || f1] : [f2, f1];

    const doors = parsePlatformDoors(locAll);
    const isPlatform = doors.length > 0 || /승강장/.test(locAll);
    const touchesGround = from === '1F' || to === '1F' || (/(?:1F|1층|지상)/.test(locAll) && /출입구|출구/.test(locAll));

    const singleExit = parseSingleExit(r.exit) ?? extractExitFromLoc(locAll);
    const isExit = !isPlatform && touchesGround && !!singleExit;

    for (const key of keys) {
      const bucket = getStation(key);
      if (isExit && singleExit) {
        const cur = bucket.exits.get(singleExit);
        if (cur) {
          cur.dir = mergeDir(cur.dir, dir);
          cur.lineCounts.set(line, (cur.lineCounts.get(line) ?? 0) + 1);
        } else {
          bucket.exits.set(singleExit, { no: singleExit, dir, lineCounts: new Map([[line, 1]]) });
        }
      } else {
        const kind: InsideKind = isPlatform
          ? 'platform'
          : /환승/.test(locAll)
            ? 'transfer'
            : /출입구|출구/.test(locAll)
              ? 'exit_way'
              : 'concourse';
        const toLine = kind === 'transfer' ? extractTransferLine(locAll, line) : undefined;
        const exitTag = kind === 'exit_way' ? extractExitTag(r.exit, locAll) : undefined;
        const groupKey = `${kind}|${line}|${from}|${to}|${toLine ?? ''}|${exitTag ?? ''}`;
        const cur = bucket.inside.get(groupKey);
        if (cur) {
          cur.dir = mergeDir(cur.dir, dir);
          for (const d of doors) cur.doors.set(`${d.toward}|${d.door}`, d);
        } else {
          const dm = new Map<string, PlatformDoor>();
          for (const d of doors) dm.set(`${d.toward}|${d.door}`, d);
          bucket.inside.set(groupKey, { kind, line, from, to, dir, doors: dm, toLine, exit: exitTag });
        }
      }
    }
  }

  const out: Record<string, StationEscalators> = {};
  for (const [key, { exits, inside }] of [...stations.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const exitList: ExitEscalator[] = [...exits.values()]
      .sort((a, b) => compareExitNo(a.no, b.no))
      .map(e => {
        const primaryLine = [...e.lineCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        return { no: e.no, dir: e.dir, line: primaryLine };
      });
    const insideList: InsideEscalator[] = [...inside.values()]
      .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.line.localeCompare(b.line) || floorRank(a.from) - floorRank(b.from))
      .map(x => {
        const row: InsideEscalator = { kind: x.kind, line: x.line, from: x.from, to: x.to, dir: x.dir };
        if (x.doors.size) row.doors = [...x.doors.values()].slice(0, 4);
        if (x.toLine) row.toLine = x.toLine;
        if (x.exit) row.exit = x.exit;
        return row;
      });
    if (exitList.length || insideList.length) out[key] = { exits: exitList, inside: insideList };
  }
  return out;
}

/**
 * Attach lat/lng to ExitEscalator items from OSM railway=subway_entrance nodes.
 * Each OSM node is assigned to its closest station (within maxDistM) so neighbouring stations don't steal exits.
 */
export function attachExitCoords(
  data: Record<string, StationEscalators>,
  stationCoords: Record<string, LatLng>,
  osmNodes: OsmExitNode[],
  maxDistM = 600,
): { matched: number; total: number } {
  const stationList = Object.entries(stationCoords);
  // stationKey -> exitRef -> { lat, lng, dist }
  const byStation = new Map<string, Map<string, { lat: number; lng: number; d: number }>>();

  for (const n of osmNodes) {
    const ref = parseSingleExit(n.ref ?? '') ?? extractExitFromLoc(n.name ?? '');
    if (!ref) continue;
    let bestKey: string | null = null;
    let bestDist = maxDistM;
    for (const [k, pos] of stationList) {
      // Quick bounding-box pre-filter (~0.007 deg ≈ 750 m)
      if (Math.abs(pos.lat - n.lat) > 0.007 || Math.abs(pos.lng - n.lng) > 0.009) continue;
      const d = distM(pos, n);
      if (d < bestDist) {
        bestDist = d;
        bestKey = k;
      }
    }
    if (!bestKey) continue;
    let m = byStation.get(bestKey);
    if (!m) byStation.set(bestKey, (m = new Map()));
    const prev = m.get(ref);
    if (!prev || bestDist < prev.d) m.set(ref, { lat: n.lat, lng: n.lng, d: bestDist });
  }

  let matched = 0;
  let total = 0;
  for (const [key, st] of Object.entries(data)) {
    const coords = byStation.get(key);
    for (const ex of st.exits) {
      total++;
      const hit = coords?.get(ex.no);
      if (hit) {
        ex.lat = Math.round(hit.lat * 1e5) / 1e5;
        ex.lng = Math.round(hit.lng * 1e5) / 1e5;
        matched++;
      }
    }
  }
  return { matched, total };
}
