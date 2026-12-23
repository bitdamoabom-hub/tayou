import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertLimitError, busAlertClass, subwayAlertClass, PAID_REGULAR, limitPlan, ROUTINE_SETS, FAVORITES, RIDES_PER_DAY, LIMITS } from '../lib/plan.ts';
import { fitFavorites } from '../lib/favorites-input.ts';

test('free (logged in, applies now): regular 1 bus + subway together, once 2, last 1 (2026-11-26)', () => {
  assert.deepEqual(LIMITS.free, { regular: 1, once: 2, last: 1 });
  assert.equal(alertLimitError('free', 'regular', 0), null);
  assert.match(alertLimitError('free', 'regular', 1)!, /정기 알림은 버스·지하철 합쳐서 1개까지/);
  assert.equal(alertLimitError('free', 'once', 1), null);
  assert.match(alertLimitError('free', 'once', 2)!, /한 번만 알림은 2개까지/);
  assert.equal(alertLimitError('free', 'last', 0), null);
  assert.match(alertLimitError('free', 'last', 1)!, /막차 알림은 1개까지/);
});

test('no subscribe hint while the launch switch is off (nothing to subscribe to)', () => {
  assert.doesNotMatch(alertLimitError('free', 'regular', 1)!, /구독/);
});

test('paid: regular up to PAID_REGULAR, once 6, last 1', () => {
  assert.equal(PAID_REGULAR, 6);
  assert.equal(alertLimitError('paid', 'regular', PAID_REGULAR - 1), null);
  assert.match(alertLimitError('paid', 'regular', PAID_REGULAR)!, /버스·지하철 합쳐서 6개까지/);
  assert.equal(alertLimitError('paid', 'once', 5), null);
  assert.ok(alertLimitError('paid', 'once', 6));
  assert.equal(alertLimitError('paid', 'last', 0), null);
  assert.match(alertLimitError('paid', 'last', 1)!, /막차 알림은 1개까지/);
});

test('busAlertClass', () => {
  assert.equal(busAlertClass({ kind: 'last', once_on: null }), 'last');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: '2026-11-16' }), 'once');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: null }), 'regular');
});

test('subwayAlertClass', () => {
  assert.equal(subwayAlertClass('arrival'), 'regular');
  assert.equal(subwayAlertClass('last'), 'last');
  assert.equal(subwayAlertClass('arrival', true), 'once');
});

test('paid-only extras (놓쳤어요 button): everyone while the switch is off, the real plan after', () => {
  assert.equal(limitPlan('free', false), 'paid');
  assert.equal(limitPlan('free', true), 'free');
  assert.equal(limitPlan('paid', true), 'paid');
});

test('routine sets: free 1, paid 4', () => {
  assert.deepEqual(ROUTINE_SETS, { free: 1, paid: 4 });
});

test('favorites: free 4, paid 8 per list; saved ones over the limit stay, new ones are skipped', () => {
  assert.deepEqual(FAVORITES, { free: 4, paid: 8 });
  assert.deepEqual(fitFavorites(['a', 'b', 'c'], ['d', 'e'], x => x, 4), { add: ['d'], skipped: ['e'] });
  assert.deepEqual(fitFavorites(['a', 'b', 'c', 'd', 'e'], ['f'], x => x, 4), { add: [], skipped: ['f'] });
  assert.deepEqual(fitFavorites(['a'], ['a'], x => x, 1), { add: [], skipped: [] }); // already saved: not a new one
});

test('탔어요: free 2 a day, paid no limit', () => {
  assert.equal(RIDES_PER_DAY.free, 2);
  assert.equal(RIDES_PER_DAY.paid, Infinity);
});
