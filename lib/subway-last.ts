// Last (and first, 첫차) train per (station, line, direction) from the Seoul timetable API, cached in subway_last for 7 days. App and Worker share it.
// Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-2.
import type { Sql } from 'postgres';
import { LINES } from './subway.ts';
import { firstTrain, inoutOf, lastTrain, weekTag, type TtRow } from './subway-tt.ts';

/** time/dest = the last train; first = the first train of the same timetable (null on rows cached before 첫차). */
export type LastTrain = { time: string; dest: string; first?: { time: string; dest: string } | null };

export const ttUrl = (key: string, stationCd: string, week: 1 | 2 | 3, inout: 1 | 2) =>
  `http://openapi.seoul.go.kr:8088/${key}/json/SearchSTNTimeTableByIDService/1/1000/${stationCd}/${week}/${inout}/`;

/** INFO-000 → the last train, INFO-200 (no timetable) → null, anything else → 'fail' (try again later). */
export async function fetchLastTrain(key: string, stationCd: string, week: 1 | 2 | 3, inout: 1 | 2, f: typeof fetch = fetch): Promise<LastTrain | null | 'fail'> {
  try {
    const r = await f(ttUrl(key, stationCd, week, inout));
    if (!r.ok) return 'fail';
    const j = await r.json();
    const code = j?.SearchSTNTimeTableByIDService?.RESULT?.CODE ?? j?.RESULT?.CODE;
    if (code === 'INFO-200') return null;
    if (code !== 'INFO-000') return 'fail';
    const rows = (j.SearchSTNTimeTableByIDService.row ?? []) as TtRow[];
    const last = lastTrain(rows);
    return last && { ...last, first: firstTrain(rows) };
  } catch {
    return 'fail';
  }
}

const KEEP_DAYS = 7;

/** A subway_last row → LastTrain (null = no timetable). Shared with the Worker's batched read. */
export const cachedTrain = (r: Record<string, any> | undefined): LastTrain | null => // eslint-disable-line @typescript-eslint/no-explicit-any -- a postgres row
  r?.last_time ? { time: r.last_time, dest: r.dest ?? '', first: r.first_time ? { time: r.first_time, dest: r.first_dest ?? '' } : null } : null;
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/**
 * date = the service day. Uses the cache while it is under 7 days old; otherwise asks allowFetch (quota and per-run budget)
 * and refreshes. A failed or refused refresh falls back to the stale row, if any.
 */
export async function getLastTrain(sql: Sql, key: string, name: string, lineId: string, updn: string, date: string,
  allowFetch: () => Promise<boolean>): Promise<LastTrain | null> {
  const tt = LINES[lineId]?.tt;
  if (!tt) return null;
  const [st] = await sql`select station_cd from subway_lines where name = ${name} and line = ${tt}`;
  if (!st) return null;
  const week = weekTag(date), inout = inoutOf(updn);
  const [row] = await sql`select last_time, dest, first_time, first_dest, to_char(fetched_on, 'YYYY-MM-DD') as fetched_on from subway_last
    where station_cd = ${st.station_cd} and week_tag = ${week} and inout_tag = ${inout}`;
  const cached = cachedTrain(row);
  if (row && daysBetween(row.fetched_on, date) < KEEP_DAYS && !(row.last_time && !row.first_time)) return cached; // no 첫차 yet: refresh once
  if (!(await allowFetch())) return cached;
  const got = await fetchLastTrain(key, st.station_cd, week, inout);
  if (got === 'fail') return cached;
  await sql`insert into subway_last (station_cd, week_tag, inout_tag, last_time, dest, first_time, first_dest, fetched_on)
    values (${st.station_cd}, ${week}, ${inout}, ${got?.time ?? null}, ${got?.dest ?? null}, ${got?.first?.time ?? null}, ${got?.first?.dest ?? null}, ${date})
    on conflict (station_cd, week_tag, inout_tag) do update set last_time = excluded.last_time, dest = excluded.dest,
      first_time = excluded.first_time, first_dest = excluded.first_dest, fetched_on = excluded.fetched_on`;
  return got;
}
