import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { fcmTokenOf } from '@/lib/push.ts';

const B64U = /^[A-Za-z0-9_-]{16,200}$/;
const MAX_DEVICES = 5;

function parse(b: any): { endpoint: string; p256dh: string; auth: string } | null {
  const endpoint = b?.endpoint, p256dh = b?.keys?.p256dh, auth = b?.keys?.auth;
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !endpoint.startsWith('https://')) return null;
  if (typeof p256dh !== 'string' || !B64U.test(p256dh) || typeof auth !== 'string' || !B64U.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

// POST PushSubscription.toJSON() → save this browser for the logged-in user.
// POST { fcmToken } → save this Android app install (FCM); the token is stored as the endpoint.
// only: true → 이 기기만 남기기: also forget my other devices (the same alert rang once per device, e.g. two iPhone installs).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const fcm = fcmTokenOf(body);
  const s = fcm ? { endpoint: fcm, p256dh: null, auth: null } : parse(body);
  if (!s) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  await sql`insert into push_subscriptions (user_id, endpoint, p256dh, auth, kind) values (${uid}, ${s.endpoint}, ${s.p256dh}, ${s.auth}, ${fcm ? 'fcm' : 'web'})
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, kind = excluded.kind, created_at = now()`;
  // Keep the newest few devices so one user can't blow the Worker's per-run request budget.
  await sql`delete from push_subscriptions where user_id = ${uid} and id not in
    (select id from push_subscriptions where user_id = ${uid} order by created_at desc limit ${MAX_DEVICES})`;
  if (body?.only === true) await sql`delete from push_subscriptions where user_id = ${uid} and endpoint <> ${s.endpoint}`;
  return Response.json({ ok: true });
}

// GET → { count }: how many devices get my alerts (내 정보 offers 이 기기만 남기기 when more than one).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const [r] = await getSql()`select count(*)::int as n from push_subscriptions where user_id = ${uid}`;
  return Response.json({ count: r.n });
}

// DELETE { endpoint }
export async function DELETE(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const endpoint = (await req.json().catch(() => null))?.endpoint;
  if (typeof endpoint !== 'string') return Response.json({ error: 'bad request' }, { status: 400 });
  await getSql()`delete from push_subscriptions where endpoint = ${endpoint} and user_id = ${uid}`;
  return Response.json({ ok: true });
}
