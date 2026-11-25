import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalPollMs, pollVisible } from '../lib/poll.ts';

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

test('pollVisible: pauses after idleMs without a touch and refreshes at once on the next one', async () => {
  const doc = fakeDoc();
  let calls = 0;
  const stop = pollVisible(async () => { calls++; return 5; }, doc, 15);
  try {
    await sleep(60);
    const idle = calls;
    assert.ok(idle >= 2 && idle <= 6, `stopped after ~15 ms of no input (${idle})`);
    await sleep(30);
    assert.equal(calls, idle); // nobody touched: no more requests
    doc.dispatchEvent(new Event('pointerdown'));
    await sleep(1);
    assert.equal(calls, idle + 1); // the touch refreshes right away
  } finally { stop(); }
});

test('arrivalPollMs: 30 s while a bus is within 10 minutes, 60 s when every bus is farther or none is coming', () => {
  const a = (s: number | null) => ({ predictTimeSec1: s });
  assert.equal(arrivalPollMs([a(900), a(540)]), 30_000);
  assert.equal(arrivalPollMs([a(600)]), 30_000);
  assert.equal(arrivalPollMs([a(601), a(1500)]), 60_000);
  assert.equal(arrivalPollMs([a(null)]), 60_000);
  assert.equal(arrivalPollMs([]), 60_000);
});
