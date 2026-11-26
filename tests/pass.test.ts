import { test } from 'node:test';
import assert from 'node:assert/strict';
import { koreanUser } from '../lib/pass.ts';

test('pass card only for Korean users', () => {
  assert.equal(koreanUser('ko', ['ko-KR', 'en-US']), true);
  assert.equal(koreanUser('ko', ['en-US', 'ko']), true); // Korean anywhere in the phone's list
  assert.equal(koreanUser('ko', ['en-US']), false); // visitor seeing the Korean default screen
  assert.equal(koreanUser('en', ['ko-KR']), false); // picked another language
  assert.equal(koreanUser('zh-Hans', ['zh-CN']), false);
});
