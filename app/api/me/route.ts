import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ user: null });
  const [u] = await getSql()`select nickname, kakao_status from users where id = ${uid}`;
  return Response.json({ user: u ? { nickname: u.nickname, kakaoStatus: u.kakao_status } : null });
}
