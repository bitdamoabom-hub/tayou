import { test } from 'node:test';
import assert from 'node:assert/strict';
import { externalUrl, inAppOf, shouldAutoGoogle } from '../lib/install.ts';

const KAKAO = 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36;KAKAOTALK 2410300';
const INSTA_A = 'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 Instagram 300.0.0';
const INSTA_I = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0.0';
const NAVER_I = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 NAVER(inapp; search; 2000; 12.0.0)';
const CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121 Mobile Safari/537.36';

test('in-app browsers', () => {
  assert.equal(inAppOf(KAKAO), 'kakao');
  assert.equal(inAppOf(INSTA_A), 'other');
  assert.equal(inAppOf(INSTA_I), 'other');
  assert.equal(inAppOf(NAVER_I), 'other');
  assert.equal(inAppOf(CHROME), null);
  assert.equal(inAppOf(SAFARI), null);
  assert.equal(inAppOf(SAMSUNG), null);
});

test('ways out of the in-app browser', () => {
  const href = 'https://tayou.co.kr/bus?x=1';
  assert.equal(externalUrl('kakao', KAKAO, href), 'kakaotalk://web/openExternal?url=https%3A%2F%2Ftayou.co.kr%2Fbus%3Fx%3D1');
  assert.equal(externalUrl('other', INSTA_A, href),
    'intent://tayou.co.kr/bus?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Ftayou.co.kr%2Fbus%3Fx%3D1;end');
  assert.equal(externalUrl('other', INSTA_I, href), null); // iPhone: only the app's own ··· menu
  assert.equal(externalUrl(null, CHROME, href), null);
});

test('shouldAutoGoogle: never auto-redirects inside in-app browsers, except in the native app', () => {
  assert.equal(shouldAutoGoogle(true, 'ko', null, false), true);
  assert.equal(shouldAutoGoogle(true, 'ko', 'kakao', false), false);
  assert.equal(shouldAutoGoogle(true, 'ko', 'other', false), false);
  assert.equal(shouldAutoGoogle(true, 'ko', 'other', true), true);
  assert.equal(shouldAutoGoogle(true, 'en', null, false), false);
  assert.equal(shouldAutoGoogle(false, 'ko', null, false), false);
});
