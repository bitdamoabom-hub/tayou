import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoutineInput } from '../lib/routine-input.ts';

const ok = { label: '출근', days: 31, startTime: '07:30', endTime: '09:00', kind: 'bus', target: 'seoul:122000212' };

test('parseRoutineInput: a bus routine', () => {
  assert.deepEqual(parseRoutineInput(ok), { ok: true, value: { ...ok, skipHolidays: true } });
});

test('parseRoutineInput: a subway routine keeps skipHolidays false', () => {
  const r = parseRoutineInput({ ...ok, kind: 'subway', target: '강남', skipHolidays: false });
  assert.equal(r.ok && r.value.target, '강남');
  assert.equal(r.ok && r.value.skipHolidays, false);
});

test('parseRoutineInput: rejects bad fields', () => {
  for (const bad of [null, { ...ok, label: '' }, { ...ok, label: '아주아주아주긴이름입니다' }, { ...ok, days: 0 }, { ...ok, startTime: '9:00' },
    { ...ok, startTime: '09:00', endTime: '09:00' }, { ...ok, kind: 'tram' }, { ...ok, target: 'tago:1' }, { ...ok, kind: 'subway', target: '' }]) {
    assert.equal(parseRoutineInput(bad).ok, false, JSON.stringify(bad));
  }
});
