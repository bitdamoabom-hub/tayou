import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { stationKeysFor } from '@/lib/station-names.ts';
import { matchKey } from '@/lib/subway-stations.ts';

// GET /api/subway/stations/search?q=역삼 — name prefix, "역" at the end ignored ("강남역" finds 강남). &city=dj: 대전 1호선 only, cap: all but it.
// No Hangul in q ("Myeongdong", "明洞", "ソウル駅"): the station-names table turns it into Korean names first, kept in its order.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams, raw = params.get('q')?.trim() ?? '';
  const q = raw.length > 1 ? raw.replace(/역$/, '') : raw;
  if (!q || q.length > 30) return Response.json({ error: 'q' }, { status: 400 });
  const sql = getSql();
  const c = params.get('city');
  const city = sql`(${c !== 'dj'} or '대전1호선' = any(lines)) and (${c !== 'cap'} or '대전1호선' <> all(lines))`;
  const esc = (s: string) => s.replace(/[\\%_]/g, c => '\\' + c);
  if (!/[가-힣]/.test(q)) {
    const keys = stationKeysFor(q);
    if (!keys.length) return Response.json({ stations: [] }, { headers: STOPS_CACHE });
    const rows = await sql`
      select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
      from subway_stations where name like any(${keys.map(k => esc(k) + '%')}::text[]) and ${city}`;
    const rank = (n: string) => keys.indexOf(matchKey(n));
    const stations = rows.filter(r => rank(r.name) >= 0).sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 20);
    return Response.json({ stations }, { headers: STOPS_CACHE });
  }
  const stations = await sql`
    select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from subway_stations where name like ${esc(q) + '%'} and ${city} order by realtime desc, length(name), name limit 20`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
