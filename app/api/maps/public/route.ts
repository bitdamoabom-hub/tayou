import { getSql } from '@/lib/db.ts';
import { json } from '@/lib/community-server.ts';

// GET /api/maps/public — 남의 비밀 지도 엿보기: public maps with at least one verified shop, most shops first.
export async function GET() {
  const sql = getSql();
  const maps = await sql<{ token: string; title: string; handle: string; count: number }[]>`
    select m.share_token as token, m.title, coalesce(u.handle, '미식가') as handle, count(*)::int as count
    from food_maps m
    join users u on u.id = m.user_id
    join food_votes v on v.user_id = m.user_id
    join food_picks p on p.id = v.pick_id and p.verified and p.status = 'published'
    where m.visibility = 'public'
    group by m.share_token, m.title, u.handle
    order by count desc
    limit 20
  `;
  return json({ maps });
}
