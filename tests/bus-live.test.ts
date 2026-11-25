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

test('has: a kept or in-flight copy is held (reading it costs no call); a refused or failed one is not', async () => {
  let release!: () => void;
  const copy = makeRouteCopy(id => (id === 'slow' ? new Promise(r => (release = () => r(COPY))) : Promise.resolve(id === 'bad' ? null : COPY)),
    async () => true);
  assert.equal(copy.has('100100509'), false);
  await copy('100100509');
  assert.equal(copy.has('100100509'), true);
  const p = copy('slow');
  await new Promise(r => setTimeout(r, 0)); // past the quota check
  assert.equal(copy.has('slow'), true);
  release(); await p;
  await copy('bad');
  assert.equal(copy.has('bad'), false);
  const refused = makeRouteCopy(async () => COPY, async () => false);
  await refused('100100509');
  assert.equal(refused.has('100100509'), false);
});
