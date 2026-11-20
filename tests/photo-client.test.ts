import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize } from '../lib/photo-client.ts';

test('fitSize: the long side down to 1280, aspect kept; small photos stay as they are', () => {
  assert.deepEqual(fitSize(4032, 3024), { w: 1280, h: 960 });
  assert.deepEqual(fitSize(3024, 4032), { w: 960, h: 1280 });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
});
