import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleLabel } from '../lib/stale.ts';

test('staleLabel', () => {
  assert.equal(staleLabel(0, 30_000), null);
  assert.equal(staleLabel(0, 125_000), '2분 전 정보');
});
