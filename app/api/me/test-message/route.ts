import { getSql } from '@/lib/db.ts';
import { getValidAccessToken, sendMemo, type UserTokens } from '@/lib/kakao.ts';
import { pushAll, toPayload, type PushSub } from '@/lib/push.ts';
import { getUserId, kakaoEnv } from '@/lib/session.ts';

const TEXT = '🚌 테스트 알림이에요\n이 알림이 휴대폰에 떴다면 준비 완료!';

// Sends one test alert through every channel the user has (spec 9.1: check notifications actually show up).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const [u] = await sql`select id, access_token_enc, refresh_token_enc, access_expires_at, kakao_status from users where id = ${uid}`;
  if (!u) return Response.json({ error: 'login' }, { status: 401 });
  const origin = new URL(req.url).origin, url = `${origin}/alerts`;
  const subs = await sql`select endpoint, p256dh, auth from push_subscriptions where user_id = ${uid}` as PushSub[];
  const [push, kakao] = await Promise.all([
    pushAll(sql, process.env.VAPID_PRIVATE_KEY!, origin, subs, toPayload(TEXT, url)),
    (async () => {
      if (u.kakao_status !== 'ok') return false;
      const token = await getValidAccessToken(sql, kakaoEnv(), u as UserTokens);
      return !!token && sendMemo(token, TEXT, url);
    })(),
  ]);
  return Response.json({ push, kakao }, { status: push || kakao ? 200 : 502 });
}
