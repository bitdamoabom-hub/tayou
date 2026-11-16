import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { claimDecision } from '@/lib/play.ts';
import { applySubscription, fetchPlaySubscription } from '@/lib/play-api.ts';
import { planOf } from '@/lib/subscription.ts';

// POST { purchaseToken } from the Android app after a Play purchase (or on app start, to restore): verify with Google, then save.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const token = (await req.json().catch(() => null))?.purchaseToken;
  if (typeof token !== 'string' || !/^[A-Za-z0-9._:-]{10,4096}$/.test(token)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  const [owner] = await sql`select user_id from subscriptions where purchase_token = ${token}`;
  if (claimDecision(owner ? Number(owner.user_id) : null, uid) === 'conflict') {
    return Response.json({ error: '이미 다른 계정에 연결된 구독이에요.' }, { status: 409 });
  }
  let s;
  try {
    s = await fetchPlaySubscription(token);
  } catch (e) {
    console.error('play verify failed', (e as Error).message);
    return Response.json({ error: '구독을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' }, { status: 502 });
  }
  if (!s?.active) return Response.json({ error: '유효한 구독이 아니에요.' }, { status: 402 });
  await applySubscription(sql, uid, token, s);
  const p = await planOf(sql, uid);
  return Response.json({ plan: p.plan, planUntil: p.until });
}
