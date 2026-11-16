import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pollVisible } from '../lib/poll.ts';

const fakeDoc = (state: 'visible' | 'hidden' = 'visible') => Object.assign(new EventTarget(), { visibilityState: state as DocumentVisibilityState });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

test('pollVisible: coming back to the page mid-request does not start a second loop', async () => {
  const doc = fakeDoc();
  let calls = 0, release!: () => void;
  const stop = pollVisible(async () => { calls++; if (calls === 1) await new Promise<void>(r => (release = r)); return calls < 3 ? 5 : null; }, doc);
  doc.dispatchEvent(new Event('visibilitychange')); // hidden → visible blip while the first request is in flight
  assert.equal(calls, 1);
  release(); await sleep(40); stop();
  assert.equal(calls, 3); // one loop: runs until tick says stop
});

test('pollVisible: waits while hidden, runs on return, and stop() ends it', async () => {
  const doc = fakeDoc('hidden');
  let calls = 0;
  const stop = pollVisible(async () => { calls++; return 5; }, doc);
  await sleep(20);
  assert.equal(calls, 0);
  doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(1); stop(); const n = calls; await sleep(20);
  assert.ok(n >= 1); assert.equal(calls, n);
});
