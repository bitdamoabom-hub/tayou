import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json, login, writeBlock } from '@/lib/community-server.ts';
import { loadHiddenGems, resolvePickId, syncPickTrust } from '@/lib/food-picks-server.ts';
import { parseJudgment } from '@/lib/food-tier.ts';

// POST /api/picks/[id]/judge { verdict: 'agree' | 'nope' } — 가봤는데 인정 / 나랑 안 맞음 on someone else's recommendation.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  const verdict = parseJudgment(await req.json().catch(() => null));
  if (!verdict) return json({ error: 'bad' }, 400);

  const [rec] = await sql`select 1 from food_votes where pick_id = ${pickId} and user_id = ${uid}`;
  if (rec) return json({ error: 'already_recommended' }, 409);

  await sql`
    insert into food_judgments (pick_id, user_id, verdict) values (${pickId}, ${uid}, ${verdict})
    on conflict (pick_id, user_id) do update set verdict = excluded.verdict
  `;
  await syncPickTrust(sql, pickId);
  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  return json({ pick });
}
