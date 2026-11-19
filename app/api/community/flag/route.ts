import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';

const REASONS = ['spam', 'abuse', 'privacy', 'false', 'etc'];
const HIDE_AT = 3; // flags from different users

// POST { type: 'report', id, reason }: 신고. Three different users hide it until an operator looks.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (b?.type !== 'report' || !Number.isSafeInteger(b.id) || b.id <= 0 || !REASONS.includes(b.reason)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  await sql`insert into flags (target_type, target_id, user_id, reason) values ('report', ${b.id}, ${uid}, ${b.reason}) on conflict do nothing`;
  await sql`update reports set hidden = true where id = ${b.id}
    and (select count(*) from flags where target_type = 'report' and target_id = ${b.id}) >= ${HIDE_AT}`;
  return Response.json({ ok: true });
}
