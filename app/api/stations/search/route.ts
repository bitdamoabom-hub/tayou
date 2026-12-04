import { getSql, STOPS_CACHE } from '@/lib/db.ts';
import { parseLngLat } from '@/lib/geo.ts';
import { stationKeysFor } from '@/lib/station-names.ts';

// GET /api/stations/search?q=수원역[&near=lng,lat][&city=dj|cap]
// city=dj: Daejeon's stops only, cap: all but Daejeon's (lib/region.ts searchCity).
// With near: nearest first, plus dist_m (same-name stops exist far apart, e.g. 찬우물 in 과천 and 연천).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim().slice(0, 30);
  if (q.length < 2) return Response.json({ stations: [] });
  const near = parseLngLat(params.get('near'));
  const esc = (s: string) => s.replace(/[\\%_]/g, m => '\\' + m);
  const hangul = /[가-힣]/.test(q);
  // No Hangul ("Myeongdong", "明洞"): stops named after the matching subway stations (명동, 명동역4번출구); else q as typed (stop numbers).
  const keys = hangul ? [] : stationKeysFor(q, 3).map(k => (k === '서울' ? '서울역' : k));
  const starts = (keys.length ? keys : [q]).map(s => `${esc(s)}%`);
  const like = starts.map(s => `%${s}`);
  // ...and stops whose own translation has it (stations.names): English without spaces or hyphens ("myeongdong" = "Myeong-dong").
  const en = hangul ? '' : q.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const tr = hangul ? '' : `%${esc(q)}%`;
  const sql = getSql(), city = params.get('city');
  const match = sql`(s.name like any(${like}::text[]) or trim(s.mobile_no) = ${q.padStart(5, '0')}
      or (${tr} <> '' and s.names is not null and (s.names->>'zh' like ${tr} or s.names->>'ja' like ${tr}
        or (${en.length >= 3} and regexp_replace(lower(s.names->>'en'), '[^a-z0-9]+', '', 'g') like ${`%${en}%`}))))
    and not s.hidden and s.name not like '%(미정차)%' and (${city !== 'dj'} or s.region = 'dj') and (${city !== 'cap'} or s.region <> 'dj')`;
  const cols = sql`s.region, s.id::text, s.name, s.mobile_no, s.heading, s.toward, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat`;
  const stations = near
    ? await sql`
        select ${cols}, round(st_distance(s.geom, st_makepoint(${near.lng}, ${near.lat})::geography))::int as dist_m
        from stations s where ${match}
        order by s.geom <-> st_makepoint(${near.lng}, ${near.lat})::geography limit 30`
    : await sql`select ${cols} from stations s where ${match}
        order by s.name like any(${starts}::text[]) desc, length(s.name) limit 30`; // 수원역 before 가수원역 (대전)
  return Response.json({ stations }, { headers: STOPS_CACHE });
}
