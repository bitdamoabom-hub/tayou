import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideSubwayLast, isSubwayDue, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';

const last = (o: Partial<SubwayAlertRow> = {}): SubwayAlertRow => ({
  id: 1, name: '강남', lineId: '1002', updn: '내선', heading: '역삼', kind: 'last', threshold: null, leadMin: null,
  days: 127, startTime: null, endTime: null, active: true, lastNotifiedOn: null, skipHolidays: true, ...o,
});

test('decideSubwayLast: within 20(+2) minutes sends once with time and destination', () => {
  const d = decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:31:00');
  assert.ok(d.notify);
  assert.ok(d.notify && d.message.startsWith('🌙 2호선 막차가 21분 뒤 떠나요 · 23:52 성수행'), d.notify ? d.message : '');
  assert.ok(d.notify && d.message.endsWith('강남역 · 역삼 방면'));
  assert.equal(decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:20:00').notify, false);
  assert.equal(decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:53:00').notify, false); // already gone
  assert.equal(decideSubwayLast(last(), null, '23:40:00').notify, false);
});

test('decideSubwayLast: after-midnight last train at 00:05 shows as 00:20', () => {
  const d = decideSubwayLast(last(), { time: '24:20:00', dest: '금정' }, '00:05:00');
  assert.ok(d.notify && d.message.includes('15분 뒤 떠나요 · 00:20 금정행'));
});

test('isSubwayDue: last ignores time window and holidays; arrival needs its window', () => {
  const holiday = { date: '2026-12-25', dayBit: 16 };
  assert.equal(isSubwayDue(last(), holiday, '23:30:00'), true);
  assert.equal(isSubwayDue(last({ lastNotifiedOn: '2026-12-25' }), holiday, '23:30:00'), false);
  assert.equal(isSubwayDue(last({ days: 1 }), holiday, '23:30:00'), false); // Friday not picked
  assert.equal(isSubwayDue(last({ active: false }), holiday, '23:30:00'), false);
  const arr = last({ kind: 'arrival', threshold: 3, startTime: '07:30', endTime: '08:30' });
  assert.equal(isSubwayDue(arr, { date: '2026-11-16', dayBit: 1 }, '07:45:00'), true);
  assert.equal(isSubwayDue(arr, { date: '2026-11-16', dayBit: 1 }, '09:00:00'), false);
  assert.equal(isSubwayDue(arr, holiday, '07:45:00'), false); // holiday rest
});
