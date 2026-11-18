import test from 'node:test';
import assert from 'node:assert/strict';
import { activeRoutine, overlaps, suggestRoutine, logOpen, type Routine } from '../lib/routine.ts';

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
