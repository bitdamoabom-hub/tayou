import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleUrl, within } from '../lib/translate.ts';

test('within: the value in time, null when late or failed', async () => {
  assert.equal(await within(Promise.resolve('ok'), 50), 'ok');
  assert.equal(await within(new Promise(() => {}), 10), null);
  assert.equal(await within(Promise.reject(new Error('x')), 50), null);
});

test('googleUrl: Korean to the screen language, zh as zh-CN, text encoded and cut', () => {
  assert.equal(googleUrl('출구 공사', 'en'), 'https://translate.google.com/?sl=ko&tl=en&op=translate&text=%EC%B6%9C%EA%B5%AC%20%EA%B3%B5%EC%82%AC');
  assert.match(googleUrl('a', 'zh'), /tl=zh-CN/);
  assert.equal(decodeURIComponent(googleUrl('가'.repeat(2000), 'ja').split('text=')[1]).length, 1500);
});
