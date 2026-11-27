import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { stationKeysFor } from '@/lib/station-names.ts';
import { matchKey } from '@/lib/subway-stations.ts';

// GET /api/subway/stations/search?q=역삼 — name prefix, "역" at the end ignored ("강남역" finds 강남).
// No Hangul in q ("Myeongdong", "明洞", "ソウル駅"): the station-names table turns it into Korean names first, kept in its order.
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  const q = raw.length > 1 ? raw.replace(/역$/, '') : raw;
  if (!q || q.length > 30) return Response.json({ error: 'q' }, { status: 400 });
  const esc = (s: string) => s.replace(/[\\%_]/g, c => '\\' + c);
  if (!/[가-힣]/.test(q)) {
    const keys = stationKeysFor(q);
    if (!keys.length) return Response.json({ stations: [] }, { headers: STOPS_CACHE });
    const rows = await getSql()`
      select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
      from subway_stations where name like any(${keys.map(k => esc(k) + '%')}::text[])`;
    const rank = (n: string) => keys.indexOf(matchKey(n));
    const stations = rows.filter(r => rank(r.name) >= 0).sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 20);
    return Response.json({ stations }, { headers: STOPS_CACHE });
  }
  const stations = await getSql()`
    select name, lines, realtime, st_x(geom::geometry) as lng, st_y(geom::geometry) as lat
    from subway_stations where name like ${esc(q) + '%'} order by realtime desc, length(name), name limit 20`;
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
