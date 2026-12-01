import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login } from '@/lib/community-server.ts';
import { loadHiddenGems } from '@/lib/food-picks-server.ts';
import { distM, parseLngLat } from '@/lib/geo.ts';
import { JUDGE_PER_DAY, JUDGE_RADIUS_M, judgeQueue, kstDayStartUtc } from '@/lib/food-tier.ts';

// GET /api/picks/judge-queue?at=lng,lat — today's 판정 cards (D): shops others recommended within 1.5 km that I haven't
// registered, recommended, judged or bookmarked. 3 a day, judgments + bookmarks made today counted.
export async function GET(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const at = parseLngLat(new URL(req.url).searchParams.get('at'));
  const sql = getSql();
  const since = kstDayStartUtc(new Date());
  const [{ n }] = await sql<{ n: number }[]>`
    select (select count(*) from food_judgments where user_id = ${uid} and created_at >= ${since})
         + (select count(*) from food_bookmarks where user_id = ${uid} and created_at >= ${since}) as n
  `;
  const left = Math.max(0, JUDGE_PER_DAY - Number(n));
  if (!at || !left) return json({ cards: [], left });

  const dLat = JUDGE_RADIUS_M / 111_320, dLng = dLat / Math.cos((at.lat * Math.PI) / 180);
  const rows = await sql<{ id: number; lat: number; lng: number; verified: boolean }[]>`
    select p.id::int, p.lat, p.lng, p.verified from food_picks p
    where p.status = 'published'
      and p.lat between ${at.lat - dLat} and ${at.lat + dLat} and p.lng between ${at.lng - dLng} and ${at.lng + dLng}
      and p.created_by is distinct from ${uid}
      and exists (select 1 from food_votes v where v.pick_id = p.id)
      and not exists (select 1 from food_votes v where v.pick_id = p.id and v.user_id = ${uid})
      and not exists (select 1 from food_judgments j where j.pick_id = p.id and j.user_id = ${uid})
      and not exists (select 1 from food_bookmarks b where b.pick_id = p.id and b.user_id = ${uid})
  `;
  const cands = rows.map(r => ({ ...r, dist: Math.round(distM(at, r)) })).filter(r => r.dist <= JUDGE_RADIUS_M);
  const cards = [];
  for (const c of judgeQueue(cands, new Set(), left)) {
    const [pick] = await loadHiddenGems(sql, { uid, pickId: c.id });
    if (pick) cards.push({ ...pick, dist: c.dist });
  }
  return json({ cards, left });
}
