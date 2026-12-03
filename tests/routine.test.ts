import test from 'node:test';
import assert from 'node:assert/strict';
import { activeRoutine, forgetMyRoutines, myRoutines, overlaps, suggestRoutine, logOpen, transferStage, type Routine } from '../lib/routine.ts';

const r = (o: Partial<Routine>): Routine => ({ id: '1', label: '출근', days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: true, kind: 'bus', target: 'seoul:1', ...o });
const MON = 1, SAT = 32;

test('activeRoutine: inside the window on a listed day', () => {
  assert.equal(activeRoutine([r({})], { date: '2026-11-16', dayBit: MON, time: '08:10:00' }, false)?.id, '1');
});

test('activeRoutine: end is exclusive, other days and holidays are off', () => {
  const rs = [r({})];
  assert.equal(activeRoutine(rs, { date: '2026-11-16', dayBit: MON, time: '09:00:00' }, false), null);
  assert.equal(activeRoutine(rs, { date: '2026-11-21', dayBit: SAT, time: '08:10:00' }, false), null);
  assert.equal(activeRoutine(rs, { date: '2026-11-16', dayBit: MON, time: '08:10:00' }, true), null);
  assert.equal(activeRoutine([r({ skipHolidays: false })], { date: '2026-11-16', dayBit: MON, time: '08:10:00' }, true)?.id, '1');
  assert.equal(activeRoutine([r({ pausedOn: '2026-11-16' })], { date: '2026-11-16', dayBit: MON, time: '08:10:00' }, false), null);
});

test('overlaps: shared day and touching-or-crossing times', () => {
  assert.equal(overlaps(r({}), r({ startTime: '08:30', endTime: '10:00' })), true);
  assert.equal(overlaps(r({}), r({ startTime: '09:00', endTime: '10:00' })), false); // back to back is fine
  assert.equal(overlaps(r({}), r({ days: 96 })), false); // weekend only
});

const day = (date: string, hour: number, key = 'bus:seoul:1') => ({ key, date, hour, weekday: true });

test('suggestRoutine: three weekday mornings in two weeks at about the same hour', () => {
  const log = [day('2026-11-10', 8), day('2026-11-12', 7), day('2026-11-16', 8), day('2026-11-16', 8)];
  assert.deepEqual(suggestRoutine(log, '2026-11-18', []), { key: 'bus:seoul:1', label: '출근', startTime: '07:30', endTime: '09:00' });
});

test('suggestRoutine: not enough days, too old, weekend, or dismissed → null', () => {
  assert.equal(suggestRoutine([day('2026-11-10', 8), day('2026-11-12', 8)], '2026-11-18', []), null);
  assert.equal(suggestRoutine([day('2026-10-01', 8), day('2026-11-12', 8), day('2026-11-16', 8)], '2026-11-18', []), null);
  assert.equal(suggestRoutine([day('2026-11-10', 8), day('2026-11-12', 8), { ...day('2026-11-14', 8), weekday: false }], '2026-11-18', []), null);
  assert.equal(suggestRoutine([day('2026-11-10', 8), day('2026-11-12', 8), day('2026-11-16', 8)], '2026-11-18', ['bus:seoul:1']), null);
  assert.equal(suggestRoutine([day('2026-11-10', 8), day('2026-11-12', 11), day('2026-11-16', 14)], '2026-11-18', []), null); // hours spread out
});

test('suggestRoutine: evening → 퇴근', () => {
  const log = [day('2026-11-10', 18, 'subway:강남'), day('2026-11-12', 18, 'subway:강남'), day('2026-11-13', 19, 'subway:강남')];
  assert.deepEqual(suggestRoutine(log, '2026-11-18', []), { key: 'subway:강남', label: '퇴근', startTime: '17:30', endTime: '19:00' });
});

test('logOpen: appends and keeps 30 days', () => {
  const old = [day('2026-10-01', 8), day('2026-11-17', 8)];
  const out = logOpen(old, 'bus:seoul:2', { date: '2026-11-18', dayBit: 4, time: '08:05:00' });
  assert.deepEqual(out, [day('2026-11-17', 8), { key: 'bus:seoul:2', date: '2026-11-18', hour: 8, weekday: true }]);
});

test('logOpen: the same place in the same hour is logged once', () => {
  const now = { date: '2026-11-18', dayBit: 4, time: '08:05:00' };
  const once = logOpen([], 'bus:seoul:2', now);
  assert.equal(logOpen(once, 'bus:seoul:2', { ...now, time: '08:40:00' }).length, 1);
});

test('transferStage: the routine transfer for 2 hours after boarding the ride that ends at its stop', () => {
  const transfer = { off: { name: '당산', seq: null, lng: 126.9, lat: 37.5 }, walk: 4, next: { kind: 'subway' as const, name: '당산', lineId: '1002', updn: '외선', heading: '합정' } };
  const t0 = 1_800_000_000_000, rt = r({ transfer });
  assert.equal(transferStage(rt, { off: '당산', at: t0 }, t0 + 30 * 60_000), transfer);
  assert.equal(transferStage(rt, { off: '당산', at: t0 }, t0 + 2 * 3600_000), null); // too old
  assert.equal(transferStage(rt, { off: '영등포구청', at: t0 }, t0 + 60_000), null); // another stop
  assert.equal(transferStage(r({}), { off: '당산', at: t0 }, t0 + 60_000), null); // no transfer on this leg
  assert.equal(transferStage(null, { off: '당산', at: t0 }, t0), null);
  assert.equal(transferStage(rt, null, t0), null);
});

test('myRoutines: one /api/routines read for a minute, again after forgetMyRoutines or a minute', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(JSON.stringify({ routines: [r({})] })); }) as typeof fetch;
  try {
    const a = await myRoutines(1000), b = await myRoutines(30_000);
    assert.equal(calls, 1);
    assert.equal(a.length, 1);
    assert.equal(b, a);
    await myRoutines(62_000); assert.equal(calls, 2);
    forgetMyRoutines(); await myRoutines(62_500); assert.equal(calls, 3);
    globalThis.fetch = (async () => new Response('{}', { status: 401 })) as typeof fetch;
    forgetMyRoutines(); assert.deepEqual(await myRoutines(70_000), []);
  } finally { globalThis.fetch = real; forgetMyRoutines(); }
});

import { nextRoutine } from '../lib/routine.ts';

test('nextRoutine: the earliest one still to start today, skipping other days, holidays and 오늘만 쉬기', () => {
  const now = { date: '2026-11-16', dayBit: MON, time: '08:10:00' };
  const rs = [r({ id: 'go' }), r({ id: 'late', startTime: '21:00', endTime: '22:00' }), r({ id: 'back', label: '퇴근', startTime: '18:30', endTime: '20:00' })];
  assert.equal(nextRoutine(rs, now, false)?.id, 'back');
  assert.equal(nextRoutine([r({ id: 'back', startTime: '18:30', endTime: '20:00', pausedOn: '2026-11-16' })], now, false), null);
  assert.equal(nextRoutine([r({ id: 'back', startTime: '18:30', endTime: '20:00' })], now, true), null); // skipHolidays
  assert.equal(nextRoutine([r({ id: 'sat', days: SAT, startTime: '18:30', endTime: '20:00' })], now, false), null);
  assert.equal(nextRoutine([r({ id: 'go' })], now, false), null); // already started
});
