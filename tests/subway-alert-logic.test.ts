import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideSubwayFirst, decideSubwayLast, isSubwayDue, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';

const last = (o: Partial<SubwayAlertRow> = {}): SubwayAlertRow => ({
  id: 1, name: '강남', lineId: '1002', updn: '내선', heading: '역삼', kind: 'last', threshold: null, leadMin: null,
  days: 127, startTime: null, endTime: null, active: true, lastNotifiedOn: null, skipHolidays: true, expressOnly: false, ...o,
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

import { decideSubwayArrival } from '../lib/subway-alert-logic.ts';
import type { SubwayLine, SubwayTrain } from '../lib/subway.ts';

const NOW = Date.parse('2026-11-16T08:00:00+09:00');
const tr = (o: Partial<SubwayTrain>): SubwayTrain => ({ no: '1', dest: '성수', kind: '일반', last: false, rawSec: null, stops: null, arriving: false, status: '', now: '', at: NOW, ...o });
// 강남 2호선 내선: one arriving now, one 2 stops (240 s) away, one 5 stops (600 s) away.
const lines = (updn = '내선'): SubwayLine[] => [{ id: '1002', name: '2호선', color: '#00A84D', directions: [{ updn, heading: '교대', trains: [
  tr({ no: 'a', arriving: true, stops: 0 }), tr({ no: 'b', rawSec: 240, stops: 2 }), tr({ no: 'c', rawSec: 600, stops: 5 }),
] }] }];
const arr = (o: Partial<SubwayAlertRow> = {}) => last({ kind: 'arrival', heading: '교대', threshold: 3, startTime: '07:30', endTime: '09:00', ...o });

test('decideSubwayArrival: stops threshold skips the arriving train', () => {
  const d = decideSubwayArrival(arr(), lines(), NOW);
  assert.ok(d.notify && d.message.startsWith('🚇 2호선 교대 방면 열차가 2정거장 전이에요 (4분)'), d.notify ? d.message : '');
  assert.ok(d.notify && d.message.endsWith('강남역'));
  const later = decideSubwayArrival(arr({ threshold: 1 }), lines(), NOW);
  assert.equal(later.notify, false);
  assert.ok(later.nextMin > 0); // waits (0.5 = the second round of the minute)
});

test('decideSubwayArrival: walk time picks the first catchable train', () => {
  const four = decideSubwayArrival(arr({ threshold: null, leadMin: 4 }), lines(), NOW);
  assert.ok(four.notify && four.message.includes('4분 뒤 도착'));
  const eight = decideSubwayArrival(arr({ threshold: null, leadMin: 8 }), lines(), NOW);
  assert.ok(eight.notify && eight.message.includes('10분 뒤 도착'));
  assert.equal(decideSubwayArrival(arr({ threshold: null, leadMin: 15 }), lines(), NOW).notify, false);
});

test('decideSubwayArrival: a train that ends here is not one to board (사당 하행: 44% of trains, 2026-12-25)', () => {
  const rung = (name: string, lineId: string, heading: string, dest: string, o: Partial<SubwayAlertRow> = { threshold: null, leadMin: 4 }) => {
    const board: SubwayLine[] = [{ id: lineId, name: '', color: '', directions: [{ updn: '하행', heading, trains: [
      tr({ no: 'first', dest, rawSec: 300, stops: 2 }), tr({ no: 'next', dest: '오이도', rawSec: 660, stops: 4 })] }] }];
    const d = decideSubwayArrival(arr({ name, lineId, updn: '하행', heading, ...o }), board, NOW);
    return d.notify ? d.plate : null;
  };
  assert.equal(rung('사당', '1004', '남태령', '안산'), 'first');
  assert.equal(rung('사당', '1004', '남태령', '사당'), null); // the next one is 11 min away: too soon to leave
  assert.equal(rung('사당', '1004', '남태령', '사당', { threshold: 3, leadMin: null }), null);
  assert.equal(rung('사당', '1004', '남태령', '사당', { threshold: 5, leadMin: null }), 'next');
  assert.equal(rung('청량리(서울시립대입구)', '1001', '회기', '청량리'), null);
  assert.equal(rung('서울역', '1001', '시청', '서울'), null);
  assert.equal(rung('성수', '1002', '뚝섬', '성수'), 'first'); // the circle: it goes on under a new number
  assert.equal(rung('성수', '1002', '용답', '성수지선'), null);
  assert.equal(rung('방화', '1005', '방화', '방화'), 'first'); // the line's end: every train ends there, as before
});

test('decideSubwayArrival: no train that way or a failed call: look again next minute', () => {
  const other = decideSubwayArrival(arr(), lines('외선'), NOW);
  assert.equal(other.notify, false);
  assert.equal(other.nextMin, 1);
  const failed = decideSubwayArrival(arr(), null, NOW);
  assert.equal(failed.notify, false);
  assert.equal(failed.nextMin, 1);
});

test('decideSubwayArrival: express only ignores local trains and says 급행', () => {
  const mixed: SubwayLine[] = [{ id: '1009', name: '9호선', color: '#BDB092', directions: [{ updn: '하행', heading: '선유도', trains: [
    tr({ no: 'l', rawSec: 120, stops: 1 }), tr({ no: 'e', kind: '급행', dest: '김포공항', rawSec: 360, stops: 3 }),
  ] }] }];
  const a = arr({ name: '당산', lineId: '1009', updn: '하행', heading: '선유도', expressOnly: true });
  const d = decideSubwayArrival(a, mixed, NOW);
  assert.ok(d.notify && d.message.startsWith('🚇 9호선 선유도 방면 급행 열차가 3정거장 전이에요 (6분)'), d.notify ? d.message : '');
  const plain = decideSubwayArrival({ ...a, expressOnly: false }, mixed, NOW);
  assert.ok(plain.notify && plain.message.includes('열차가 1정거장 전'));
});

test('decideSubwayArrival: express only skips an ITX (separate fare)', () => {
  const gyeongchun: SubwayLine[] = [{ id: '1067', name: '경춘선', color: '#0C8E72', directions: [{ updn: '하행', heading: '청평', trains: [
    tr({ no: 'i', kind: 'ITX', dest: '춘천', rawSec: 240, stops: 2 }),
  ] }] }];
  const d = decideSubwayArrival(arr({ name: '가평', lineId: '1067', updn: '하행', heading: '청평', expressOnly: true }), gyeongchun, NOW);
  assert.equal(d.notify, false);
});

test('decideSubwayFirst: with a walk time, says leave now at walk + 1 min slack (+2 for the cron) before the first train', () => {
  const a = last({ kind: 'first', leadMin: 10 });
  const d = decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '05:20:00'); // 12 min before = 10 walk + 1 slack + 1
  assert.ok(d.notify && d.message.startsWith('🌅 2호선 첫차 05:32 당고개행 · 걸어서 10분, 지금 나가세요'), d.notify ? d.message : '');
  assert.ok(d.notify && d.message.endsWith('강남역 · 역삼 방면'));
  const early = decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '05:10:00');
  assert.deepEqual(early, { notify: false, diff: 11 });
  assert.equal(decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '05:33:00').notify, false);
  assert.equal(decideSubwayFirst(a, null, '05:20:00').notify, false);
});

test('decideSubwayFirst: without a walk time, 15 minutes before; the evening before never fires', () => {
  const a = last({ kind: 'first' });
  const d = decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '05:16:00');
  assert.ok(d.notify && d.message.startsWith('🌅 2호선 첫차가 16분 뒤 떠나요 · 05:32 당고개행'), d.notify ? d.message : '');
  assert.equal(decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '23:50:00').notify, false);
  assert.equal(decideSubwayFirst(a, { time: '05:32:00', dest: '당고개' }, '00:30:00').notify, false);
});

test('isSubwayDue: first, like last, ignores the window and holidays', () => {
  assert.equal(isSubwayDue(last({ kind: 'first' }), { date: '2026-12-25', dayBit: 16 }, '05:00:00'), true);
  assert.equal(isSubwayDue(last({ kind: 'first', lastNotifiedOn: '2026-12-25' }), { date: '2026-12-25', dayBit: 16 }, '05:00:00'), false);
});

test('decideSubwayArrival: walk-time alerts assume the train may come 30 s early (measured 2026-11-18: 3% came 1 min+ early)', () => {
  const one = (rawSec: number) => [{ id: '1002', name: '2호선', color: '', directions: [{ updn: '내선', heading: '교대', trains: [tr({ no: 'x', rawSec })] }] }];
  // walk 5 min: a train 250 s away was "catchable" at lead − 60; 30 s early it isn't
  assert.equal(decideSubwayArrival(arr({ threshold: null, leadMin: 5 }), one(250), NOW).notify, false);
  // a train 450 s away: past lead + 120 before, now inside it → told to leave a round earlier
  const d = decideSubwayArrival(arr({ threshold: null, leadMin: 5 }), one(450), NOW);
  assert.ok(d.notify && d.message.includes('8분 뒤 도착'), d.notify ? d.message : 'no notify'); // the message keeps the estimate
});

test('decideSubwayArrival: a timetable line says 시간표 기준 and has no train number', () => {
  const tt: SubwayLine[] = [{ id: 'I1', name: '인천1호선', color: '#7CA8D5', timetable: true, directions: [{ updn: '하행', heading: '송도달빛축제공원', trains: [
    tr({ no: '', dest: '송도달빛축제공원', rawSec: 330 }),
  ] }] }];
  const d = decideSubwayArrival(arr({ name: '인천시청', lineId: 'I1', updn: '하행', heading: '송도달빛축제공원', threshold: null, leadMin: 5 }), tt, NOW);
  assert.ok(d.notify && d.message.includes('6분 뒤 도착 (시간표 기준)'), d.notify ? d.message : '');
  assert.ok(d.notify && d.plate === null);
});
