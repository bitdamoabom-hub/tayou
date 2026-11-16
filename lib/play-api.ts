// Play Developer API calls (server only). PLAY_SERVICE_ACCOUNT = service account JSON with Play Console order/subscription access.
import type { Sql } from 'postgres';
import { googleAccessToken } from './google-auth.ts';
import { PACKAGE_NAME, parsePlaySubscription, type PlaySubscription } from './play.ts';
import { planOf } from './subscription.ts';

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases`;

async function auth(): Promise<string> {
  const sa = process.env.PLAY_SERVICE_ACCOUNT;
  if (!sa) throw new Error('PLAY_SERVICE_ACCOUNT is not set');
  return `Bearer ${await googleAccessToken(sa, SCOPE)}`;
}

/** The subscription behind a purchase token; null when Play doesn't know the token. Throws on other errors (caller retries). */
export async function fetchPlaySubscription(token: string): Promise<PlaySubscription | null> {
  const r = await fetch(`${BASE}/subscriptionsv2/tokens/${encodeURIComponent(token)}`, { headers: { Authorization: await auth() }, signal: AbortSignal.timeout(8000) });
  if (r.status === 404 || r.status === 410) return null;
  if (!r.ok) throw new Error(`play subscriptionsv2 ${r.status}`);
  return parsePlaySubscription(await r.json());
}

/** Saves an active subscription for this user (and drops the token it replaced), or removes a dead one and trims to free. */
export async function applySubscription(sql: Sql, userId: number, token: string, s: PlaySubscription): Promise<void> {
  if (s.active) {
    await sql`insert into subscriptions (purchase_token, user_id, product_id, expires_at) values (${token}, ${userId}, ${s.productId ?? ''}, ${s.expiresAt})
      on conflict (purchase_token) do update set expires_at = excluded.expires_at, product_id = excluded.product_id, updated_at = now()`;
    if (s.linkedToken) await sql`delete from subscriptions where purchase_token = ${s.linkedToken} and user_id = ${userId}`;
    return;
  }
  await sql`delete from subscriptions where purchase_token = ${token}`;
  if ((await planOf(sql, userId)).plan === 'free') await sql`select trim_to_free(${userId})`;
}
