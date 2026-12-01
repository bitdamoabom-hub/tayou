import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { loadHiddenGems, loadPickNotes, resolvePickId, syncPickVotesCount } from '@/lib/food-picks-server.ts';
import { parseVoteInput } from '@/lib/food-tier.ts';

// PUT /api/picks/[id]/vote — 1 user = 1 recommendation (+1) + up to 3 keywords + situation/value poll + short note.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  const body = await req.json().catch(() => null);
  const vote = parseVoteInput(body);
  if (!vote) return json({ error: 'invalid_vote' }, 400);
  if (vote.note && blockedText(vote.note)) {
    return json({ error: '연락처, 링크, 부적절한 표현은 남길 수 없어요.' }, 400);
  }

  await ensureHandle(sql, uid);
  await sql`
    insert into food_votes (pick_id, user_id, keywords, situation, value_feel, note)
    values (${pickId}, ${uid}, ${vote.keywords}, ${vote.situation}, ${vote.valueFeel}, ${vote.note})
    on conflict (pick_id, user_id) do update set
      keywords = excluded.keywords,
      situation = excluded.situation,
      value_feel = excluded.value_feel,
      note = excluded.note,
      updated_at = now()
  `;
  await syncPickVotesCount(sql, pickId);

  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  const notes = await loadPickNotes(sql, pickId);
  return json({ pick, notes });
}

// DELETE /api/picks/[id]/vote — withdraw my +1 recommendation & vote for this restaurant.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  await sql`delete from food_votes where pick_id = ${pickId} and user_id = ${uid}`;
  await syncPickVotesCount(sql, pickId);

  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  const notes = await loadPickNotes(sql, pickId);
  return json({ pick, notes });
}
