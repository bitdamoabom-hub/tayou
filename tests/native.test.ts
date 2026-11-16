import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNativeApp, tapUrl } from '../lib/native.ts';
import { shouldShowAd } from '../lib/native-ads.ts';

test('isNativeApp: false outside the Capacitor app (no window / no Capacitor)', () => {
  assert.equal(isNativeApp(), false);
});

test('tapUrl: the alert link, plus again=<id> when the push offered 놓쳤어요', () => {
  assert.equal(tapUrl({ url: 'https://tayou.co.kr/bus?route=1&p=12', again: '' }, 'https://tayou.co.kr'), '/bus?route=1&p=12');
  assert.equal(tapUrl({ url: 'https://tayou.co.kr/bus?route=1&p=12', again: '{"id":7,"plate":"12"}' }, 'https://tayou.co.kr'), '/bus?route=1&p=12&again=7');
  assert.equal(tapUrl({ url: 'https://evil.example/x', again: '' }, 'https://tayou.co.kr'), '/'); // only our own pages
  assert.equal(tapUrl({}, 'https://tayou.co.kr'), '/alerts');
  assert.equal(tapUrl({ url: 'https://tayou.co.kr/bus', again: 'not json' }, 'https://tayou.co.kr'), '/bus');
});

test('shouldShowAd: only free users in the app, never when the plan is unknown', () => {
  assert.equal(shouldShowAd(true, 'free'), true);
  assert.equal(shouldShowAd(true, 'paid'), false);
  assert.equal(shouldShowAd(true, null), false);
  assert.equal(shouldShowAd(false, 'free'), false);
});
