import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from '../lib/next-path.ts';

test('safeNext: same-site paths only', () => {
  assert.equal(safeNext('/subway'), '/subway');
  assert.equal(safeNext('/buses?x=1'), '/buses?x=1');
  for (const bad of [null, '', 'subway', '//evil.com', '/\\evil.com', 'https://evil.com']) assert.equal(safeNext(bad), '/me?welcome=1', String(bad));
});
