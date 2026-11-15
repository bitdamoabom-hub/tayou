import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubwayAlertInput, subwayAlertLimit } from '../lib/subway-alert-input.ts';

const base = { name: '강남', lineId: '1002', updn: '내선', heading: '역삼', days: 127 };

test('parseSubwayAlertInput: a last-train alert drops arrival fields', () => {
  const r = parseSubwayAlertInput({ ...base, kind: 'last', threshold: 3, startTime: '07:00', endTime: '08:00' });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.value, { ...base, kind: 'last', threshold: null, leadMin: null, startTime: null, endTime: null, skipHolidays: true });
});

test('parseSubwayAlertInput: an arrival alert needs stops or a walk, and a window', () => {
  const ok = parseSubwayAlertInput({ ...base, kind: 'arrival', threshold: 3, days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: false });
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.value, { ...base, days: 31, kind: 'arrival', threshold: 3, leadMin: null, startTime: '07:30', endTime: '09:00', skipHolidays: false });
  assert.ok(parseSubwayAlertInput({ ...base, kind: 'arrival', leadMin: 6, startTime: '07:30', endTime: '09:00' }).ok);
  assert.equal(parseSubwayAlertInput({ ...base, kind: 'arrival', startTime: '07:30', endTime: '09:00' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, kind: 'arrival', threshold: 9, startTime: '07:30', endTime: '09:00' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, kind: 'arrival', threshold: 3, startTime: '09:00', endTime: '07:30' }).ok, false);
});

test('parseSubwayAlertInput: rejects unknown lines, directions and bad days', () => {
  assert.equal(parseSubwayAlertInput({ ...base, lineId: '9999', kind: 'last' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, lineId: 'constructor', kind: 'last' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, updn: '위', kind: 'last' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, days: 0, kind: 'last' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...base, name: '', kind: 'last' }).ok, false);
  assert.equal(parseSubwayAlertInput(null).ok, false);
});

test('subwayAlertLimit: one arrival alert per user for now, 10 in all', () => {
  assert.equal(subwayAlertLimit('arrival', { arrival: 0, total: 3 }), null);
  assert.match(subwayAlertLimit('arrival', { arrival: 1, total: 1 })!, /1개/);
  assert.equal(subwayAlertLimit('last', { arrival: 1, total: 5 }), null); // 막차 uses the timetable, not the realtime key
  assert.match(subwayAlertLimit('last', { arrival: 0, total: 10 })!, /10개/);
});
