import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCode, firstLast, parseTagoTt, ttDirections, TT_LINES, updnOf, type TtTrain } from '../lib/subway-tago.ts';
import { LINES } from '../lib/subway.ts';

const res = (items: unknown, code = '00') => ({ response: { header: { resultCode: code }, body: { items: items === '' ? '' : { item: items } } } });
const row = (arr: string, dep: string, dest: string | undefined, end = 'MTRICI1139') =>
  ({ subwayStationId: 'MTRICI1124', arrTime: arr, depTime: dep, endSubwayStationId: end, endSubwayStationNm: dest });

test('parseTagoTt: after midnight = 24:xx at the end of the day; trains ending here dropped; sorted by departure', () => {
  const rows = parseTagoTt(res([row('000100', '000130', '송도달빛축제공원'), row('053000', '053030', '검단호수공원', 'MTRICI1107'),
    row('060000', '060030', '인천시청', 'MTRICI1124')]));
  assert.deepEqual(rows, [
    { arr: '05:30:00', dep: '05:30:30', dest: '검단호수공원', end: 'MTRICI1107' },
    { arr: '24:01:00', dep: '24:01:30', dest: '송도달빛축제공원', end: 'MTRICI1139' },
  ]);
});

test('parseTagoTt: one item unwrapped, none = [], an error code = null', () => {
  assert.equal(parseTagoTt(res(row('053000', '053030', '운연')))?.length, 1);
  assert.deepEqual(parseTagoTt(res('')), []);
  assert.equal(parseTagoTt(res([], '30')), null);
  assert.equal(parseTagoTt('<html>'), null);
});

test('parseTagoTt: the first station has no arrival time (counts from departure); a missing destination name stays empty', () => {
  assert.deepEqual(parseTagoTt(res(row('', '052000', undefined))), [{ arr: '05:20:00', dep: '05:20:00', dest: '', end: 'MTRICI1139' }]);
});

test('updnOf: toward a lower-numbered station of the same line = 상행, otherwise 하행 (TAGO\'s own U/D is mixed up on 인천2호선)', () => {
  assert.equal(updnOf('MTRICI1124', 'MTRICI1107'), '상행');
  assert.equal(updnOf('MTRICI1124', 'MTRICI1139'), '하행');
  assert.equal(updnOf('MTRNU4406', 'MTRNU4405'), '상행'); // 오남 → 진접
  assert.equal(updnOf('MTRNU4406', 'MTRS14409'), '하행'); // into Seoul's 4호선
});

test('dailyCode: 평일 01, 토요일 02, 일요일·공휴일 03', () => {
  assert.equal(dailyCode('2026-11-20'), '01'); // Friday
  assert.equal(dailyCode('2026-11-21'), '02');
  assert.equal(dailyCode('2026-11-22'), '03');
  assert.equal(dailyCode('2026-12-25'), '03'); // 성탄절, a Friday
});

const tt = (dep: string, dest: string, end: string): TtTrain => ({ arr: dep, dep, dest, end });

test('firstLast: first and last departure of one direction', () => {
  const rows = [tt('05:30:30', '계양', 'MTRICI1110'), tt('24:01:30', '검단호수공원', 'MTRICI1107'), tt('06:00:00', '송도달빛축제공원', 'MTRICI1139')];
  assert.deepEqual(firstLast(rows.filter(r => updnOf('MTRICI1124', r.end) === '상행')),
    { time: '24:01:30', dest: '검단호수공원', first: { time: '05:30:30', dest: '계양' } });
  assert.equal(firstLast([]), null);
});

test('ttDirections: both directions with the line\'s headings, next trains counted down from now, last one marked, no train number', () => {
  const rows = [
    { arr: '08:00:00', dep: '08:00:30', dest: '송도달빛축제공원', end: 'MTRICI1139' },
    { arr: '08:05:00', dep: '08:05:30', dest: '', end: 'MTRICI1138' },
    { arr: '08:06:00', dep: '08:06:30', dest: '검단호수공원', end: 'MTRICI1107' },
    { arr: '08:12:00', dep: '08:12:30', dest: '송도달빛축제공원', end: 'MTRICI1139' },
  ];
  const now = Date.parse('2026-11-20T08:03:00+09:00');
  const [up, down] = ttDirections('I1', 'MTRICI1124', rows, '08:03:00', now, 2);
  assert.deepEqual([up.updn, up.heading, down.updn, down.heading], ['상행', TT_LINES.I1.heads['상행'], '하행', TT_LINES.I1.heads['하행']]);
  assert.deepEqual(up.trains.map(t => [t.dest, t.rawSec, t.last]), [['검단호수공원', 180, true]]);
  assert.deepEqual(down.trains.map(t => [t.dest, t.rawSec, t.last, t.no, t.at]),
    [[TT_LINES.I1.heads['하행'], 120, false, '', now], ['송도달빛축제공원', 540, true, '', now]]); // no name: the heading
  assert.equal(down.trains[0].status, '시간표 기준');
});

test('ttDirections: after midnight the 24:xx trains are still ahead', () => {
  const [, down] = ttDirections('I1', 'MTRICI1124', [tt('24:01:30', '송도달빛축제공원', 'MTRICI1139')], '00:00:00', 0, 3);
  assert.deepEqual(down.trains.map(t => t.rawSec), [90]);
});

test('every timetable line is a LINES entry, so alerts and the last-train route accept its id', () => {
  for (const id of Object.keys(TT_LINES)) assert.ok(LINES[id], id);
});
