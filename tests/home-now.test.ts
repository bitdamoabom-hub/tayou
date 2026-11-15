import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nowKind, leaveBy, LAST_WINDOW_MIN } from '../lib/home-now.ts';

const notice = { title: '4호선 사당~금정 지연', lines: ['1004'], here: false };

test('nowKind: a notice on my line beats the last train, which beats my bus', () => {
  assert.equal(nowKind({ notice, lastMin: 30, bus: true }), 'notice');
  assert.equal(nowKind({ notice: null, lastMin: 30, bus: true }), 'last');
  assert.equal(nowKind({ notice: null, lastMin: null, bus: true }), 'bus');
  assert.equal(nowKind({ notice: null, lastMin: null, bus: false }), null);
});

test('nowKind: the last train shows only in the window before it leaves', () => {
  assert.equal(nowKind({ notice: null, lastMin: LAST_WINDOW_MIN, bus: false }), 'last');
  assert.equal(nowKind({ notice: null, lastMin: LAST_WINDOW_MIN + 1, bus: true }), 'bus');
  assert.equal(nowKind({ notice: null, lastMin: 0, bus: true }), 'bus'); // already gone
});

test('leaveBy: last train minus the walk and a minute, past midnight too', () => {
  assert.equal(leaveBy('23:48:00', 12), '23:35');
  assert.equal(leaveBy('24:10:30', 15), '23:54');
  assert.equal(leaveBy('25:05:00', 3), '01:01');
});
