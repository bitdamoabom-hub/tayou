import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json } from '@/lib/community-server.ts';
import { loadScoutLeaderboard } from '@/lib/food-picks-server.ts';

// GET /api/picks/leaderboard — top hidden-gem scouts (submitters) + current user's scout tier.
export async function GET() {
  const uid = await getUserId();
  const sql = getSql();
  const data = await loadScoutLeaderboard(sql, uid, 10);
  return json(data);
}
