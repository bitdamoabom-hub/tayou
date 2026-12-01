import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json } from '@/lib/community-server.ts';
import { loadHiddenGems } from '@/lib/food-picks-server.ts';
import { distM, parseLngLat } from '@/lib/geo.ts';
import { SIMILAR_RADIUS_M, similarName } from '@/lib/food-tier.ts';

// GET /api/picks/similar?at=lng,lat&name=<q> — shops within 50 m (name-alike when a name is given), for "혹시 이 집인가요?"
// before a hand-pinned shop is registered. Unverified shops included.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const at = parseLngLat(p.get('at'));
  if (!at) return json({ error: 'bad' }, 400);
  const name = (p.get('name') ?? '').trim().slice(0, 60);
  const sql = getSql();
  const near = await sql<{ id: number; name: string; lat: number; lng: number }[]>`
    select id::int, name, lat, lng from food_picks
    where status = 'published' and lat between ${at.lat - 0.001} and ${at.lat + 0.001} and lng between ${at.lng - 0.0013} and ${at.lng + 0.0013}
  `;
  const ids = near.filter(r => distM(at, r) <= SIMILAR_RADIUS_M && (!name || similarName(name, r.name))).map(r => r.id);
  if (!ids.length) return json({ picks: [] });
  const uid = await getUserId();
  const picks = [];
  for (const id of ids) picks.push(...await loadHiddenGems(sql, { uid, pickId: id }));
  return json({ picks });
}
