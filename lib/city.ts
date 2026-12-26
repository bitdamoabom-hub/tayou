// 서울 실시간 도시데이터 + 돌발정보: parsing and the rules for what the screens show.
// Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md.
import { tFor, type Tr } from './i18n/index.ts';

/** 서울 주요 장소 121곳 (POI001~131 with gaps, enumerated 2026-11-25; a missing code answers ERROR-500). */
export const CITY_CODES: string[] = Array.from({ length: 131 }, (_, i) => `POI${String(i + 1).padStart(3, '0')}`)
  .filter(c => !['POI022', 'POI028', 'POI057', 'POI062', 'POI065', 'POI069', 'POI075', 'POI097', 'POI099', 'POI113'].includes(c));

/** The places this minute's run asks: a fifth, so each is asked every 5 min (as often as Seoul renews them) on ~25 calls a run. */
export const cityTurn = (ms: number) => CITY_CODES.filter((_, i) => i % 5 === Math.floor(ms / 60_000) % 5);

export const accInfoUrl = (key: string) => `http://openapi.seoul.go.kr:8088/${key}/xml/AccInfo/1/1000/`; // xml only: json answers ERROR-301
export const linkUrl = (key: string, link: string) => `http://openapi.seoul.go.kr:8088/${key}/xml/LinkVerInfo/1/1000/${link}/`; // a road link's points, in the order traffic runs
export const citydataUrl = (key: string, code: string) => `http://openapi.seoul.go.kr:8088/${key}/json/citydata/1/5/${code}`;

/** 돌발 유형 (AccMainCode, 2026-11-25): 교통사고 차량고장 보행사고 공사 낙하물 버스사고 지하철사고 화재 기상·재난 집회·행사 기타 제보 단순정보.
 *  Names: lib/i18n/dict/home.ts home.acc.*. */
const ACC_TYPES = ['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09', 'A10', 'A11', 'A12', 'A13'] as const;
/** Kinds a subway screen shows (road accidents don't touch trains). */
export const SUBWAY_ACC = ['A07', 'A08', 'A09', 'A10'];
const LIVE_ACC = new Set(['A01', 'A02', 'A03', 'A05', 'A06', 'A07', 'A08', 'A09', 'A10']);
const DAY = 86_400_000;

/** live = ticker, home and map · long = 공사 lasting past a day: map only, greyed · map = 기타: map only, unless its text (info) is about buses
 *  detouring ("강남 집회에 따른 버스 임시우회", 2026-12-26) · skip = 제보·단순정보. */
export type IncidentKind = 'live' | 'long' | 'map' | 'skip';
export function incidentKind(type: string, clearAt: number | null, now: number, info = ''): IncidentKind {
  if (LIVE_ACC.has(type)) return 'live';
  if (type === 'A04') return clearAt !== null && clearAt - now <= DAY ? 'live' : 'long';
  if (type === 'A11') return /버스/.test(info) && /우회|통제|무정차/.test(info) ? 'live' : 'map';
  return 'skip';
}

/** EPSG:5181 (GRS80 TM, origin 38°N 127°E, FE 200000, FN 500000), which AccInfo's grs80tm_x/y use, to WGS84. */
export function tmToWgs(x: number, y: number): { lng: number; lat: number } {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const lat0 = (38 * Math.PI) / 180, lon0 = (127 * Math.PI) / 180;
  const A0 = 1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256;
  const M = (p: number) => a * (A0 * p - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p)
    + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  const mu = (M(lat0) + (y - 500000)) / (a * A0);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const C = ep2 * c * c, T = t * t, N = a / Math.sqrt(1 - e2 * s * s), R = (a * (1 - e2)) / (1 - e2 * s * s) ** 1.5, D = (x - 200000) / N;
  const lat = p1 - ((N * t) / R) * (D ** 2 / 2 - ((5 + 3 * T + 10 * C - 4 * C * C - 9 * ep2) * D ** 4) / 24
    + ((61 + 90 * T + 298 * C + 45 * T * T - 252 * ep2 - 3 * C * C) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T + C) * D ** 3) / 6 + ((5 - 2 * C + 28 * T - 3 * C * C + 8 * ep2 + 24 * T * T) * D ** 5) / 120) / c;
  return { lng: (lon * 180) / Math.PI, lat: (lat * 180) / Math.PI };
}

/** AccInfo date YYYYMMDD + time HHMM or HHMMSS (both occur), KST → epoch ms; null when missing or malformed. */
export function parseAccTime(date: string, time: string): number | null {
  if (!/^\d{8}$/.test(date)) return null;
  const t = /^\d{4}$/.test(time) ? `${time}00` : /^\d{6}$/.test(time) ? time : time === '' ? '000000' : null;
  if (!t) return null;
  const ms = Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}+09:00`);
  return Number.isNaN(ms) ? null : ms;
}

/** "2026-11-25 19:40" (citydata, KST) → epoch ms. */
export const parseKst = (s: unknown): number | null => {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s)) return null;
  return Date.parse(`${s.replace(' ', 'T')}:00+09:00`);
};

const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Readable lines: CRs become line breaks, runs of spaces one space. */
const tidy = (s: string) => unescape(s).split(/\r\n?|\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

export type Incident = { id: string; type: string; dtype: string | null; info: string; lng: number; lat: number; startedAt: number | null; clearAt: number | null };

const field = (row: string, t: string) => row.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1]?.trim() ?? '';
/** An incident as Seoul sends it: link = its road link ('' = none), x and y = where it is in Seoul's coordinates. */
export type AccRow = Incident & { link: string; x: number; y: number };

/** AccInfo xml → incidents. A row without an id, kind, text or plausible Seoul position is dropped; the rest are kept. */
export function parseAccXml(xml: string): AccRow[] {
  const out: AccRow[] = [];
  for (const row of xml.split('<row>').slice(1)) {
    const g = (t: string) => field(row, t);
    const id = g('acc_id'), type = g('acc_type'), info = tidy(g('acc_info'));
    const x = Number(g('grs80tm_x')), y = Number(g('grs80tm_y'));
    if (!id || !type || !info || !x || !y) continue;
    const { lng, lat } = tmToWgs(x, y);
    if (!(lat > 37.3 && lat < 37.8 && lng > 126.7 && lng < 127.3)) continue; // Seoul and its edges
    out.push({ id, type, dtype: g('acc_dtype') || null, info, lng, lat, x, y, link: /^\d+$/.test(g('link_id')) ? g('link_id') : '',
      startedAt: parseAccTime(g('occr_date'), g('occr_time')), clearAt: parseAccTime(g('exp_clr_date'), g('exp_clr_time')) });
  }
  return out;
}

/** LinkVerInfo xml → which way traffic goes at x, y (degrees from north): a link is one carriageway, the other side of the road has its own. null: no such link. */
export function linkHeading(xml: string, x: number, y: number): number | null {
  const v = xml.split('<row>').slice(1).map(r => ({ n: Number(field(r, 'ver_seq')), x: Number(field(r, 'grs80tm_x')), y: Number(field(r, 'grs80tm_y')) }))
    .filter(p => p.n && p.x && p.y).sort((a, b) => a.n - b.n);
  let best: number | null = null, near = Infinity;
  for (let i = 1; i < v.length; i++) { // the piece nearest the accident: a link can bend
    const a = v[i - 1], dx = v[i].x - a.x, dy = v[i].y - a.y, len2 = dx * dx + dy * dy;
    if (!len2) continue;
    const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)), d = Math.hypot(x - a.x - k * dx, y - a.y - k * dy);
    if (d < near) { near = d; best = Math.atan2(dx, dy); }
  }
  return best === null ? null : Math.round((best * 180) / Math.PI + 360) % 360;
}

export const CONGEST = ['여유', '보통', '약간 붐빔', '붐빔'] as const;
export type Congest = (typeof CONGEST)[number];
const rank = (l: unknown) => CONGEST.indexOf(l as Congest);
/** CSS tone per level: ok 여유 · mid 보통 · warn 약간 붐빔 · bad 붐빔. */
export const congestTone = (l: string) => (['ok', 'mid', 'warn', 'bad'] as const)[Math.max(0, rank(l))];
/** The level as shown (the stored Korean value stays what the API compares). */
export const congestName = (l: string, t: Tr) => t(`home.congest.${congestTone(l)}`);

export type Fcst = { t: number; lvl: string; min: number; max: number };
export type CityPlaceRow = {
  code: string; name: string; congest: string | null; ppltnMin: number | null; ppltnMax: number | null; ppltnAt: number | null; fcst: Fcst[];
  roadIdx: string | null; roadSpd: number | null; roadAt: number | null;
  subOn10: number | null; subOff10: number | null; busOn10: number | null; busOff10: number | null;
  busStops: string[]; subStations: string[]; // stIds; station names as citydata spells them
};

const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
/** The middle of a citydata range (MIN/MAX), rounded; null if either is missing. */
const mid = (lo: unknown, hi: unknown) => { const a = num(lo), b = num(hi); return a === null || b === null ? null : Math.round((a + b) / 2); };

/** One citydata response → what we keep (null if it isn't a place). */
export function parseCitydata(j: any): CityPlaceRow | null {
  const c = j?.CITYDATA;
  if (!c?.AREA_CD || !c?.AREA_NM) return null;
  const p = c.LIVE_PPLTN_STTS?.[0], road = c.ROAD_TRAFFIC_STTS?.AVG_ROAD_DATA, sub = c.LIVE_SUB_PPLTN, bus = c.LIVE_BUS_PPLTN;
  const fcst: Fcst[] = Array.isArray(p?.FCST_PPLTN) ? p.FCST_PPLTN.map((f: any) => ({ t: parseKst(f.FCST_TIME), lvl: f.FCST_CONGEST_LVL, min: num(f.FCST_PPLTN_MIN), max: num(f.FCST_PPLTN_MAX) }))
    .filter((f: any) => f.t !== null && rank(f.lvl) >= 0 && f.min !== null && f.max !== null) : [];
  return {
    code: String(c.AREA_CD), name: String(c.AREA_NM),
    congest: rank(p?.AREA_CONGEST_LVL) >= 0 ? p.AREA_CONGEST_LVL : null,
    ppltnMin: num(p?.AREA_PPLTN_MIN), ppltnMax: num(p?.AREA_PPLTN_MAX), ppltnAt: parseKst(p?.PPLTN_TIME), fcst,
    roadIdx: typeof road?.ROAD_TRAFFIC_IDX === 'string' ? road.ROAD_TRAFFIC_IDX : null, roadSpd: num(road?.ROAD_TRAFFIC_SPD), roadAt: parseKst(road?.ROAD_TRAFFIC_TIME),
    subOn10: mid(sub?.SUB_10WTHN_GTON_PPLTN_MIN, sub?.SUB_10WTHN_GTON_PPLTN_MAX), subOff10: mid(sub?.SUB_10WTHN_GTOFF_PPLTN_MIN, sub?.SUB_10WTHN_GTOFF_PPLTN_MAX),
    busOn10: mid(bus?.BUS_10WTHN_GTON_PPLTN_MIN, bus?.BUS_10WTHN_GTON_PPLTN_MAX), busOff10: mid(bus?.BUS_10WTHN_GTOFF_PPLTN_MIN, bus?.BUS_10WTHN_GTOFF_PPLTN_MAX),
    busStops: [...new Set<string>((c.BUS_STN_STTS ?? []).map((b: any) => String(b.BUS_STN_ID ?? '')).filter((s: string) => /^\d{6,12}$/.test(s)))],
    subStations: [...new Set<string>((c.SUB_STTS ?? []).map((s: any) => String(s.SUB_STN_NM ?? '').trim()).filter(Boolean))],
  };
}

/** A stop in several places takes the narrowest (fewest bus stops). */
export const pickPlace = <T extends { stopN: number }>(places: T[]): T | null =>
  places.reduce<T | null>((best, p) => (!best || p.stopN < best.stopN ? p : best), null);

/** The first hour the forecast differs from now: "22시부터 여유로워져요" / "22시부터 덜 붐벼요" / "21시에 더 붐벼요". */
export function fcstSummary(now: string, fcst: Fcst[], t: Tr): string | null {
  const r = rank(now);
  if (r < 0) return null;
  const f = fcst.find(x => rank(x.lvl) !== r);
  if (!f) return null;
  const h = new Date(f.t + 9 * 3600_000).getUTCHours();
  if (rank(f.lvl) > r) return t('home.city.fcstBusier', { h });
  return t(f.lvl === CONGEST[0] ? 'home.city.fcstQuiet' : 'home.city.fcstLess', { h });
}

/** The last 10 minutes' riders: one way clearly busier (1.5×) says so. */
export function flowHint(on: number | null, off: number | null, t: Tr): string | null {
  if (on === null || off === null || (on === 0 && off === 0)) return null;
  if (on > off * 1.5) return t('home.city.flowOn');
  if (off > on * 1.5) return t('home.city.flowOff');
  return null;
}

/** Seoul doesn't send riders 01~05시 (KST). */
export const ridersHidden = (now: number) => { const h = new Date(now + 9 * 3600_000).getUTCHours(); return h >= 1 && h < 5; };

export const kstHm = (ms: number) => { const d = new Date(ms + 9 * 3600_000); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const ymd = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
/** "21:00 해제 예정", another day "11/27 해제 예정", no end "19:59부터". */
export function clearText(i: { startedAt: number | null; clearAt: number | null }, now: number, t: Tr = tFor('ko')): string | null {
  if (i.clearAt !== null && i.clearAt > now) {
    if (ymd(i.clearAt) === ymd(now)) return t('home.acc.clearAt', { at: kstHm(i.clearAt) });
    const d = new Date(i.clearAt + 9 * 3600_000);
    return t('home.acc.clearAt', { at: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` });
  }
  return i.startedAt !== null ? t('home.acc.since', { at: kstHm(i.startedAt) }) : null;
}
export const startText = (startedAt: number | null, t: Tr = tFor('ko')) => (startedAt === null ? null : t('home.acc.started', { at: kstHm(startedAt) }));

/** The kind's name for one-line spots (the ticker, the home hint): acc_dtype is a code, not words. */
export const accName = (type: string, t: Tr = tFor('ko'), kind?: IncidentKind) => (type === 'A11' && kind === 'live' ? t('home.acc.bus')
  : t((ACC_TYPES as readonly string[]).includes(type) ? `home.acc.${type as (typeof ACC_TYPES)[number]}` : 'home.acc.other'));

/** Roads without bus stops, by the road Seoul's text starts with ("내부순환로 성산방향(…) 고장차량"): what happens on one is no news for a stop beside or
 *  under it. 남부순환로 is an ordinary street. SQL uses the same pattern. */
export const EXPRESSWAY = /^(\[[^\]]*\] *)?\S*(고속도로|올림픽대로|강변북로|(동부|서부|북부)간선|내부순환|강남순환|분당수서로)/;
export const atStreet = (i: { info: string }) => !EXPRESSWAY.test(i.info);

export const NEAR_MAX = 5; // the most incidents /api/city names
const FIRST = ['A01', 'A06', 'A08', 'A02', 'A03', 'A05', 'A09', 'A11', 'A10', 'A04']; // accidents before rallies and roadworks
/** The one line over an open stop on the home: "근처 교통사고 · 17:30 해제 예정", or for several what kinds and how many. */
export function roadLine(near: CityIncident[], now: number, t: Tr = tFor('ko')): { what: string; when: string | null } | null {
  if (!near.length) return null;
  const kinds = [...near].sort((a, b) => FIRST.indexOf(a.type) - FIRST.indexOf(b.type)).map(i => accName(i.type, t, i.kind)), acc = [...new Set(kinds)].slice(0, 2).join(', ');
  if (near.length === 1) return { what: t('home.road.one', { acc }), when: clearText(near[0], now, t) };
  return { what: near.length < NEAR_MAX ? t('home.road.many', { acc, n: near.length }) : t('home.road.lots', { acc }), when: t('home.road.late') };
}

/** Kinds worth a mark on one bus. Rallies are not: one at 광화문 touches 58 routes, and "[우회]" says which of them leave the road. */
export const BUS_ACC = ['A01', 'A02', 'A03', 'A05', 'A06', 'A08'];
/** By route id: an accident on its road before a stop, back = stops between it and the stop. */
export type Ahead = Record<string, { type: string; back: number }>;
/** "오는 길 사고" for a bus that has yet to pass it. */
export function onWay(x: Ahead[string] | undefined, stopsAway: number | null, t: Tr = tFor('ko')): string | null {
  if (!x || stopsAway === null || stopsAway <= x.back) return null;
  return t('home.near.onWay', { acc: ['A01', 'A03', 'A06'].includes(x.type) ? t('home.near.accident') : x.type === 'A02' ? t('home.near.broken') : accName(x.type, t) });
}
/** People in 만·천: 68400 → "6만 8천", 69600 → "7만"; under 만 as digits ("2,200"). */
export function peopleText(n: number, t: Tr): string {
  if (n < 10_000) return n.toLocaleString('ko-KR');
  const k = Math.round(n / 1000), man = Math.floor(k / 10), chun = k % 10;
  return chun ? t('home.city.manChun', { man, chun }) : t('home.city.man', { man });
}

/** What /api/city answers. */
export type CityIncident = Incident & { dist: number; kind: IncidentKind };
/** An incident as /api/community/near answers it (동네 map): live, long or map kinds. */
export type AccPin = Omit<CityIncident, 'dtype'>;
/** congest is null when the population is stale (the chip hides), road when it's stale. */
export type CityPlace = { code: string; name: string; congest: string | null; ppltnMin: number | null; ppltnMax: number | null; at: number | null; fcst: Fcst[];
  road: { idx: string; spd: number | null } | null; on10: number | null; off10: number | null };
export type CityAnswer = { place: CityPlace | null; near: CityIncident[]; onTheWay: CityIncident[]; ahead?: Ahead };

/** Population older than 90 min or road older than 15 min isn't shown. */
export const PPLTN_FRESH_MS = 90 * 60_000, ROAD_FRESH_MS = 15 * 60_000;
/** Road chip only when it's slow. */
export const roadSlow = (idx: string | null | undefined) => idx === '서행' || idx === '정체';
