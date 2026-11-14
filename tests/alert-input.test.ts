import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlertInput } from '../lib/alert-input.ts';

const good = { region: 'gg', stationId: '202000088', stationName: '수원역.지하상가13번출구', routeId: 200000120, routeName: '7770',
  staOrder: 5, threshold: 3, days: 31, startTime: '07:30', endTime: '08:30' };

test('parseAlertInput accepts a valid alert', () => {
  assert.deepEqual(parseAlertInput(good), { ok: true, value: { ...good, stationId: 202000088, leadMin: null, minSeats: null, skipHolidays: true, kind: 'arrival' } });
});

test('parseAlertInput rejects bad values with a Korean message', () => {
  const bad = (o: object) => parseAlertInput({ ...good, ...o });
  assert.equal(bad({ region: 'busan' }).ok, false);
  assert.equal(bad({ region: 'seoul' }).ok, true);
  assert.equal(bad({ threshold: 2 }).ok, false);
  assert.equal(bad({ threshold: 7 }).ok, true);
  assert.equal(bad({ threshold: 10 }).ok, true);
  assert.equal(bad({ threshold: 11 }).ok, false);
  assert.equal(bad({ threshold: 4.5 }).ok, false);
  assert.equal(bad({ threshold: '5' }).ok, false);
  assert.equal(bad({ days: 0 }).ok, false);
  assert.equal(bad({ days: 128 }).ok, false);
  assert.equal(bad({ startTime: '08:30', endTime: '07:30' }).ok, false);
  assert.equal(bad({ startTime: '25:00' }).ok, false);
  assert.equal(bad({ stationId: 'abc' }).ok, false);
  assert.equal(bad({ routeName: 'x'.repeat(50) }).ok, false);
  assert.equal(bad({ leadMin: 0 }).ok, false);
  assert.equal(bad({ leadMin: 31 }).ok, false);
  assert.equal(bad({ minSeats: 1.5 }).ok, false);
  assert.equal(bad({ kind: 'x' }).ok, false);
  assert.equal(parseAlertInput(null).ok, false);
  const r = bad({ startTime: '09:00', endTime: '08:00' });
  assert.equal(!r.ok && r.error, '시작 시각이 끝 시각보다 빨라야 해요.');
});

test('parseAlertInput v2: walk minutes, seats, holidays off; 막차 drops walk/seat options', () => {
  const r = parseAlertInput({ ...good, leadMin: 7, minSeats: 5, skipHolidays: false });
  assert.ok(r.ok && r.value.leadMin === 7 && r.value.minSeats === 5 && r.value.skipHolidays === false && r.value.kind === 'arrival');
  const l = parseAlertInput({ ...good, kind: 'last', leadMin: 7, minSeats: 5 });
  assert.ok(l.ok && l.value.kind === 'last' && l.value.leadMin === null && l.value.minSeats === null);
});
