import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuota, LIMITS } from '../lib/quota.ts';

/** A counter like api_usage: flush adds n and returns the new total. */
function fakeDb(start = 0) {
  const calls: number[] = [];
  let total = start, fail = false;
  return {
    calls, setFail: (v: boolean) => { fail = v; },
    flush: async (_api: string, n: number) => { if (fail) throw new Error('db down'); calls.push(n); total += n; return total; },
  };
}

test('syncs after 5 s or 50 pending', async () => {
  LIMITS.t1 = { screen: 100_000, worker: 100_000 }; // large limit: syncs every 50
  const db = fakeDb();
  let now = 0;
  const q = createQuota(db.flush, () => now);
  await q.spend('t1', 'screen'); // first spend syncs (nothing known yet)
  db.calls.length = 0;
  for (let i = 0; i < 49; i++) await q.spend('t1', 'screen');
  assert.deepEqual(db.calls, []);
  await q.spend('t1', 'screen');
  assert.deepEqual(db.calls, [50]);
  now = 5000;
  await q.spend('t1', 'screen');
  assert.deepEqual(db.calls, [50, 1]);
});

test('refuses once total + pending reaches the limit', async () => {
  LIMITS.t2 = { screen: 10, worker: 20 };
  const db = fakeDb(9);
  const q = createQuota(db.flush, () => 0);
  assert.equal(await q.spend('t2', 'screen'), true); // 9 + 1 = 10
  assert.equal(await q.spend('t2', 'screen'), false);
  assert.equal(await q.spend('t2', 'worker'), true);
});

test('a failed flush keeps the pending count and allows the call', async () => {
  LIMITS.t3 = { screen: 1000 };
  const db = fakeDb();
  let now = 0;
  const q = createQuota(db.flush, () => now);
  db.setFail(true);
  assert.equal(await q.spend('t3', 'screen'), true);
  db.setFail(false);
  now = 5000;
  await q.spend('t3', 'screen');
  assert.deepEqual(db.calls, [1]); // the call counted while the DB was down

});

test('an API without a worker limit refuses the worker', async () => {
  LIMITS.t4 = { screen: 1000 };
  const q = createQuota(fakeDb().flush, () => 0);
  assert.equal(await q.spend('t4', 'worker'), false);
});

test('a small daily limit syncs every few calls, so a dying instance loses little', async () => {
  LIMITS.t5 = { screen: 3000, worker: 9800 };
  const db = fakeDb();
  const q = createQuota(db.flush, () => 0);
  await q.spend('t5', 'screen'); // first spend syncs
  db.calls.length = 0;
  for (let i = 0; i < 3; i++) await q.spend('t5', 'screen');
  assert.deepEqual(db.calls, [3]);
});

test('requests arriving while a sync is still writing are counted once, never flushed twice or negative', async () => {
  LIMITS.t9 = { screen: 1_000_000 };
  const flushed: number[] = [];
  let total = 0, now = 0;
  const q = createQuota(async (_api, n) => { flushed.push(n); await new Promise(r => setTimeout(r, 20)); return (total += n); }, () => now);
  let allowed = 0;
  for (let round = 0; round < 3; round++) {
    allowed += (await Promise.all(Array.from({ length: 200 }, () => q.spend('t9', 'screen')))).filter(Boolean).length;
    now += 5000; // the next batch is due to sync
  }
  await q.spend('t9', 'screen'); allowed++; // sends what's left
  assert.equal(flushed.some(n => n < 0), false, `negative flush: ${flushed}`);
  assert.equal(total, allowed - 1); // every call but the last (still pending) is in the DB exactly once
});
