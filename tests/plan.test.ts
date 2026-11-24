import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertLimitError, busAlertClass, subwayAlertClass, PAID_REGULAR, limitPlan, regularCount, ROUTINE_SETS } from '../lib/plan.ts';

test('free: one regular bus alert, none of the others', () => {
  assert.equal(alertLimitError('free', 'regular', 'bus', 0), null);
  assert.match(alertLimitError('free', 'regular', 'bus', 1)!, /무료는 버스 정기 알림 1개까지/);
  assert.match(alertLimitError('free', 'regular', 'subway', 1)!, /무료는 지하철 정기 알림 1개까지/);
  assert.match(alertLimitError('free', 'once', 'bus', 0)!, /한 번만 알림은 구독하면/);
  assert.match(alertLimitError('free', 'last', 'subway', 0)!, /막차 알림은 구독하면/);
});

test('paid: regular up to PAID_REGULAR, once 6, last 1', () => {
  assert.equal(alertLimitError('paid', 'regular', 'subway', PAID_REGULAR - 1), null);
  assert.match(alertLimitError('paid', 'regular', 'subway', PAID_REGULAR)!, new RegExp(`${PAID_REGULAR}개까지`));
  assert.equal(alertLimitError('paid', 'once', 'bus', 5), null);
  assert.ok(alertLimitError('paid', 'once', 'bus', 6));
  assert.equal(alertLimitError('paid', 'last', 'bus', 0), null);
  assert.match(alertLimitError('paid', 'last', 'subway', 1)!, /막차 알림은 1개까지/);
});

test('busAlertClass', () => {
  assert.equal(busAlertClass({ kind: 'last', once_on: null }), 'last');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: '2026-11-16' }), 'once');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: null }), 'regular');
});

test('subwayAlertClass', () => {
  assert.equal(subwayAlertClass('arrival'), 'regular');
  assert.equal(subwayAlertClass('last'), 'last');
});

test('launch switch off: everyone gets the paid limits (no way to subscribe yet)', () => {
  assert.equal(limitPlan('free', false), 'paid');
  assert.equal(limitPlan('paid', false), 'paid');
});

test('launch switch on: the real plan', () => {
  assert.equal(limitPlan('free', true), 'free');
  assert.equal(limitPlan('paid', true), 'paid');
});

test('paid regular alerts are counted across bus + subway (6 in all); free per mode', () => {
  assert.equal(PAID_REGULAR, 6);
  assert.equal(regularCount('paid', 1, 4), 4);
  assert.equal(regularCount('free', 1, 4), 1);
  assert.match(alertLimitError('paid', 'regular', 'bus', 6)!, /기본 알림은 버스·지하철 합쳐서 6개까지/);
});

test('routine sets: subscribers only, 2 sets', () => {
  assert.deepEqual(ROUTINE_SETS, { free: 0, paid: 4 });
});
