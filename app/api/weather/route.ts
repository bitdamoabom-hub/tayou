import { getSql, countCall, KMA_LIMIT } from '@/lib/db.ts';
import { kmaBase, parseNcst } from '@/lib/weather.ts';

const URL_BASE = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst';
const intIn = (v: string | null, min: number, max: number) => (v && /^\d{1,3}$/.test(v) && +v >= min && +v <= max ? +v : null);

// GET /api/weather?nx=60&ny=127 — 기상청 초단기실황 for that grid cell. Everyone in the cell shares one call per 10 minutes (CDN).
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const nx = intIn(p.get('nx'), 1, 149), ny = intIn(p.get('ny'), 1, 253);
  if (nx === null || ny === null) return Response.json({ error: 'bad request' }, { status: 400 });
  const cache = { 'Cache-Control': 'public, max-age=300, s-maxage=600' };
  if ((await countCall(getSql(), 'kma_ultra')) > KMA_LIMIT) return Response.json({ weather: null }, { headers: cache });
  const { date, time } = kmaBase(new Date());
  // The key is already URL-encoded: append it raw, never through URLSearchParams.
  const url = `${URL_BASE}?ServiceKey=${process.env.DATA_GO_KR_SERVICE_KEY}&pageNo=1&numOfRows=10&dataType=JSON&base_date=${date}&base_time=${time}&nx=${nx}&ny=${ny}`;
  const weather = await fetch(url, { signal: AbortSignal.timeout(5000) }).then(r => r.json()).then(parseNcst).catch(() => null);
  // A failure is cached briefly so a broken API isn't hammered, but retried soon.
  return Response.json({ weather }, { headers: weather ? cache : { 'Cache-Control': 'public, max-age=60, s-maxage=60' } });
}
