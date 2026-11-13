import { getSql } from '@/lib/db.ts';
import { getValidAccessToken, sendMemo, type UserTokens } from '@/lib/kakao.ts';
import { getUserId, kakaoEnv } from '@/lib/session.ts';

// Sends one test KakaoTalk message to the logged-in user (spec 9.1: check notifications actually show up).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const [u] = await sql`select id, access_token_enc, refresh_token_enc, access_expires_at from users where id = ${uid}`;
  if (!u) return Response.json({ error: 'login' }, { status: 401 });
  const token = await getValidAccessToken(sql, kakaoEnv(), u as UserTokens);
  if (!token) return Response.json({ error: 'reauth' }, { status: 401 });
  const ok = await sendMemo(token, '🚌 테스트 알림이에요. 이 메시지가 휴대폰 알림으로 떴다면 준비 완료!', `${new URL(req.url).origin}/alerts`);
  return Response.json({ ok }, { status: ok ? 200 : 502 });
}
