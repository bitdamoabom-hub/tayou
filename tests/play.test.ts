import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaySubscription, parseRtdn, claimDecision } from '../lib/play.ts';

const NOW = Date.parse('2026-11-16T00:00:00Z');
const sub = (state: string, expiry: string, extra: object = {}) => ({
  kind: 'androidpublisher#subscriptionPurchaseV2', subscriptionState: state, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  lineItems: [{ productId: 'tayou_plus_monthly', expiryTime: expiry, autoRenewingPlan: { autoRenewEnabled: true } }], ...extra,
});

test('parsePlaySubscription: active with its expiry', () => {
  assert.deepEqual(parsePlaySubscription(sub('SUBSCRIPTION_STATE_ACTIVE', '2026-12-16T00:00:00.123Z'), NOW),
    { active: true, expiresAt: '2026-12-16T00:00:00.123Z', linkedToken: null, productId: 'tayou_plus_monthly' });
});

test('parsePlaySubscription: canceled but not yet expired still counts; expired / on hold do not', () => {
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_CANCELED', '2026-11-20T00:00:00Z'), NOW)!.active, true);
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_IN_GRACE_PERIOD', '2026-11-18T00:00:00Z'), NOW)!.active, true);
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_EXPIRED', '2026-11-10T00:00:00Z'), NOW)!.active, false);
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_ON_HOLD', '2026-11-10T00:00:00Z'), NOW)!.active, false);
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_ACTIVE', '2026-11-10T00:00:00Z'), NOW)!.active, false); // past expiry
});

test('parsePlaySubscription: linkedPurchaseToken (resubscribe / plan change) and bad shapes', () => {
  assert.equal(parsePlaySubscription(sub('SUBSCRIPTION_STATE_ACTIVE', '2026-12-16T00:00:00Z', { linkedPurchaseToken: 'old-token' }), NOW)!.linkedToken, 'old-token');
  assert.equal(parsePlaySubscription({}, NOW), null);
  assert.equal(parsePlaySubscription(null, NOW), null);
  assert.equal(parsePlaySubscription({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [{ expiryTime: 'nope' }] }, NOW), null);
});

const push = (o: object) => ({ message: { data: Buffer.from(JSON.stringify(o)).toString('base64'), messageId: '1' }, subscription: 'projects/x/subscriptions/y' });

test('parseRtdn: subscription notifications only', () => {
  assert.deepEqual(parseRtdn(push({ version: '1.0', packageName: 'kr.co.tayou.app', subscriptionNotification: { version: '1.0', notificationType: 13, purchaseToken: 'tok', subscriptionId: 'tayou_plus_monthly' } })),
    { purchaseToken: 'tok', type: 13 });
  assert.equal(parseRtdn(push({ version: '1.0', packageName: 'kr.co.tayou.app', testNotification: { version: '1.0' } })), null);
  assert.equal(parseRtdn(push({ packageName: 'other.app', subscriptionNotification: { notificationType: 2, purchaseToken: 'tok' } })), null);
  assert.equal(parseRtdn({ message: { data: '%%%not base64 json' } }), null);
  assert.equal(parseRtdn(null), null);
});

test('claimDecision: a token belongs to one account', () => {
  assert.equal(claimDecision(null, 7), 'insert');
  assert.equal(claimDecision(7, 7), 'update');
  assert.equal(claimDecision(8, 7), 'conflict');
});
