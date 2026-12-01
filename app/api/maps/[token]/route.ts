import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json } from '@/lib/community-server.ts';
import { loadHiddenGems } from '@/lib/food-picks-server.ts';
import type { MapVisibility } from '@/lib/food-tier.ts';

// GET /api/maps/[token] — someone's 비밀 지도 by its share link: private maps only for their owner, others see verified shops only.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{32}$/.test(token)) return json({ error: 'not_found' }, 404);
  const sql = getSql();
  const [m] = await sql<{ user_id: number; title: string; visibility: MapVisibility; handle: string | null }[]>`
    select m.user_id::int, m.title, m.visibility, u.handle from food_maps m join users u on u.id = m.user_id where m.share_token = ${token}
  `;
  const uid = await getUserId();
  const own = !!m && m.user_id === uid;
  if (!m || (m.visibility === 'private' && !own)) return json({ error: 'not_found' }, 404);

  const picks = await loadHiddenGems(sql, { uid, recBy: m.user_id, onlyVerified: !own });
  const notes = await sql<{ pick_id: number; note: string | null }[]>`
    select pick_id::int, note from food_votes where user_id = ${m.user_id}
  `;
  const noteOf = new Map(notes.map(n => [n.pick_id, n.note]));
  return json({
    map: { title: m.title, handle: m.handle ?? '미식가', visibility: m.visibility, own },
    picks: picks.map(p => ({ ...p, ownerNote: noteOf.get(p.id) ?? null })),
  });
}
