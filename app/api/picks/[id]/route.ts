import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json } from '@/lib/community-server.ts';
import { loadHiddenGems, loadPickNotes, resolvePickId } from '@/lib/food-picks-server.ts';

// GET /api/picks/[id] — accepts numeric id ("1") or legacy slug ("p3").
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sql = getSql();
  const pickId = await resolvePickId(sql, id);
  if (!pickId) return json({ error: 'not_found' }, 404);

  const uid = await getUserId();
  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  if (!pick) return json({ error: 'not_found' }, 404);

  const notes = await loadPickNotes(sql, pickId, uid);
  return json({ pick, notes });
}
