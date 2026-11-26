import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { kstNow } from '@/lib/alert-logic.ts';

// POST: "쿠팡 들르고 오늘 패스 받기" was tapped (lib/pass.ts). Only the KST date is kept: no product, no click details.
export async function POST() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  await getSql()`update users set pass_on = ${kstNow(new Date()).date}::date where id = ${uid}`;
  return Response.json({ ok: true });
}
