// Monthly subscription through Google Play, Android app only. The server verifies every token with Google (/api/billing/google).

export const SUBSCRIPTION_ID = 'tayou_plus_monthly';
export const SUBSCRIPTION_MANAGE_URL = `https://play.google.com/store/account/subscriptions?sku=${SUBSCRIPTION_ID}&package=kr.co.tayou.app`;

const plugin = () => import('@capgo/native-purchases');

const claim = (purchaseToken: string) =>
  fetch('/api/billing/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purchaseToken }) });

/** Price text from Play (e.g. "₩2,900"), or null when Play can't tell. */
export async function subscriptionPrice(): Promise<string | null> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  const { products } = await NativePurchases.getProducts({ productIdentifiers: [SUBSCRIPTION_ID], productType: PURCHASE_TYPE.SUBS });
  return products[0]?.priceString ?? null;
}

/** Opens the Play purchase sheet, then records the purchase on our server. */
export async function buySubscription(): Promise<'ok' | 'cancel' | 'fail'> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  let token: string | undefined;
  try {
    token = (await NativePurchases.purchaseProduct({ productIdentifier: SUBSCRIPTION_ID, planIdentifier: SUBSCRIPTION_ID, productType: PURCHASE_TYPE.SUBS })).purchaseToken;
  } catch (e) {
    return /cancel/i.test(String((e as Error).message)) ? 'cancel' : 'fail';
  }
  if (!token) return 'fail';
  return (await claim(token)).ok ? 'ok' : 'fail';
}

/** On app start: re-send active Play subscriptions (a purchase whose server save failed, a reinstall, a new phone). */
export async function restorePurchases(): Promise<void> {
  const { NativePurchases, PURCHASE_TYPE } = await plugin();
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  for (const p of purchases) if (p.purchaseToken && p.productIdentifier === SUBSCRIPTION_ID) await claim(p.purchaseToken).catch(() => null);
}
