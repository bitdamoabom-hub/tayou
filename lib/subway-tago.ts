// Timetables for the lines Seoul's real-time API doesn't cover (인천1·2, 에버라인, 의정부, 김포골드, 진접, 대전1), from TAGO 지하철정보
// (GetSubwaySttnAcctoSchdulList, the ~500,000/day 운영계정 key), and for an alert on a live line while no train is far enough away to walk to.
// Shown as "시간표 기준": no delays. Cached per station and day
// type in subway_tago_tt for 7 days; the app and the Worker share it. Station ids: lib/subway-tago-stations.json
// (npm run import-tago-subway-ids).
import type { Sql } from 'postgres';
import { kstNow } from './alert-logic.ts';
import { minutesUntil, serviceDay, weekTag } from './subway-tt.ts';
import { FEED_NAME, lineIdOf, LINES, type SubwayDirection, type SubwayLine, type SubwayTrain } from './subway.ts';
import { route, type Graph } from './subway-graph.ts';
import { idsOf } from './subway-eta.ts';
import stationIds from './subway-tago-stations.json' with { type: 'json' };

/** id = the LINES key. master = the line in subway_stations.lines; route = TAGO station id prefix; heads = 방면 per updn
 *  (상행 = toward the line's lower-numbered end); alerts = arrival/last/first alerts allowed (인천 2026-11-20, 대전 2026-12-04). */
export const TT_LINES: Record<string, { name: string; master: string; route: string; heads: Record<'상행' | '하행', string>; alerts: boolean }> = {
  I1: { name: '인천1호선', master: '인천1호선', route: 'MTRICI1', heads: { 상행: '검단호수공원', 하행: '송도달빛축제공원' }, alerts: true },
  I2: { name: '인천2호선', master: '인천2호선', route: 'MTRICI2', heads: { 상행: '검단오류', 하행: '운연' }, alerts: true },
  EV: { name: '에버라인', master: '에버라인선', route: 'MTREVE', heads: { 상행: '기흥', 하행: '전대·에버랜드' }, alerts: false },
  UJ: { name: '의정부경전철', master: '의정부선', route: 'MTRULU', heads: { 상행: '발곡', 하행: '탑석' }, alerts: false },
  GG: { name: '김포골드', master: '김포골드라인', route: 'MTRGMG', heads: { 상행: '양촌', 하행: '김포공항' }, alerts: false },
  JJ: { name: '진접선', master: '진접선', route: 'MTRNU4', heads: { 상행: '진접', 하행: '서울' }, alerts: false },
  D1: { name: '대전1호선', master: '대전1호선', route: 'MTRDJ1', heads: { 상행: '판암', 하행: '반석' }, alerts: true },
};

export const ttLineOfMaster = (master: string) => Object.entries(TT_LINES).find(([, l]) => l.master === master)?.[0] ?? null;
/** Every line id of a station: the graph's, and the timetable lines the graph has not (김포골드, 인천1·2 …). The other names in
 *  subway_stations.lines only where both know nothing (광명, 임진강): they also give 삼성 the GTX-A that has not opened. */
export const lineIdsAt = (graphLines: string[], masters: string[]): string[] => {
  const ids = [...graphLines, ...masters.flatMap(m => ttLineOfMaster(m) ?? [])];
  return [...new Set(ids.length ? ids : masters.flatMap(m => lineIdOf(m) ?? []))];
};
const idsByLine = stationIds as Record<string, Record<string, string>>;
/** TAGO station id of a station on a timetable line or a live one (not 2호선), or null. */
export const ttStationId = (lineId: string, name: string): string | null =>
  idsByLine[TT_LINES[lineId]?.master ?? lineId]?.[FEED_NAME[name] ?? name] ?? null;

/** arr/dep: "HH:MM:SS" of the service day (before 04:00 → 24:xx). end = TAGO id of the last stop; ud = its own U/D. */
export type TtTrain = { arr: string; dep: string; dest: string; end: string; ud?: string };

const hms = (t: unknown) => {
  const s = String(t ?? '');
  if (!/^\d{6}$/.test(s)) return null;
  const h = Number(s.slice(0, 2));
  return `${String(h < 4 ? h + 24 : h).padStart(2, '0')}:${s.slice(2, 4)}:${s.slice(4, 6)}`;
};

const itemsOf = (json: unknown): any[] => [].concat((json as any)?.response?.body?.items?.item ?? []); // eslint-disable-line @typescript-eslint/no-explicit-any -- TAGO JSON
const endsHere = (r: { endSubwayStationId?: string; subwayStationId?: string }) => r.endSubwayStationId === r.subwayStationId;

/** One timetable call → trains leaving this station, by departure (null = error, try again later). */
export function parseTagoTt(json: unknown): TtTrain[] | null {
  if ((json as any)?.response?.header?.resultCode !== '00') return null; // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: TtTrain[] = [];
  for (const r of itemsOf(json)) {
    const dep = hms(r.depTime);
    if (!dep || endsHere(r)) continue; // ends here: nothing to board
    out.push({ arr: hms(r.arrTime) ?? dep, dep, dest: r.endSubwayStationNm ? String(r.endSubwayStationNm).replace(/\(.*\)$/, '').replaceAll('.', '·') : '', end: String(r.endSubwayStationId ?? ''), ud: r.upDownTypeCode });
  }
  return out.sort((a, b) => a.dep.localeCompare(b.dep));
}

const num = (id: string) => Number(/(\d+)$/.exec(id)?.[1] ?? NaN);
/** 상행 = toward a lower-numbered station of the same line (TAGO's U/D can't be trusted: 인천2호선 sends both ways under each). */
export const updnOf = (station: string, end: string): '상행' | '하행' =>
  end.slice(0, 6) === station.slice(0, 6) && num(end) < num(station) ? '상행' : '하행';

/** updnOf for a live line: the way that reaches the row's last stop, else TAGO's U/D. 3~9호선 go by U/D alone: right on every row there
 *  (2026-12-25), while the last stop is often blank (4호선 오이도, 7호선 온수) or wrong (8호선's 별내 trains say 구리). */
export const liveUpdn = (g: Graph, lineId: string, name: string) => {
  const names = Object.fromEntries(Object.entries(idsByLine[lineId] ?? {}).map(([n, id]) => [id, n])), [from] = idsOf(g, lineId, name);
  return (r: TtTrain) => {
    const [to] = /^100[3-9]$/.test(lineId) ? [] : idsOf(g, lineId, names[r.end] ?? '');
    return (to && from ? ['상행', '하행'].find(u => route(g, from, to, u, to)) : undefined) ?? { U: '상행', D: '하행' }[r.ud ?? ''];
  };
};

export const dailyCode = (date: string): '01' | '02' | '03' => `0${weekTag(date)}`;

/** Last departure of one direction, with its first (the LastTrain shape of lib/subway-last.ts). */
export function firstLast(rows: TtTrain[]): { time: string; dest: string; first: { time: string; dest: string } } | null {
  if (!rows.length) return null;
  const first = rows[0], last = rows[rows.length - 1];
  return { time: last.dep, dest: last.dest, first: { time: first.dep, dest: first.dest } };
}

const sec = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

/** Both directions at a station by its timetable, as the arrival board reads them: next n trains each, no train numbers. */
export function ttDirections(lineId: string, station: string, rows: TtTrain[], nowTime: string, nowMs: number, n = 3,
  way: (r: TtTrain) => string | undefined = r => updnOf(station, r.end)): SubwayDirection[] {
  const heads = TT_LINES[lineId]?.heads ?? { 상행: '', 하행: '' };
  const nowSec = minutesUntil('00:00:00', nowTime) * -60; // seconds into the service day
  return (['상행', '하행'] as const).map(updn => {
    const all = rows.filter(r => way(r) === updn);
    const lastDep = all.at(-1)?.dep;
    const trains: SubwayTrain[] = all.filter(r => sec(r.arr) > nowSec).slice(0, n).map(r => ({
      no: '', dest: r.dest || heads[updn], kind: '일반', last: r.dep === lastDep, rawSec: sec(r.arr) - nowSec,
      stops: null, arriving: false, status: '시간표 기준', now: '', at: nowMs,
    }));
    return { updn, heading: heads[updn], trains };
  });
}

const URL_ = 'https://apis.data.go.kr/1613000/SubwayInfo/GetSubwaySttnAcctoSchdulList';
/** key: DATA_GO_KR_SERVICE_KEY as stored (already URL-encoded). Both U and D, merged (see updnOf). Saturday's list is empty on every
 *  line but 우이신설 (2026-12-25): they run on the holiday timetable then. */
export async function fetchTagoTt(key: string, station: string, daily: string, f: typeof fetch = fetch): Promise<TtTrain[] | null> {
  const one = (ud: string) => f(`${URL_}?serviceKey=${key}&_type=json&numOfRows=1000&pageNo=1&subwayStationId=${station}&dailyTypeCode=${daily}&upDownTypeCode=${ud}`,
    { signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => null);
  const raw = await Promise.all([one('U'), one('D')]), [u, d] = raw.map(parseTagoTt);
  if (!u || !d) return null;
  if (daily === '02' && !u.length && !d.length) return fetchTagoTt(key, station, '03', f);
  // No arrival time: the train starts here, or passes without stopping (9호선 급행 at 노들, 공항철도 직통). About as many start at a station
  // as end there, give or take a few out of a siding (2026-12-25), so far more than that pass; every train = the line's first station.
  const all = [...u, ...d], noArr = all.filter(r => r.arr === r.dep).length;
  const pass = noArr > 2 * raw.flatMap(itemsOf).filter(endsHere).length + 5 && noArr < all.length;
  const seen = new Set<string>();
  return all.filter(r => !(pass && r.arr === r.dep) && !seen.has(`${r.dep}|${r.end}`) && !!seen.add(`${r.dep}|${r.end}`)).sort((a, b) => a.dep.localeCompare(b.dep));
}

const KEEP_DAYS = 7;
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/**
 * The station's timetable for the service day `date`: the cached copy while under 7 days old, else a fresh one when allowFetch
 * (quota, the Worker's budget) says yes, else the stale copy. null = none.
 */
export async function getTagoTt(sql: Sql, key: string, station: string, date: string, allowFetch: () => Promise<boolean>): Promise<TtTrain[] | null> {
  const daily = dailyCode(date);
  const [row] = await sql`select trains, to_char(fetched_on, 'YYYY-MM-DD') as fetched_on from subway_tago_tt where station_id = ${station} and daily = ${daily}`;
  const cached = (row?.trains as TtTrain[] | undefined) ?? null;
  if (cached?.length && daysBetween(row.fetched_on, date) < KEEP_DAYS) return cached; // no station's list is really empty (125 checked, 2026-12-25)
  if (!(await allowFetch())) return cached;
  const got = await fetchTagoTt(key, station, daily);
  if (!got) return cached;
  await sql`insert into subway_tago_tt (station_id, daily, trains, fetched_on) values (${station}, ${daily}, ${sql.json(got)}, ${date})
    on conflict (station_id, daily) do update set trains = excluded.trains, fetched_on = excluded.fetched_on`;
  return got;
}

/** The timetable lines of a station (masters = subway_stations.lines), as arrival-board lines. A direction no train leaves in
 *  (the end of the line) is left out. */
export async function ttLinesAt(sql: Sql, key: string, name: string, masters: string[], now: Date,
  allowFetch: () => Promise<boolean>): Promise<SubwayLine[]> {
  const { date } = serviceDay(now), nowTime = kstNow(now).time;
  const out: SubwayLine[] = [];
  for (const m of masters) {
    const id = ttLineOfMaster(m), st = id && ttStationId(id, name);
    if (!id || !st) continue;
    const rows = await getTagoTt(sql, key, st, date, allowFetch);
    if (!rows) continue;
    const dirs = ttDirections(id, st, rows, nowTime, now.getTime()).filter(d => rows.some(r => updnOf(st, r.end) === d.updn));
    out.push({ id, name: LINES[id].name, color: LINES[id].color, directions: dirs, timetable: true, noAlerts: !TT_LINES[id].alerts });
  }
  return out;
}

/** Last and first train of one direction on a timetable line (the LastTrain shape); null = no timetable. */
export async function ttLastTrain(sql: Sql, key: string, lineId: string, name: string, updn: string, date: string,
  allowFetch: () => Promise<boolean>) {
  const st = ttStationId(lineId, name);
  const rows = st && await getTagoTt(sql, key, st, date, allowFetch);
  return rows ? firstLast(rows.filter(r => updnOf(st!, r.end) === updn)) : null;
}
