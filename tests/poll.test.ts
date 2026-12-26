import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalPollMs, lateOnce, IDLE_MS, pollVisible } from '../lib/poll.ts';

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
  const stop = pollVisible(async () => { calls++; return 5; }, doc, 50); // Windows timers tick ~15 ms: leave room
  try {
    await sleep(150);
    const idle = calls;
    assert.ok(idle >= 1 && idle <= 12, `stopped after ~50 ms of no input (${idle})`);
    await sleep(60);
    assert.equal(calls, idle); // nobody touched: no more requests
    doc.dispatchEvent(new Event('pointerdown'));
    await sleep(1);
    assert.equal(calls, idle + 1); // the touch refreshes right away
  } finally { stop(); }
});

test('arrivalPollMs: 30 s while a bus is within 5 minutes, 60 s when every bus is farther or none is coming', () => {
  const a = (s: number | null) => ({ predictTimeSec1: s });
  assert.equal(arrivalPollMs([a(900), a(240)]), 30_000);
  assert.equal(arrivalPollMs([a(300)]), 30_000);
  assert.equal(arrivalPollMs([a(301), a(1500)]), 60_000);
  assert.equal(arrivalPollMs([a(null)]), 60_000);
  assert.equal(arrivalPollMs([]), 60_000);
});

test('pollVisible pauses after 1 minute without a touch by default', () => {
  assert.equal(IDLE_MS, 60_000);
});

test('arrivalPollMs: every bus here 운행종료 → wait until 10 min before the earliest first bus (night gap only)', () => {
  const kst = (h: number, m = 0) => Date.UTC(2026, 10, 25, h - 9, m); // KST wall time
  const ended = (first: string | null) => ({ predictTimeSec1: null, ended: first });
  assert.equal(arrivalPollMs([ended('0430'), ended('0500')], kst(23)), (5 * 60 + 30 - 10) * 60_000); // 23:00 → 04:20
  assert.equal(arrivalPollMs([ended('0430')], kst(4, 25)), 60_000); // within 10 min of it: normal
  assert.equal(arrivalPollMs([ended('0430')], kst(10)), 60_000); // first bus long past (a route not running today): normal
  assert.equal(arrivalPollMs([ended('0430'), { predictTimeSec1: 200 }], kst(23)), 30_000); // one still running
  assert.equal(arrivalPollMs([ended('0430'), ended(null)], kst(23)), 60_000); // a first time unknown
});

test('lateOnce: seats that came late are asked for once more, then the usual pace', () => {
  const pace = lateOnce();
  assert.deepEqual([pace(false, 30_000), pace(true, 30_000), pace(true, 30_000), pace(true, 30_000), pace(undefined, 60_000)], [30_000, 1000, 30_000, 1000, 60_000]);
});
