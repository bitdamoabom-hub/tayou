import { getSql } from '@/lib/db.ts';
import { parsePlace } from '@/lib/community.ts';
import { postCols, toPost } from '@/lib/community-server.ts';

// GET ?key=bus_stop:seoul:100000385 → the place's active reports and latest posts (the ticker, the 이야기 tab and the chips share it).
// Same for everyone looking at the place: CDN 20 s (blocked people are hidden on the phone by author key). A writer adds
// &fresh=<time> once to see their own report or post at once.
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get('key');
  if (!parsePlace(key)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  const [reports, posts] = await Promise.all([
    sql`
      select r.id::int, r.target_id as "targetId", r.target_name as "targetName", r.kind, r.car, r.note, r.created_at as "createdAt",
             (select count(*)::int from report_votes v where v.report_id = r.id) as votes
      from reports r where r.place = ${key} and r.expires_at > now() and not r.hidden
      order by r.created_at desc limit 50`,
    sql`select ${postCols(sql)} from posts p join users u on u.id = p.user_id
      where p.place = ${key} and not p.hidden order by p.id desc limit 20`,
  ]);
  return Response.json({ reports, posts: posts.map(toPost) }, { headers: { 'Cache-Control': 'public, s-maxage=20' } });
}
