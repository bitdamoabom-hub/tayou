import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRouteCopy } from '../lib/bus-live.ts';

const COPY = { data: [], buses: [] };

test('two reads within 20 s call upstream once', async () => {
  let calls = 0;
  const copy = makeRouteCopy(async () => (calls++, COPY), async () => true);
  assert.deepEqual(await copy('100100509'), COPY);
  assert.deepEqual(await copy('100100509'), COPY);
  assert.equal(calls, 1);
});

test('quota refused → limited and not cached', async () => {
  let asks = 0, calls = 0;
  const copy = makeRouteCopy(async () => (calls++, COPY), async () => (asks++, false));
  assert.equal(await copy('100100509'), 'limited');
  assert.equal(await copy('100100509'), 'limited');
  assert.equal(asks, 2);
  assert.equal(calls, 0);
});

test('upstream null → not cached', async () => {
  let calls = 0;
  const copy = makeRouteCopy(async () => (calls++, null), async () => true);
  assert.equal(await copy('100100509'), null);
  assert.equal(await copy('100100509'), null);
  assert.equal(calls, 2);
});
