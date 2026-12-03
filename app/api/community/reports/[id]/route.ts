import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseReportInput, ttlMin } from '@/lib/community.ts';
import { json, login, writeBlock } from '@/lib/community-server.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

type Ctx = { params: Promise<{ id: string }> };
const badId = (id: string) => !/^\d{1,15}$/.test(id);

// PATCH (the POST body): my own active report; its place stays. Another kind or target says something else, so the 저도요
// it had go and it gets that kind's lifetime from now.
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (badId(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseReportInput(await req.json().catch(() => null), langOf(req));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const r = parsed.value, sql = getSql();
  const stop = await writeBlock(sql, uid, langOf(req));
  if (stop) return stop;
  const ok = await sql.begin(async tx => {
    const [old] = await tx`select kind, target_id from reports
      where id = ${id} and user_id = ${uid} and place = ${r.place} and expires_at > now() and not hidden for update`;
    if (!old) return false;
    await tx`update reports set target_id = ${r.targetId}, target_name = ${r.targetName}, kind = ${r.kind}, car = ${r.car}, note = ${r.note} where id = ${id}`;
    if (old.kind !== r.kind || old.target_id !== r.targetId) {
      await tx`update reports set expires_at = now() + make_interval(mins => ${ttlMin(r.kind)}) where id = ${id}`;
      await tx`delete from report_votes where report_id = ${id}`;
    }
    return true;
  });
  return ok ? json({ ok: true }) : json({ error: errText(req, 'err.reportGone') }, 404);
}

// DELETE: my own report, its 저도요 with it.
export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (badId(id)) return json({ error: 'bad request' }, 400);
  const uid = await getUserId();
  if (!uid) return login();
  const [gone] = await getSql()`delete from reports where id = ${id} and user_id = ${uid} returning 1`;
  return gone ? json({ ok: true }) : json({ error: errText(req, 'err.reportGone') }, 404);
}
