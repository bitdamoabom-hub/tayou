// Seoul real-time subway arrivals (swopenapi.seoul.go.kr realtimeStationArrival): one station's rows → line → direction
// → the next 2 trains. Spec: docs/superpowers/specs/2026-11-15-subway-arrivals-design.md §2, §5.
import type { Key, Tr } from './i18n/index.ts';

/** No seconds from the API, only stops left: assume this per stop (stations are further apart than bus stops). */
export const SUBWAY_PER_STOP_SEC = 120;
/** A row this old on screen (no refresh for 10 min) is no longer shown. */
export const STALE_SEC = 600;
/** The API keeps some trains that already left (mostly 급행 "도착"/"진입" rows, 5~20 min old) next to fresh rows. A row received
 *  this long before the station's newest row is one of those. Korail-run stretches lag up to ~3 min, so they stay. */
export const GHOST_GAP_SEC = 240;
/** The API also flips a train that already left (출발) back to 도착 for a minute or two; a train seen leaving is hidden this long. */
export const GONE_MS = 5 * 60_000;
/** Seconds added to a line's barvlDt, measured against the position feed (scripts/subway-accuracy.mjs). 2호선 trains came 80–90 s
 *  later than the API said at 강남·잠실·신도림·홍대입구 on 2026-11-18 (afternoon and evening); +60 keeps "1 min+ early" near 5%. */
export const API_SEC_OFFSET: Record<string, number> = { '1002': 60 };

/** tt = LINE_NUM in the Seoul timetable APIs (SearchSTNBySubwayLineInfo). */
/** A direction and the other way on the same line. */
export const OPPOSITE: Record<string, string> = { 상행: '하행', 하행: '상행', 내선: '외선', 외선: '내선' };

export const LINES: Record<string, { name: string; color: string; tt: string }> = {
  '1001': { name: '1호선', color: '#0052A4', tt: '01호선' }, '1002': { name: '2호선', color: '#00A84D', tt: '02호선' }, '1003': { name: '3호선', color: '#EF7C1C', tt: '03호선' },
  '1004': { name: '4호선', color: '#00A5DE', tt: '04호선' }, '1005': { name: '5호선', color: '#996CAC', tt: '05호선' }, '1006': { name: '6호선', color: '#CD7C2F', tt: '06호선' },
  '1007': { name: '7호선', color: '#747F00', tt: '07호선' }, '1008': { name: '8호선', color: '#E6186C', tt: '08호선' }, '1009': { name: '9호선', color: '#BDB092', tt: '09호선' },
  '1032': { name: 'GTX-A', color: '#9A6292', tt: 'GTX-A' }, '1063': { name: '경의중앙', color: '#77C4A3', tt: '경의선' }, '1065': { name: '공항철도', color: '#0090D2', tt: '공항철도' },
  '1067': { name: '경춘', color: '#0C8E72', tt: '경춘선' }, '1075': { name: '수인분당', color: '#FABE00', tt: '수인분당선' }, '1077': { name: '신분당', color: '#D4003B', tt: '신분당선' },
  '1081': { name: '경강', color: '#003DA5', tt: '경강선' }, '1092': { name: '우이신설', color: '#B0CE18', tt: '우이신설경전철' }, '1093': { name: '서해', color: '#81A914', tt: '서해선' },
  '1094': { name: '신림', color: '#6789CA', tt: '신림선' },
  // No real-time arrivals: TAGO timetables instead, shown as 시간표 기준 (lib/subway-tago.ts TT_LINES). tt '' = not in Seoul's timetable.
  I1: { name: '인천1호선', color: '#7CA8D5', tt: '' }, I2: { name: '인천2호선', color: '#ED8B00', tt: '' },
  EV: { name: '에버라인', color: '#56AD2D', tt: '' }, UJ: { name: '의정부경전철', color: '#FDA600', tt: '' },
  D1: { name: '대전1호선', color: '#007448', tt: '' },
  GG: { name: '김포골드', color: '#A17800', tt: '' }, JJ: { name: '진접선', color: '#00A5DE', tt: '' },
};

export type SubwayTrain = {
  no: string; dest: string; kind: string; last: boolean;
  rawSec: number | null; // barvlDt + API_SEC_OFFSET for the line (null when the API gives 0)
  stops: number | null; // stations away
  arriving: boolean; // 진입/도착
  status: string;
  now: string; // station the train is at (arvlMsg3), '' when not sent
  at: number; // recptnDt, epoch ms
  sched?: number | null; // timetable seconds from `now` to the station, counted from `at` (lib/subway-eta.ts)
};
export type SubwayDirection = { updn: string; heading: string; trains: SubwayTrain[] };
/** timetable: no real-time feed, trains from the timetable (lib/subway-tago.ts); noAlerts: no alerts on it. */
export type SubwayLine = { id: string; name: string; color: string; directions: SubwayDirection[]; timetable?: boolean; noAlerts?: boolean };
/** A row of /api/subway/stations (dist in metres when searched by location). */
export type SubwayStation = { name: string; lines: string[]; realtime: boolean; lng: number; lat: number; dist?: number };

type Row = Record<string, string>;
const STATUS: Record<string, string> = { '0': '진입 중', '1': '도착', '3': '전역 출발', '4': '전역 진입', '5': '전역 도착' };

/** A line's colour, darkened only as far as white text on it stays readable (4.5:1; 2호선's green just misses, 분당선's yellow by far). */
export function lineInk(hex: string): string {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = (k: number) => rgb.reduce((n, v, i) => { const c = (v * k) / 255; return n + [0.2126, 0.7152, 0.0722][i] * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); }, 0);
  let k = 1;
  while (1.05 / (lum(k) + 0.05) < 4.5) k -= 0.02;
  return `#${rgb.map(v => Math.floor(v * k).toString(16).padStart(2, '0')).join('')}`;
}

/** The station in "[N]번째 전역 (역)", else arvlMsg3. */
const atName = (r: Row) => /\((.+)\)/.exec(r.arvlMsg2 ?? '')?.[1] ?? r.arvlMsg3 ?? ''; // greedy: "(총신대입구(이수))"

/** recptnDt (KST, no zone in the string). After midnight 8호선 puts the new date on last night's times ("12-26 23:57" at 00:09): a stamp half a day ahead is a day off. */
const recptn = (r: Row, now: number) => {
  const t = Date.parse(`${(r.recptnDt ?? '').replace(' ', 'T')}+09:00`);
  return t - now > 12 * 3600_000 ? t - 24 * 3600_000 : t;
};

/** arvlCd, unless the words say otherwise: 8호선 sends 1 (도착) for every train, "[4]번째 전역 (문정)" and one that left ("다산 출발") too, and 9호선 at 김포공항 for one still at the
 *  stop before, "개화 도착" (2026-12-25). Every 8호선 train read 도착, so its alerts never rang. */
const codeOf = (r: Row) => {
  const m = r.arvlMsg2 ?? '';
  if (r.arvlCd !== '1') return r.arvlCd;
  if (m === `${r.statnNm} 출발`) return '2';
  if (m.startsWith('전역 ')) return { '전역 진입': '4', '전역 도착': '5', '전역 출발': '3' }[m] ?? '99';
  return m.startsWith('[') || (m === `${r.arvlMsg3} 도착` && r.arvlMsg3 !== r.statnNm) ? '99' : '1';
};

function train(r: Row, now = Date.now()): SubwayTrain {
  const code = codeOf(r);
  const sec = Number(r.barvlDt);
  const n = /\[(\d+)\]/.exec(r.arvlMsg2 ?? '');
  const at = recptn(r, now);
  return {
    no: r.btrainNo ?? '', dest: r.bstatnNm ?? '', kind: r.btrainSttus || '일반', last: r.lstcarAt === '1',
    rawSec: sec > 0 ? sec + (API_SEC_OFFSET[r.subwayId] ?? 0) : null,
    stops: code === '0' || code === '1' ? 0 : ['3', '4', '5'].includes(code) ? 1 : n ? Number(n[1]) : null,
    arriving: code === '0' || code === '1',
    // 99 sends either "[N]번째 전역 (역)" (→ "N정거장 전 · 역") or "N분 N초 후" (the time is on screen already, so say where it is).
    status: STATUS[code] ?? (n ? `${n[1]}정거장 전${atName(r) ? ` · ${atName(r)}` : ''}` : !r.arvlMsg3 ? r.arvlMsg2 ?? '' : `지금 ${r.arvlMsg3}`),
    now: r.arvlMsg3 ?? '',
    at: Number.isNaN(at) ? now : Math.min(at, now), // 신분당 has sent times ~5 min ahead: count those from now
  };
}

const trainKey = (r: Row) => `${r.statnNm}|${r.subwayId}|${r.updnLine}|${r.btrainNo}`;

/** INFO-000 → lines, INFO-200 (no data) → [], anything else → null (failure).
 *  gone (kept by the caller between calls): trains seen 출발 → when; they stay hidden for GONE_MS. */
export function parseSubwayResponse(json: unknown, gone?: Map<string, number>, now = Date.now()): SubwayLine[] | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as { errorMessage?: { code?: string }; code?: string; realtimeArrivalList?: Row[] };
  const code = j.errorMessage?.code ?? j.code;
  if (code === 'INFO-200') return [];
  if (code !== 'INFO-000' || !Array.isArray(j.realtimeArrivalList)) return null;

  if (gone) for (const r of j.realtimeArrivalList) if (r && codeOf(r) === '2' && !gone.has(trainKey(r))) gone.set(trainKey(r), now);
  const left = (r: Row) => now - (gone?.get(trainKey(r)) ?? -Infinity) < GONE_MS;
  const rows = j.realtimeArrivalList.filter(r => r && codeOf(r) !== '2' && !left(r)); // 출발: already gone
  // Times ahead of now (신분당 ran ~5 min ahead on 2026-11-18) count as now, or that line makes every other line look 4+ min old.
  const rc = (r: Row) => Math.min(recptn(r, now), now);
  const newest = Math.max(...rows.map(rc).filter(t => !Number.isNaN(t)));
  const ghost = (r: Row) => newest - rc(r) > GHOST_GAP_SEC * 1000; // false when either time is missing
  const byLine = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    const dirs = byLine.get(r.subwayId) ?? byLine.set(r.subwayId, new Map()).get(r.subwayId)!;
    (dirs.get(r.updnLine) ?? dirs.set(r.updnLine, []).get(r.updnLine)!).push(r);
  }
  return [...byLine].sort(([a], [b]) => Number(a) - Number(b)).map(([id, dirs]) => ({
    id, name: LINES[id]?.name ?? id, color: LINES[id]?.color ?? '#5f6570',
    directions: [...dirs].map(([updn, rows]) => {
      // ordkey = updn(1) + order per destination(1) + stops left(3) + destination: by stops first, or a far 청량리 train beats a near 광운대 one.
      const byStops = (r: Row) => { const k = r.ordkey ?? ''; return k.slice(2, 5) + k.slice(1, 2) + k.slice(5); };
      rows.sort((a, b) => byStops(a).localeCompare(byStops(b)));
      // The API sometimes lists one train twice (an older and a newer row): keep its newest, the nearer one on a tie.
      const newestOf = new Map<string, Row>();
      for (const r of rows) { if (!r.btrainNo) continue; const o = newestOf.get(r.btrainNo); if (!o || recptn(r, now) > recptn(o, now)) newestOf.set(r.btrainNo, r); }
      const unique = rows.filter(r => !r.btrainNo || newestOf.get(r.btrainNo) === r);
      const heading = (rows[0].trainLineNm?.split(' - ')[1] ?? '').replace(/\s*방면.*$/, '').trim();
      return { updn, heading, trains: unique.filter(r => !ghost(r)).slice(0, 2).map(r => train(r, now)) }; // a ghost-only direction keeps its card
    }),
  }));
}

/** A station's name without brackets, 역 or 지선: 총신대입구(이수), 서울역, 성수지선. */
export const bareName = (name: string) => name.replace(/\(.*|지선$|역$/g, '');
/** The train ends at station `name`. A 2호선 train for 성수 goes round again. */
export const isLastStop = (line: string, name: string, dest: string) => bareName(dest) === bareName(name) && !(line === '1002' && dest === '성수');

/** Time left now, from the row's own clock (the server cache may be 30 s old). */
export function secondsLeft(t: SubwayTrain, now: number): { sec: number | null; estimated: boolean; stale: boolean } {
  const elapsed = Math.max(0, (now - t.at) / 1000);
  const stale = elapsed > STALE_SEC;
  if (t.rawSec !== null) return { sec: Math.max(0, Math.round(t.rawSec - elapsed)), estimated: false, stale };
  if (t.arriving) return { sec: 0, estimated: false, stale };
  if (t.sched != null) return { sec: Math.max(0, Math.round(t.sched - elapsed)), estimated: true, stale };
  if (t.stops !== null) return { sec: t.stops * SUBWAY_PER_STOP_SEC, estimated: true, stale };
  return { sec: null, estimated: false, stale };
}

export type SoonTrain = { sec: number; l: SubwayLine; dir: SubwayDirection; t: SubwayTrain };
/** Every train at a station, soonest first, without the ones whose feed has gone quiet. */
export const soonTrains = (lines: SubwayLine[], now: number): SoonTrain[] => lines.flatMap(l => l.directions.flatMap(dir => dir.trains.flatMap(t => {
  const s = secondsLeft(t, now);
  return s.sec !== null && !s.stale ? [{ sec: s.sec, l, dir, t }] : [];
}))).sort((a, b) => a.sec - b.sec);

/** The row's words are as of its receipt; its countdown keeps going. A "전역 …" row (the Korail stretch never sends 출발) would
 *  still say 전역 도착 next to 곧, so under a minute it says 곧 도착. */
export const statusNow = (t: SubwayTrain, sec: number | null) => (sec !== null && sec < 60 && t.status.startsWith('전역') ? '곧 도착' : t.status);

const STATUS_KEY: Record<string, Key> = {
  '진입 중': 'subway.st.entering', 도착: 'subway.st.arrived', '전역 출발': 'subway.st.prevDep', '전역 진입': 'subway.st.prevIn',
  '전역 도착': 'subway.st.prevArr', '곧 도착': 'subway.st.soon', '시간표 기준': 'subway.st.tt',
};
const AT_KEY: Record<string, Key> = { 출발: 'subway.st.dep', 도착: 'subway.st.arr', '가는 중': 'subway.st.going' };
/** A status line in the screen's language. It stays Korean upstream on purpose: the arrival API's cache is shared by every
 *  language, and legStatus writes the same shapes. name: a station name in the screen's language. Unknown wording (a raw
 *  arvlMsg2) comes back as it is. */
export function statusText(s: string, t: Tr, name: (n: string) => string): string {
  if (STATUS_KEY[s]) return t(STATUS_KEY[s]);
  const away = /^(\d+)정거장 전(?: · (.+))?$/.exec(s);
  if (away) return [t('subway.st.away', { n: Number(away[1]) }), ...(away[2] ? [statusText(away[2], t, name)] : [])].join(' · ');
  const now = /^지금 (.+)$/.exec(s);
  if (now) return t('subway.st.now', { at: name(now[1]) });
  const at = /^(.+) (출발|도착|가는 중)$/.exec(s);
  return at ? t(AT_KEY[at[2]], { at: name(at[1]) }) : name(s); // a bare name: "3정거장 전 · 범계"
}

const KIND_KEY: Record<string, Key> = { 급행: 'subway.kind.express', 특급: 'subway.kind.special' };
/** "급행"·"특급" (train kinds stay Korean as data: isExpressKind compares them) in the screen's language; ITX stays. */
export const kindText = (kind: string, t: Tr) => (KIND_KEY[kind] ? t(KIND_KEY[kind]) : kind);
const UPDN_KEY: Record<string, Key> = { 상행: 'subway.updn.up', 하행: 'subway.updn.down', 내선: 'subway.updn.inner', 외선: 'subway.updn.outer' };
export const updnText = (updn: string, t: Tr) => (UPDN_KEY[updn] ? t(UPDN_KEY[updn]) : updn);

// subway_stations.lines names lines by legal section. Only sections run by one line here: 경원·경의·안산선 carry two lines, so they map to none.
const ROUTE_IDS: Record<string, string> = {
  경부선: '1001', 경인선: '1001', 장항선: '1001', 일산선: '1003', 과천선: '1004', 별내선: '1008', 경의중앙선: '1063', 중앙선: '1063',
  공항철도1호선: '1065', '수도권 광역급행철도': '1032', 경춘선: '1067', 분당선: '1075', 수인선: '1075', 신분당선: '1077',
  경강선: '1081', 우이신설선: '1092', 서해선: '1093', 신림선: '1094',
};
/** A station-list line name ("4호선", "9호선(연장)", "공항철도1호선") → its LINES id, null when unknown or shared. */
export const lineIdOf = (route: string): string | null => { const n = /^(\d)호선/.exec(route)?.[1]; return n ? `100${n}` : ROUTE_IDS[route] ?? null; };

/** "올림픽공원(한국체대)" → "올림픽공원역(한국체대)"; "서울역" stays. */
export function stationTitle(name: string): string {
  const [, base, rest] = name.match(/^([^(]*)(.*)$/)!;
  return `${base}${base.endsWith('역') ? '' : '역'}${rest}`;
}

/** One station asked under several real-time names: null only if every call failed; the same line's directions are joined. */
export function mergeLines(parts: (SubwayLine[] | null)[]): SubwayLine[] | null {
  if (parts.every(p => p === null)) return null;
  const out: SubwayLine[] = [];
  for (const l of parts.flatMap(p => p ?? [])) {
    const same = out.find(o => o.id === l.id);
    if (same) same.directions = [...same.directions, ...l.directions]; else out.push({ ...l });
  }
  return out;
}

/** Our station name (subway_stations) → the feeds' name, where the import paired them wrong ("삼성" went to the unopened GTX station).
 *  These stations had no trains and no alerts at all. */
export const FEED_NAME: Record<string, string> = { '삼성(무역센터)': '삼성', 이수: '총신대입구(이수)', 화전: '한국항공대', 원곡: '시우' };
export const subwayArrivalUrl = (apiName: string, key: string) =>
  `http://swopenapi.seoul.go.kr/api/subway/${key}/json/realtimeStationArrival/0/40/${encodeURIComponent(FEED_NAME[apiName] ?? apiName)}`;

export async function fetchSubwayArrivals(apiName: string, key: string, f: typeof fetch = fetch, gone?: Map<string, number>): Promise<SubwayLine[] | null> {
  try {
    return parseSubwayResponse(JSON.parse(await (await f(subwayArrivalUrl(apiName, key))).text()), gone);
  } catch {
    return null;
  }
}

/** Stations drawn on a card's track before my station. */
export const TRACK_STOPS = 5;

/** Where a train sits on the track: 0 = my station, TRACK_STOPS = left end. Between polls it eases forward by its own countdown,
 *  but never past one stop short of what the API last said. null = nothing to draw (stale, or no count and no time). */
export function trackPos(t: SubwayTrain, now: number): number | null {
  const s = secondsLeft(t, now);
  if (s.stale) return null;
  if (t.arriving) return 0;
  const est = s.sec === null ? null : s.sec / SUBWAY_PER_STOP_SEC;
  const pos = t.stops === null ? est : est === null ? t.stops : Math.min(t.stops, Math.max(t.stops - 1, est));
  return pos === null ? null : Math.min(pos, TRACK_STOPS);
}
