import { firstTrain } from '../lib/subway-tt.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceDay, weekTag, inoutOf, lastTrain, minutesUntil } from '../lib/subway-tt.ts';

test('serviceDay: before 04:00 KST belongs to the previous day', () => {
  assert.deepEqual(serviceDay(new Date('2026-11-16T15:30:00Z')), { date: '2026-11-16', dayBit: 1 }); // KST 11-17(화) 00:30 → 월요일 운행
  assert.deepEqual(serviceDay(new Date('2026-11-16T19:30:00Z')), { date: '2026-11-17', dayBit: 2 }); // KST 11-17 04:30 → 화요일
});

test('weekTag: weekday 1, Saturday 2, Sunday and holidays 3', () => {
  assert.equal(weekTag('2026-11-16'), 1);
  assert.equal(weekTag('2026-11-21'), 2);
  assert.equal(weekTag('2026-11-22'), 3);
  assert.equal(weekTag('2026-12-25'), 3);
});

test('inoutOf: 상행/내선 1, 하행/외선 2', () => {
  assert.equal(inoutOf('상행'), 1);
  assert.equal(inoutOf('내선'), 1);
  assert.equal(inoutOf('하행'), 2);
  assert.equal(inoutOf('외선'), 2);
});

test('lastTrain: latest LEFTTIME incl. after midnight; terminal rows ignored', () => {
  // live 정부과천청사 4호선 하행 평일 tail, 2026-11-15
  assert.deepEqual(lastTrain([{ LEFTTIME: '23:42:00', SUBWAYENAME: '오이도' }, { LEFTTIME: '24:20:00', SUBWAYENAME: '금정' },
    { LEFTTIME: '23:56:00', SUBWAYENAME: '안산' }, { LEFTTIME: '00:00:00', SUBWAYENAME: '당고개' }, { LEFTTIME: '', SUBWAYENAME: 'x' }]),
  { time: '24:20:00', dest: '금정' });
  assert.equal(lastTrain([]), null);
});

test('minutesUntil: 24:xx is after midnight', () => {
  assert.equal(minutesUntil('24:20:00', '23:50:00'), 30);
  assert.equal(minutesUntil('24:20:00', '00:05:00'), 15);
  assert.equal(minutesUntil('23:52:00', '23:30:00'), 22);
  assert.ok(minutesUntil('23:52:00', '23:55:00') < 0);
});

test('firstTrain: earliest LEFTTIME; terminal and empty rows ignored', () => {
  assert.deepEqual(firstTrain([{ LEFTTIME: '05:45:00', SUBWAYENAME: '오이도' }, { LEFTTIME: '00:00:00', SUBWAYENAME: '당고개' },
    { LEFTTIME: '05:31:00', SUBWAYENAME: '당고개' }, { LEFTTIME: '24:20:00', SUBWAYENAME: '금정' }, { LEFTTIME: '', SUBWAYENAME: 'x' }]),
  { time: '05:31:00', dest: '당고개' });
  assert.equal(firstTrain([]), null);
});
