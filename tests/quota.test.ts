import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuota, isCommute, LIMITS, pacedShare } from '../lib/quota.ts';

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

// KST hh:mm as a Date.now() value (KST = UTC+9, no DST).
const kst = (h: number, m = 0) => Date.UTC(2026, 10, 24, h - 9, m);

test('pacedShare: 출퇴근 7시간(07~09시, 17~22시)에 70%, 나머지 17시간에 30%, 하루 끝에 100%', () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  const o = 0.3 / 17, p = 0.7 / 7;
  close(pacedShare(0), 0);
  close(pacedShare(7 * 60), 7 * o); // 00~07시
  close(pacedShare(7 * 60 + 30), 7 * o + p / 2); // 시간 안에서는 고르게
  close(pacedShare(9 * 60), 7 * o + 2 * p);
  close(pacedShare(17 * 60), 15 * o + 2 * p);
  close(pacedShare(22 * 60), 15 * o + 7 * p);
  close(pacedShare(24 * 60), 1);
});

test('paced 한도: 화면 몫은 지금 시각까지의 몫만 쓰고, 남은 건 뒤로 넘어간다', async () => {
  LIMITS.tp = { screen: 1000, worker: 2000, paced: true };
  let now = kst(3); // 새벽 3시: 1000 × 3 × 30%/17 ≈ 52
  const q = createQuota(fakeDb(51).flush, () => now);
  assert.equal(await q.spend('tp', 'screen'), true); // 52
  assert.equal(await q.spend('tp', 'screen'), false);
  assert.equal(await q.spend('tp', 'worker'), true); // the Worker's alerts are not paced
  now = kst(8); // 08시: 1000 × (7 × 30%/17 + 10%) ≈ 223
  assert.equal(await q.spend('tp', 'screen'), true);
});

test('LIMITS: 서울 버스 API는 모두 하루 5만(11-25), 화면 몫은 출퇴근에 몰아 씀', () => {
  assert.deepEqual(LIMITS.seoul_route_arrival, { screen: 48_000, paced: true });
  assert.deepEqual(LIMITS.seoul_arrival, { screen: 42_000, worker: 49_000, paced: true }); // alerts keep at least 7,000
  assert.deepEqual(LIMITS.seoul_location, { screen: 49_000, paced: true });
  assert.deepEqual(LIMITS.seoul_route_stop, { screen: 0, worker: 49_000 });
  assert.deepEqual(LIMITS.seoul_bus_veh, { screen: 0, worker: 49_000 });
});

test('LIMITS: 경기 GBIS 도착은 화면이 9,500까지, 그중 90%를 출퇴근에; 알림은 노선별 조회 1만을 따로 쓴다 (12-26)', () => {
  assert.deepEqual(LIMITS.gbis_arrival, { screen: 9_500, worker: 9_800, paced: true, peak: 0.9 });
  assert.deepEqual(LIMITS.gbis_route_stop, { screen: 0, worker: 9_800 });
  assert.ok(Math.abs(pacedShare(9 * 60, 0.9) - (7 * 0.1 / 17 + 2 * 0.9 / 7)) < 1e-9);
  assert.ok(Math.abs(pacedShare(24 * 60, 0.9) - 1) < 1e-9);
});

test('upTo: 접힌 칸은 지금 몫의 90%까지만 되고, 보고 있는 칸은 남은 10%도 쓴다; n = 0은 묻기만 한다', async () => {
  LIMITS.tu = { screen: 1000 };
  const db = fakeDb(899), q = createQuota(db.flush, () => 0);
  assert.equal(await q.spend('tu', 'screen', 0, 0.9), true);
  assert.equal(await q.spend('tu', 'screen'), true); // 900
  assert.equal(await q.spend('tu', 'screen', 0, 0.9), true); // at 900 of 900: nothing over yet
  assert.equal(await q.spend('tu', 'screen'), true); // 901
  assert.equal(await q.spend('tu', 'screen', 0, 0.9), false);
  assert.equal(await q.spend('tu', 'screen'), true); // 902: asking spent nothing
});

test('isCommute: 07~09시, 17~22시 (KST)', () => {
  const at = (hm: string) => isCommute(Date.parse(`2026-12-24T${hm}:00+09:00`));
  assert.deepEqual(['06:59', '07:00', '08:59', '09:00', '16:59', '17:00', '21:59', '22:00'].map(at), [false, true, true, false, false, true, true, false]);
});
