// Every 5 minutes (CITY_CRON): 서울 돌발정보 (all of Seoul, one call). Every minute at commute hours (PLACES_CRON): a fifth of 실시간 도시데이터 (121 places, one call each). Into the DB,
// which /api/city and the 동네 map read. Screens never call Seoul. Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md.
import { getSql, countCall } from '../../lib/db.ts';
import { accInfoUrl, BUS_ACC, citydataUrl, cityTurn, linkHeading, linkUrl, parseAccXml, parseCitydata, type CityPlaceRow } from '../../lib/city.ts';

export const CITY_CRON = '*/5 * * * *';
export const PLACES_CRON = '* 8-12,22-23 * * *'; // UTC: 07~09, 17~22 KST, the hours of PEAK in lib/quota.ts (user, 2026-12-26)
export type CityEnv = { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; SEOUL_CITYDATA_KEY?: string };

const TIMEOUT_MS = 8000, PARALLEL = 10, LINKS = 20; // LINKS: new accidents looked up a run (a run gets 50 calls); the rest and the failed 5 min later
// shortcut: runaway guard only. The key has no published daily cap and 활용사례 approval lifts it (spec 1-3); at 5 min this is ~10k/day.
const DAILY_LIMIT = 60_000;

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));

/** cron: which of the two jobs. at: the minute the run was due (event.scheduledTime), which says whose turn it is. */
export async function runCity(env: CityEnv, cron: string, at: number) {
  const key = env.SEOUL_CITYDATA_KEY;
  if (!key) return console.error('city: SEOUL_CITYDATA_KEY missing');
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL), codes = cron === PLACES_CRON ? cityTurn(at) : null;
  try {
    const used = await countCall(sql, 'seoul_citydata', 0);
    if (used + (codes?.length ?? 1) > DAILY_LIMIT) return console.error('city: daily guard reached', used);
    await (codes ? places(sql, key, codes) : incidents(sql, key));
  } catch (e) {
    console.error(codes ? 'city places failed' : 'city incidents failed', (e as Error).message);
  } finally { await sql.end(); }
}

export async function incidents(sql: ReturnType<typeof getSql>, key: string) {
  const xml = await get(accInfoUrl(key));
  await countCall(sql, 'seoul_citydata', 1);
  if (!xml.includes('INFO-000') && !xml.includes('<row>')) throw new Error(xml.slice(0, 200)); // an error answer must not clear the table
  const all = parseAccXml(xml), known = new Set((await sql`select id from city_incidents where heading is not null`).map(r => r.id as string));
  // Which carriageway each new accident is on: asked once.
  const ask = all.filter(r => r.link && BUS_ACC.includes(r.type) && !known.has(r.id)).slice(0, LINKS);
  const heading = new Map(await Promise.all(ask.map(async r => [r.id, await get(linkUrl(key, r.link)).then(x => linkHeading(x, r.x, r.y), () => null)] as const)));
  if (ask.length) await countCall(sql, 'seoul_citydata', ask.length);
  const rows = all.map(r => ({ ...r, heading: heading.get(r.id) ?? null, startedAt: r.startedAt && new Date(r.startedAt).toISOString(), clearAt: r.clearAt && new Date(r.clearAt).toISOString() }));
  // Replace: what's no longer listed has been cleared.
  await sql.begin(async tx => {
    await tx`delete from city_incidents where not (id = any(${rows.map(r => r.id)}::text[]))`;
    if (rows.length) await tx`
      insert into city_incidents (id, type, dtype, info, geom, started_at, clear_at, heading)
      select id, type, dtype, info, st_makepoint(lng, lat)::geography, "startedAt", "clearAt", heading
      from json_to_recordset(${sql.json(rows)}::json)
        as x(id text, type text, dtype text, info text, lng float8, lat float8, "startedAt" timestamptz, "clearAt" timestamptz, heading smallint)
      on conflict (id) do update set type = excluded.type, dtype = excluded.dtype, info = excluded.info, geom = excluded.geom,
        started_at = excluded.started_at, clear_at = excluded.clear_at, heading = coalesce(excluded.heading, city_incidents.heading), updated_at = now()`;
  });
}

export async function places(sql: ReturnType<typeof getSql>, key: string, codes: string[]) {
  const got: CityPlaceRow[] = [];
  let why = 'no such place';
  for (let i = 0; i < codes.length; i += PARALLEL) {
    // each answer is 50~390 KB: keep only the parsed fields
    const batch = await Promise.all(codes.slice(i, i + PARALLEL).map(c => get(citydataUrl(key, c)).then(t => parseCitydata(JSON.parse(t))).catch(e => { why = (e as Error).message; return null; })));
    for (const p of batch) if (p) got.push(p);
  }
  await countCall(sql, 'seoul_citydata', codes.length);
  if (got.length < codes.length) console.error(`city: ${codes.length - got.length} of ${codes.length} places missing:`, why); // silent, 73 of 121 stood still for 8 days
  if (!got.length) return;
  const ts = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  const rows = got.map(p => ({ code: p.code, name: p.name, congest: p.congest, ppltn_min: p.ppltnMin, ppltn_max: p.ppltnMax, ppltn_at: ts(p.ppltnAt),
    fcst: p.fcst, road_idx: p.roadIdx, road_spd: p.roadSpd, road_at: ts(p.roadAt), sub_on10: p.subOn10, sub_off10: p.subOff10,
    bus_on10: p.busOn10, bus_off10: p.busOff10, stop_n: p.busStops.length }));
  // A place that failed this round keeps its last values (screens hide them once stale).
  await sql`
    insert into city_places (code, name, congest, ppltn_min, ppltn_max, ppltn_at, fcst, road_idx, road_spd, road_at, sub_on10, sub_off10, bus_on10, bus_off10, stop_n)
    select * from json_to_recordset(${sql.json(rows)}::json) as x(code text, name text, congest text, ppltn_min int, ppltn_max int, ppltn_at timestamptz,
      fcst jsonb, road_idx text, road_spd smallint, road_at timestamptz, sub_on10 int, sub_off10 int, bus_on10 int, bus_off10 int, stop_n smallint)
    on conflict (code) do update set name = excluded.name, congest = excluded.congest, ppltn_min = excluded.ppltn_min, ppltn_max = excluded.ppltn_max,
      ppltn_at = excluded.ppltn_at, fcst = excluded.fcst, road_idx = excluded.road_idx, road_spd = excluded.road_spd, road_at = excluded.road_at,
      sub_on10 = excluded.sub_on10, sub_off10 = excluded.sub_off10, bus_on10 = excluded.bus_on10, bus_off10 = excluded.bus_off10,
      stop_n = excluded.stop_n, updated_at = now()`;
  // Which stops and stations are in which place: once a day (each fifth's first run, 07:00~07:04), or when empty. Places that failed now keep theirs.
  const kstHour = new Date(Date.now() + 9 * 3600_000).getUTCHours(), kstMin = new Date().getUTCMinutes();
  const [{ n }] = await sql`select count(*)::int as n from city_place_stops where code = any(${codes}::text[])`;
  if (n > 0 && !(kstHour === 7 && kstMin < 5)) return;
  const bus = got.flatMap(p => p.busStops.map(k => ({ code: p.code, key: k })));
  const sub = got.flatMap(p => p.subStations.map(k => ({ code: p.code, key: k })));
  await sql.begin(async tx => {
    await tx`delete from city_place_stops where code = any(${got.map(p => p.code)}::text[])`;
    await tx`insert into city_place_stops (code, kind, key)
      select code, 'bus', key from json_to_recordset(${sql.json(bus)}::json) as x(code text, key text) on conflict do nothing`;
    // citydata spells stations "강남", "서울역" or the API name: match ours by name, name + 역, or api_name
    await tx`insert into city_place_stops (code, kind, key)
      select distinct x.code, 'subway', s.name from json_to_recordset(${sql.json(sub)}::json) as x(code text, key text)
      join subway_stations s on s.name = x.key or s.name = x.key || '역' or s.api_name = x.key
      on conflict do nothing`;
  });
}
