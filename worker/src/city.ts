// Every 5 minutes (CITY_CRON): 서울 돌발정보 (all of Seoul, one call) and 실시간 도시데이터 (121 places, one call each) into the DB,
// which /api/city and the 동네 map read. Screens never call Seoul. Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md.
import { getSql, countCall } from '../../lib/db.ts';
import { accInfoUrl, citydataUrl, CITY_CODES, parseAccXml, parseCitydata, type CityPlaceRow } from '../../lib/city.ts';

export const CITY_CRON = '*/5 * * * *';
export type CityEnv = { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; SEOUL_CITYDATA_KEY?: string };

const TIMEOUT_MS = 8000, PARALLEL = 10;
// shortcut: runaway guard only. The key has no published daily cap and 활용사례 approval lifts it (spec 1-3); at 5 min this is ~35k/day.
const DAILY_LIMIT = 60_000;

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));

export async function runCity(env: CityEnv) {
  const key = env.SEOUL_CITYDATA_KEY;
  if (!key) return console.error('city: SEOUL_CITYDATA_KEY missing');
  const sql = getSql(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
  try {
    const used = await countCall(sql, 'seoul_citydata', 0);
    if (used + CITY_CODES.length + 1 > DAILY_LIMIT) return console.error('city: daily guard reached', used);
    await Promise.all([
      incidents(sql, key).catch(e => console.error('city incidents failed', (e as Error).message)),
      places(sql, key).catch(e => console.error('city places failed', (e as Error).message)),
    ]);
  } finally { await sql.end(); }
}

async function incidents(sql: ReturnType<typeof getSql>, key: string) {
  const xml = await get(accInfoUrl(key));
  await countCall(sql, 'seoul_citydata', 1);
  if (!xml.includes('INFO-000') && !xml.includes('<row>')) throw new Error(xml.slice(0, 200)); // an error answer must not clear the table
  const rows = parseAccXml(xml).map(r => ({ ...r, startedAt: r.startedAt && new Date(r.startedAt).toISOString(), clearAt: r.clearAt && new Date(r.clearAt).toISOString() }));
  // Replace: what's no longer listed has been cleared.
  await sql.begin(async tx => {
    await tx`delete from city_incidents where not (id = any(${rows.map(r => r.id)}::text[]))`;
    if (rows.length) await tx`
      insert into city_incidents (id, type, dtype, info, geom, started_at, clear_at)
      select id, type, dtype, info, st_makepoint(lng, lat)::geography, "startedAt", "clearAt"
      from json_to_recordset(${sql.json(rows)}::json)
        as x(id text, type text, dtype text, info text, lng float8, lat float8, "startedAt" timestamptz, "clearAt" timestamptz)
      on conflict (id) do update set type = excluded.type, dtype = excluded.dtype, info = excluded.info, geom = excluded.geom,
        started_at = excluded.started_at, clear_at = excluded.clear_at, updated_at = now()`;
  });
}

async function places(sql: ReturnType<typeof getSql>, key: string) {
  const got: CityPlaceRow[] = [];
  for (let i = 0; i < CITY_CODES.length; i += PARALLEL) {
    // each answer is 50~390 KB: keep only the parsed fields
    const batch = await Promise.all(CITY_CODES.slice(i, i + PARALLEL).map(c => get(citydataUrl(key, c)).then(t => parseCitydata(JSON.parse(t)), () => null)));
    for (const p of batch) if (p) got.push(p);
  }
  await countCall(sql, 'seoul_citydata', CITY_CODES.length);
  if (!got.length) throw new Error('no place answered');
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
  // Which stops and stations are in which place: once a day (04시 round), or when empty. Places that failed now keep theirs.
  const kstHour = new Date(Date.now() + 9 * 3600_000).getUTCHours(), kstMin = new Date().getUTCMinutes();
  const [{ n }] = await sql`select count(*)::int as n from city_place_stops`;
  if (n > 0 && !(kstHour === 4 && kstMin < 5)) return;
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
