import { getSql, countCall, KMA_LIMIT } from '@/lib/db.ts';
import { kmaBase, parseNcst, WEATHER_REFRESH_MIN, type Weather } from '@/lib/weather.ts';
import cellsJson from '@/lib/weather-cells.json';

const URL_BASE = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst';
const CELLS = new Set<string>(cellsJson); // cells with one of our stops (scripts/import-weather-cells.ts)
const RETRY_MIN = 5; // after a failed call, try that cell again this soon instead of in 30 minutes
const intIn = (v: string | null, min: number, max: number) => (v && /^\d{1,3}$/.test(v) && +v >= min && +v <= max ? +v : null);
const answer = (weather: Weather | null) =>
  Response.json({ weather }, { headers: { 'Cache-Control': weather ? 'public, max-age=120, s-maxage=300' : 'public, max-age=60, s-maxage=60' } });

// GET /api/weather?nx=60&ny=127 — 기상청 초단기실황 for a grid cell with one of our stops. Each cell is one weather_cache row,
// refreshed (overwritten) at most every 30 minutes, so calls stay under cells × 48 a day however this is called.
// Worst lag: 기상청 publishes ~:40, then up to 30 min (cache row) + 5 min (CDN).
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const nx = intIn(p.get('nx'), 1, 149), ny = intIn(p.get('ny'), 1, 253);
  // Only the one canonical URL per cell: extra params, repeats or leading zeros would each be a new CDN cache key.
  if (nx === null || ny === null || new URL(req.url).search !== `?nx=${nx}&ny=${ny}`) return Response.json({ error: 'bad request' }, { status: 400 });
  const cell = `${nx},${ny}`;
  if (!CELLS.has(cell)) return Response.json({ error: 'no stop here' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });

  const sql = getSql();
  // Claim the cell when its row is older than 30 minutes: only the request that claims it calls 기상청, the rest read the row.
  const [claim] = await sql`
    insert into weather_cache (cell, fetched_at) values (${cell}, now())
    on conflict (cell) do update set fetched_at = now()
      where weather_cache.fetched_at < now() - make_interval(mins => ${WEATHER_REFRESH_MIN})
    returning weather`;
  if (!claim) {
    const [row] = await sql`select weather from weather_cache where cell = ${cell}`;
    return answer((row?.weather as Weather | null) ?? null);
  }
  const old = (claim.weather as Weather | null) ?? null;
  if ((await countCall(sql, 'kma_ultra')) > KMA_LIMIT) return answer(old);
  const { date, time } = kmaBase(new Date());
  // The key is already URL-encoded: append it raw, never through URLSearchParams.
  const url = `${URL_BASE}?ServiceKey=${process.env.DATA_GO_KR_SERVICE_KEY}&pageNo=1&numOfRows=10&dataType=JSON&base_date=${date}&base_time=${time}&nx=${nx}&ny=${ny}`;
  const weather = await fetch(url, { signal: AbortSignal.timeout(5000) }).then(r => r.json()).then(parseNcst).catch(() => null);
  if (weather) await sql`update weather_cache set weather = ${sql.json(weather)} where cell = ${cell}`;
  else await sql`update weather_cache set fetched_at = now() - make_interval(mins => ${WEATHER_REFRESH_MIN - RETRY_MIN}) where cell = ${cell}`;
  return answer(weather ?? old);
}
