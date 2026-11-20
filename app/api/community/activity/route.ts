import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login, postCols, toPost } from '@/lib/community-server.ts';

// GET: 내가 쓴 글·댓글 (latest 50 each). There is no profile page: nobody else can list one person's writing.
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const [posts, comments] = await Promise.all([
    sql`select ${postCols(sql)}, p.hidden from posts p join users u on u.id = p.user_id where p.user_id = ${uid} order by p.id desc limit 50`,
    sql`select c.id::int, c.post_id::int as "postId", c.body, c.created_at as "createdAt", c.hidden, p.place_name as "placeName", left(coalesce(p.title, p.body), 40) as "postBody"
      from comments c join posts p on p.id = c.post_id where c.user_id = ${uid} order by c.id desc limit 50`,
  ]);
  return json({ posts: posts.map(p => ({ ...toPost(p), hidden: p.hidden })), comments });
}
