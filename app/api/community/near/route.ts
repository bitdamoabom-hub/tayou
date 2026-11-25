import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseLngLat } from '@/lib/geo.ts';
import { parsePlace, storyKinds, TOWN_RADII, TOWN_RADIUS } from '@/lib/community.ts';
import { feedQueryOk, feedRows, json } from '@/lib/community-server.ts';

const ACTIVE_DAYS = 30, MAX_PINS = 60, MAX_SPOTS = 40, MAX_STORIES = 40;

// GET ?near=lng,lat&r=500|1000|2000&dong=dong:<code>&cat=&before= → the 동네 tab "내 위치 주변": pins (stations in the radius,
// bus stops with posts or live reports), spots (live map reports), stories (posts with an exact location, of the chip's kinds,
// 30 days, newest first; spec 2026-11-25-town-map-sheet-design.md), and their reports and posts plus my 동네's, newest first.
// The location is only used for this query, never stored (spec 2026-11-20-town-map-design.md). Differs per person (blocks), so no CDN.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const near = parseLngLat(q.get('near'));
  const r = (TOWN_RADII as readonly number[]).includes(Number(q.get('r'))) ? Number(q.get('r')) : TOWN_RADIUS;
  const dong = q.get('dong'), cat = q.get('cat') ?? 'all', before = q.get('before');
  if (!near || (dong && parsePlace(dong)?.kind !== 'dong') || !feedQueryOk(cat, before)) return json({ error: 'bad request' }, 400);
  const sql = getSql();
  const pt = sql`st_makepoint(${near.lng}, ${near.lat})::geography`;
  const pins = await sql`
    with act as (
      select place, count(*) filter (where t = 'p')::int as posts, count(*) filter (where t = 'r')::int as reports
      from (select place, 'p' as t from posts where not hidden and created_at > now() - make_interval(days => ${ACTIVE_DAYS})
            union all select place, 'r' from reports where expires_at > now() and not hidden) x
      group by place)
    select * from (
      select 'subway_station:' || s.name as key, s.name, 'subway' as mode, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat,
             round(st_distance(s.geom, ${pt}))::int as dist, coalesce(a.posts, 0) as posts, coalesce(a.reports, 0) as reports,
             null::text as region, null::text as id, null::text as mobile_no
      from subway_stations s left join act a on a.place = 'subway_station:' || s.name
      where st_dwithin(s.geom, ${pt}, ${r})
      union all
      select a.place, st.name, 'bus', st_x(st.geom::geometry), st_y(st.geom::geometry), round(st_distance(st.geom, ${pt}))::int,
             a.posts, a.reports, st.region, st.id::text, st.mobile_no
      from act a join stations st on a.place = 'bus_stop:' || st.region || ':' || st.id
      where st_dwithin(st.geom, ${pt}, ${r})
    ) p order by dist limit ${MAX_PINS}`;
  const keys = pins.filter(p => p.posts || p.reports).map(p => p.key as string);
  if (dong) keys.push(dong);
  const uid = await getUserId();
  const kinds = storyKinds(cat);
  const notBlocked = uid ? sql`and p.user_id not in (select blocked_id from blocks where user_id = ${uid})` : sql``;
  const cols = sql`p.id::int, p.category, st_y(p.geom::geometry) as lat, st_x(p.geom::geometry) as lng,
    round(st_distance(p.geom, ${pt}))::int as dist, p.created_at as "createdAt",
    (select f.key from post_photos f where f.post_id = p.id order by f.idx limit 1) as photo`;
  const [rows, spots, stories] = await Promise.all([
    feedRows(sql, keys, cat, before, uid, { ...near, r }),
    before ? Promise.resolve([]) : sql`
      select ${cols}, p.title from posts p
      where p.ends_at > now() and not p.hidden and st_dwithin(p.geom, ${pt}, ${r}) ${notBlocked}
      order by dist limit ${MAX_SPOTS}`,
    before || !kinds.length ? Promise.resolve([]) : sql`
      select ${cols}, coalesce(p.title, left(split_part(p.body, E'\n', 1), 40)) as title from posts p
      where p.geom is not null and p.ends_at is null and not p.hidden and p.category = any(${kinds})
        and p.created_at > now() - make_interval(days => ${ACTIVE_DAYS}) and st_dwithin(p.geom, ${pt}, ${r}) ${notBlocked}
      order by p.created_at desc limit ${MAX_STORIES}`,
  ]);
  return json({ pins: before ? [] : pins, spots, stories, ...rows });
}
