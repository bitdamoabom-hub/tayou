import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login } from '@/lib/community-server.ts';
import { resolvePickId } from '@/lib/food-picks-server.ts';

// POST /api/picks/[id]/bookmark — toggle "가볼게요" wishlist for the logged-in user.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  const deleted = await sql`
    delete from food_bookmarks where pick_id = ${pickId} and user_id = ${uid} returning pick_id
  `;
  if (deleted.length) return json({ bookmarked: false });

  await sql`
    insert into food_bookmarks (pick_id, user_id) values (${pickId}, ${uid}) on conflict do nothing
  `;
  return json({ bookmarked: true });
}
