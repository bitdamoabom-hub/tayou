import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { CATEGORIES, FEED_PAGE, parsePlace } from '@/lib/community.ts';
import { json, postCols, toPost } from '@/lib/community-server.ts';

const MAX_KEYS = 12;

// GET ?keys=<place>,<place>&cat=all|report|<category>&before=<post id> → the 동네 tab (and home's 내 길 소식 with cat=report):
// my places' active reports (first page only) and their posts, newest first, 20 a page. Differs per person, so no CDN.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const keys = [...new Set((q.get('keys') ?? '').split(',').filter(k => parsePlace(k)))].slice(0, MAX_KEYS);
  const cat = q.get('cat') ?? 'all', before = q.get('before');
  if ((cat !== 'all' && cat !== 'report' && !CATEGORIES[cat]) || (before && !/^\d{1,15}$/.test(before))) return json({ error: 'bad request' }, 400);
  if (!keys.length) return json({ reports: [], posts: [], more: false });
  const sql = getSql(), uid = await getUserId();
  const [reports, rows] = await Promise.all([
    !before && (cat === 'all' || cat === 'report') ? sql`
      select r.id::int, r.place, r.place_name as "placeName", r.target_id as "targetId", r.target_name as "targetName", r.kind, r.car, r.note,
             r.created_at as "createdAt", (select count(*)::int from report_votes v where v.report_id = r.id) as votes
      from reports r where r.place = any(${keys}) and r.expires_at > now() and not r.hidden
      order by r.created_at desc limit 50` : Promise.resolve([]),
    cat === 'report' ? Promise.resolve([]) : sql`
      select ${postCols(sql)} from posts p join users u on u.id = p.user_id
      where p.place = any(${keys}) and not p.hidden ${CATEGORIES[cat] ? sql`and p.category = ${cat}` : sql``}
        ${before ? sql`and p.id < ${before}` : sql``}
        ${uid ? sql`and p.user_id not in (select blocked_id from blocks where user_id = ${uid})` : sql``}
      order by p.id desc limit ${FEED_PAGE + 1}`,
  ]);
  return json({ reports, posts: rows.slice(0, FEED_PAGE).map(toPost), more: rows.length > FEED_PAGE });
}
