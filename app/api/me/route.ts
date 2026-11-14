import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ user: null });
  const [u] = await getSql()`select nickname, email, paused_until::text from users where id = ${uid}`;
  return Response.json({ user: u ? { nickname: u.nickname, email: u.email, pausedUntil: u.paused_until } : null });
}

// PATCH { pausedUntil: 'YYYY-MM-DD' | null }: 휴가 모드. Recurring alerts stay quiet through that KST date.
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const v = (await req.json().catch(() => null))?.pausedUntil;
  if (v !== null && !(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)))) {
    return Response.json({ error: '날짜가 올바르지 않아요.' }, { status: 400 });
  }
  await getSql()`update users set paused_until = ${v}::date where id = ${uid}`;
  return Response.json({ ok: true });
}
