// Google Play subscription data, pure: the Play Developer API subscriptionsv2 response and real-time developer notifications (RTDN).
export const PACKAGE_NAME = 'kr.co.tayou.app';

// Canceled = auto-renew off but paid up to expiry; grace period = renewal payment retrying, access kept.
const LIVE = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_CANCELED', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD']);

export type PlaySubscription = { active: boolean; expiresAt: string; linkedToken: string | null; productId: string | null };

/** purchases.subscriptionsv2.get → what we store. null when the shape isn't a subscription. */
export function parsePlaySubscription(json: unknown, now = Date.now()): PlaySubscription | null {
  const j = json as { subscriptionState?: unknown; lineItems?: { expiryTime?: unknown; productId?: unknown }[]; linkedPurchaseToken?: unknown } | null;
  if (!j || typeof j.subscriptionState !== 'string' || !Array.isArray(j.lineItems) || !j.lineItems.length) return null;
  const times = j.lineItems.map(l => (typeof l.expiryTime === 'string' ? Date.parse(l.expiryTime) : NaN));
  if (times.some(isNaN)) return null;
  const i = times.indexOf(Math.max(...times));
  const expiresAt = j.lineItems[i].expiryTime as string;
  return {
    active: LIVE.has(j.subscriptionState) && times[i] > now,
    expiresAt,
    linkedToken: typeof j.linkedPurchaseToken === 'string' ? j.linkedPurchaseToken : null,
    productId: typeof j.lineItems[i].productId === 'string' ? (j.lineItems[i].productId as string) : null,
  };
}

/** Pub/Sub push body → the subscription notification for our app, or null (test notifications, one-time products, junk). */
export function parseRtdn(body: unknown): { purchaseToken: string; type: number } | null {
  const data = (body as { message?: { data?: unknown } } | null)?.message?.data;
  if (typeof data !== 'string') return null;
  try {
    const n = JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as { packageName?: string; subscriptionNotification?: { purchaseToken?: unknown; notificationType?: unknown } };
    const s = n.subscriptionNotification;
    if (n.packageName !== PACKAGE_NAME || typeof s?.purchaseToken !== 'string' || typeof s.notificationType !== 'number') return null;
    return { purchaseToken: s.purchaseToken, type: s.notificationType };
  } catch {
    return null;
  }
}

/** A purchase token is claimed by the first account that sends it. */
export const claimDecision = (existingOwner: number | null, userId: number): 'insert' | 'update' | 'conflict' =>
  existingOwner === null ? 'insert' : existingOwner === userId ? 'update' : 'conflict';
