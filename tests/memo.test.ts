import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memo } from '../lib/memo.ts';

test('same key within ms shares one call', async () => {
  let calls = 0;
  const f = memo(60_000, async (k: string) => (calls++, k));
  assert.equal(await f('a'), 'a');
  assert.equal(await f('a'), 'a');
  assert.equal(calls, 1);
});

test('after ms it calls again', async () => {
  let calls = 0;
  const f = memo(0, async (k: number) => (calls++, k));
  await f(1);
  await new Promise(r => setTimeout(r, 2));
  await f(1);
  assert.equal(calls, 2);
});

test('null result is not kept', async () => {
  let calls = 0;
  const f = memo(60_000, async () => (calls++, null));
  await f(1);
  await f(1);
  assert.equal(calls, 2);
});

test('rejection is not kept', async () => {
  let calls = 0;
  const f = memo(60_000, async () => { calls++; throw new Error('x'); });
  await f(1).catch(() => {});
  await f(1).catch(() => {});
  assert.equal(calls, 2);
});

test('keep decides what stays', async () => {
  let calls = 0;
  const f = memo(60_000, async () => (calls++, 'limited' as const), v => v !== 'limited');
  await f(1);
  await f(1);
  assert.equal(calls, 2);
});

test('memo.at: when a held key was asked; undefined when unknown or dropped', async () => {
  const before = Date.now();
  const m = memo<string, number | null>(20_000, async k => (k === 'gone' ? null : 1));
  assert.equal(m.at('a'), undefined);
  await m('a');
  const at = m.at('a')!;
  assert.ok(at >= before && at <= Date.now());
  assert.equal(m.has('a'), true);
  await m('gone');
  assert.equal(m.at('gone'), undefined);
  assert.equal(m.has('gone'), false);
});
