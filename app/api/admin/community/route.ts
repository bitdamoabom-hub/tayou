import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { ensureHandle, isAdmin, json, photoKeys } from '@/lib/community-server.ts';
import { deletePhotos, movePhotos } from '@/lib/photos-server.ts';

const TABLE = { report: 'reports', post: 'posts', comment: 'comments' } as const;
type T = keyof typeof TABLE;

// GET: everything flagged (newest flag first), with its text, whether it's hidden, and who wrote it (user id, for 쓰기 정지).
// Operators only (ADMIN_USER_IDS).
export async function GET() {
  if (!isAdmin(await getUserId())) return json({ error: 'forbidden' }, 403);
  const sql = getSql();
  const rows = await sql`
    select f.target_type as type, f.target_id::int as id, count(*)::int as flags, max(f.created_at) as at,
           array_agg(distinct f.reason) as reasons,
           coalesce(r.note, r.kind, case when p.id is not null then concat_ws(' — ', p.title, nullif(p.body, '')) end, c.body) as text,
           (select array_agg(f.key order by f.idx) from post_photos f where f.post_id = p.id) as photos, coalesce(r.place_name, p.place_name, cp.place_name) as place,
           coalesce(r.hidden, p.hidden, c.hidden) as hidden, coalesce(r.user_id, p.user_id, c.user_id)::int as "userId",
           coalesce(c.post_id, p.id)::int as "postId", (u.banned_at is not null) as banned
    from flags f
    left join reports r on f.target_type = 'report' and r.id = f.target_id
    left join posts p on f.target_type = 'post' and p.id = f.target_id
    left join comments c on f.target_type = 'comment' and c.id = f.target_id
    left join posts cp on cp.id = c.post_id
    left join users u on u.id = coalesce(r.user_id, p.user_id, c.user_id)
    group by 1, 2, r.note, r.kind, p.title, p.body, c.body, r.place_name, p.place_name, cp.place_name, r.hidden, p.hidden, c.hidden, r.user_id, p.user_id, c.user_id, c.post_id, p.id, u.banned_at
    order by at desc limit 200`;
  return json({ items: rows.filter(r => r.text !== null) }); // rows whose target is gone are left out
}

// PATCH { type, id, action: 'hide' | 'show' | 'delete' } or { userId, action: 'ban' | 'unban' | 'rename' }.
// rename: a bad 닉네임 the filter missed → a new auto one (people can't change their own).
export async function PATCH(req: Request) {
  if (!isAdmin(await getUserId())) return json({ error: 'forbidden' }, 403);
  const b = await req.json().catch(() => null), sql = getSql();
  if (b?.action === 'rename' && Number.isSafeInteger(b.userId)) {
    await sql`update users set handle = null where id = ${b.userId}`;
    return json({ ok: true, handle: await ensureHandle(sql, b.userId) });
  }
  if ((b?.action === 'ban' || b?.action === 'unban') && Number.isSafeInteger(b.userId)) {
    await sql`update users set banned_at = ${b.action === 'ban' ? sql`now()` : null} where id = ${b.userId}`;
    return json({ ok: true });
  }
  if (!(b?.type in TABLE) || !Number.isSafeInteger(b.id) || !['hide', 'show', 'delete'].includes(b.action)) return json({ error: 'bad request' }, 400);
  const t = sql(TABLE[b.type as T]), post = b.type === 'post';
  if (b.action === 'delete') {
    const [gone] = await sql`delete from ${t} where id = ${b.id}
      returning ${b.type === 'comment' ? sql`post_id` : sql`id`} as ref ${post ? sql`, ${photoKeys(sql)}` : sql``}`;
    if (gone && b.type === 'comment') await sql`update posts set comment_count = greatest(comment_count - 1, 0) where id = ${gone.ref}`;
    if (gone && post) await deletePhotos(gone.keys);
    await sql`delete from flags where target_type = ${b.type} and target_id = ${b.id}`;
  } else {
    const hide = b.action === 'hide'; // only a real change moves photos
    const [changed] = await sql`update ${t} set hidden = ${hide} where id = ${b.id} ${post ? sql`and hidden = ${!hide} returning ${photoKeys(sql)}` : sql``}`;
    if (changed && post) await movePhotos(changed.keys, hide ? 'held' : 'p');
    if (b.action === 'show') await sql`delete from flags where target_type = ${b.type} and target_id = ${b.id}`; // looked at: clear
  }
  return json({ ok: true });
}
