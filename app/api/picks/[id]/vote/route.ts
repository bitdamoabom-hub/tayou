import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { loadHiddenGems, loadPickNotes, resolvePickId, syncPickTrust } from '@/lib/food-picks-server.ts';
import { parseRecInput } from '@/lib/food-tier.ts';

// PUT /api/picks/[id]/vote — my recommendation (내 지도에 담기): needs, verdict, menu, note. Replaces my 인정/안 맞음 judgment.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  const rec = parseRecInput(await req.json().catch(() => null));
  if (!rec) return json({ error: 'invalid_vote' }, 400);
  if ([rec.menu ?? '', rec.note ?? ''].some(t => t && blockedText(t))) {
    return json({ error: '연락처, 링크, 부적절한 표현은 남길 수 없어요.' }, 400);
  }

  await ensureHandle(sql, uid);
  await sql`
    insert into food_votes (pick_id, user_id, needs, verdict, menu, note)
    values (${pickId}, ${uid}, ${rec.needs}, ${rec.verdict}, ${rec.menu}, ${rec.note})
    on conflict (pick_id, user_id) do update set
      needs = excluded.needs, verdict = excluded.verdict, menu = excluded.menu, note = excluded.note, updated_at = now()
  `;
  await sql`delete from food_judgments where pick_id = ${pickId} and user_id = ${uid}`;
  await syncPickTrust(sql, pickId);

  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  const notes = await loadPickNotes(sql, pickId, uid);
  return json({ pick, notes });
}

// DELETE /api/picks/[id]/vote — take the shop off my map.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return login();

  const { id } = await params;
  const sql = getSql();
  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  await sql`delete from food_votes where pick_id = ${pickId} and user_id = ${uid}`;
  await syncPickTrust(sql, pickId);

  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  const notes = await loadPickNotes(sql, pickId, uid);
  return json({ pick, notes });
}
