import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAccessible } from '../lib/accessibility.ts';

test('parseAccessible: only "1" enables barrier-free mode', () => {
  assert.equal(parseAccessible('1'), true);
  assert.equal(parseAccessible('0'), false);
  assert.equal(parseAccessible(null), false);
  assert.equal(parseAccessible(undefined), false);
  assert.equal(parseAccessible('true'), false);
});
