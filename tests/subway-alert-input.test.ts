import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubwayAlertInput } from '../lib/subway-alert-input.ts';

const base = { name: '강남', lineId: '1002', updn: '내선', heading: '역삼', days: 127 };

test('parseSubwayAlertInput: a last-train alert drops arrival fields', () => {
  const r = parseSubwayAlertInput({ ...base, kind: 'last', threshold: 3, startTime: '07:00', endTime: '08:00' });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.value, { ...base, kind: 'last', threshold: null, leadMin: null, startTime: null, endTime: null, skipHolidays: true, expressOnly: false });
});

test('parseSubwayAlertInput: an arrival alert needs stops or a walk, and a window', () => {
  const ok = parseSubwayAlertInput({ ...base, kind: 'arrival', threshold: 3, days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: false });
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.value, { ...base, days: 31, kind: 'arrival', threshold: 3, leadMin: null, startTime: '07:30', endTime: '09:00', skipHolidays: false, expressOnly: false });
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

const nine = { name: '당산', lineId: '1009', updn: '하행', heading: '선유도', days: 31, kind: 'arrival', threshold: 3, startTime: '07:30', endTime: '09:00' };

test('parseSubwayAlertInput: express only at an express stop', () => {
  const r = parseSubwayAlertInput({ ...nine, expressOnly: true });
  assert.ok(r.ok && r.value.expressOnly === true);
  const local = parseSubwayAlertInput({ ...nine, name: '신목동', expressOnly: true });
  assert.ok(!local.ok && local.error === '이 역은 급행이 서지 않아요.');
  assert.equal(parseSubwayAlertInput({ ...base, kind: 'arrival', threshold: 3, startTime: '07:30', endTime: '09:00', expressOnly: true }).ok, false); // 2호선: no list
});

test('parseSubwayAlertInput: a last-train alert is never express only', () => {
  const r = parseSubwayAlertInput({ ...nine, kind: 'last', expressOnly: true });
  assert.ok(r.ok && r.value.expressOnly === false);
});

test('parseSubwayAlertInput: a first-train alert keeps an optional walk time only', () => {
  const r = parseSubwayAlertInput({ ...base, kind: 'first', leadMin: 8, threshold: 3, startTime: '07:00', endTime: '08:00', expressOnly: true });
  assert.deepEqual(r.ok && r.value, { ...base, kind: 'first', threshold: null, leadMin: 8, startTime: null, endTime: null, skipHolidays: true, expressOnly: false });
  assert.deepEqual(parseSubwayAlertInput({ ...base, kind: 'first' }).ok, true);
  assert.equal(parseSubwayAlertInput({ ...base, kind: 'first', leadMin: 31 }).ok, false);
});

const inc = { name: '인천시청', lineId: 'I1', updn: '하행', heading: '송도달빛축제공원', days: 31 };
test('parseSubwayAlertInput: timetable lines — 인천 only, arrival by walk time only (no stops count without real-time)', () => {
  assert.ok(parseSubwayAlertInput({ ...inc, kind: 'last' }).ok);
  assert.ok(parseSubwayAlertInput({ ...inc, kind: 'first', leadMin: 8 }).ok);
  assert.ok(parseSubwayAlertInput({ ...inc, kind: 'arrival', leadMin: 5, startTime: '07:30', endTime: '09:00' }).ok);
  assert.equal(parseSubwayAlertInput({ ...inc, kind: 'arrival', threshold: 3, startTime: '07:30', endTime: '09:00' }).ok, false);
  assert.equal(parseSubwayAlertInput({ ...inc, lineId: 'EV', kind: 'last' }).ok, false); // 에버라인: timetable on screen, no alerts
});
