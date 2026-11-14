import { getSql } from '@/lib/db.ts';
import { pushAll, toPayload, type PushSub } from '@/lib/push.ts';
import { getUserId } from '@/lib/session.ts';

const TEXT = '🚌 테스트 알림이에요\n이 알림이 휴대폰에 떴다면 준비 완료!';

// Sends one test push to every device the user has (spec 9.1: check notifications actually show up).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const origin = new URL(req.url).origin;
  const subs = await sql`select endpoint, p256dh, auth from push_subscriptions where user_id = ${uid}` as PushSub[];
  const push = await pushAll(sql, process.env.VAPID_PRIVATE_KEY!, origin, subs, toPayload(TEXT, `${origin}/alerts`));
  return Response.json({ push }, { status: push ? 200 : 502 });
}
