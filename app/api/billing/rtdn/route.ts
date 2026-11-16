import { timingSafeEqual } from 'node:crypto';
import { getSql } from '@/lib/db.ts';
import { parseRtdn } from '@/lib/play.ts';
import { applySubscription, fetchPlaySubscription } from '@/lib/play-api.ts';

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Google Play real-time developer notifications via a Pub/Sub push subscription to /api/billing/rtdn?secret=RTDN_SECRET.
// Every notification (renewed, canceled, expired, refunded, on hold…) is re-checked against the Play API, so its type doesn't matter.
// shortcut: a missed notification leaves expires_at stale (planOf then reads free after expiry, but extras stay on); if that shows up,
// re-check expired rows once a day from the Worker.
export async function POST(req: Request) {
  const secret = process.env.RTDN_SECRET;
  if (!secret || !same(new URL(req.url).searchParams.get('secret') ?? '', secret)) return new Response(null, { status: 401 });
  const n = parseRtdn(await req.json().catch(() => null));
  if (!n) return new Response(null, { status: 204 });
  const sql = getSql();
  const [row] = await sql`select user_id from subscriptions where purchase_token = ${n.purchaseToken}`;
  if (!row) return new Response(null, { status: 204 }); // not claimed yet: the app's POST /api/billing/google will record it
  try {
    const s = await fetchPlaySubscription(n.purchaseToken);
    await applySubscription(sql, Number(row.user_id), n.purchaseToken, s ?? { active: false, expiresAt: '', linkedToken: null, productId: null });
  } catch (e) {
    console.error('rtdn failed', n.type, (e as Error).message);
    return new Response(null, { status: 500 }); // Pub/Sub retries
  }
  return new Response(null, { status: 204 });
}
