import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dailyCode, fetchTagoTt, firstLast, getTagoTt, liveUpdn, parseTagoTt, ttDirections, ttStationId, TT_LINES, updnOf, type TtTrain } from '../lib/subway-tago.ts';
import { LINES } from '../lib/subway.ts';
import { decideSubwayArrival, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';

const res = (items: unknown, code = '00') => ({ response: { header: { resultCode: code }, body: { items: items === '' ? '' : { item: items } } } });
const row = (arr: string, dep: string, dest: string | undefined, end = 'MTRICI1139') =>
  ({ subwayStationId: 'MTRICI1124', arrTime: arr, depTime: dep, endSubwayStationId: end, endSubwayStationNm: dest, upDownTypeCode: 'U' });

test('parseTagoTt: after midnight = 24:xx at the end of the day; trains ending here dropped; sorted by departure', () => {
  const rows = parseTagoTt(res([row('000100', '000130', '송도달빛축제공원'), row('053000', '053030', '검단호수공원', 'MTRICI1107'),
    row('060000', '060030', '인천시청', 'MTRICI1124')]));
  assert.deepEqual(rows, [
    { arr: '05:30:00', dep: '05:30:30', dest: '검단호수공원', end: 'MTRICI1107', ud: 'U' },
    { arr: '24:01:00', dep: '24:01:30', dest: '송도달빛축제공원', end: 'MTRICI1139', ud: 'U' },
  ]);
});

test('parseTagoTt: one item unwrapped, none = [], an error code = null', () => {
  assert.equal(parseTagoTt(res(row('053000', '053030', '운연')))?.length, 1);
  assert.deepEqual(parseTagoTt(res('')), []);
  assert.equal(parseTagoTt(res([], '30')), null);
  assert.equal(parseTagoTt('<html>'), null);
});

test('parseTagoTt: the first station has no arrival time (counts from departure); a missing destination name stays empty', () => {
  assert.deepEqual(parseTagoTt(res(row('', '052000', undefined))), [{ arr: '05:20:00', dep: '05:20:00', dest: '', end: 'MTRICI1139', ud: 'U' }]);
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

const g = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));

test('ttStationId: the live lines too, by the feed name where a station has two; 2호선 not (on a circle a row does not say which way it goes)', () => {
  assert.deepEqual([ttStationId('1077', '강남'), ttStationId('1007', '이수'), ttStationId('1002', '강남')], ['MTRDXD1D007', 'MTRS172738', null]);
});

test('liveUpdn: a row goes the way that reaches its last stop, however far (1호선: 서울역 → 신창); an unknown last stop = no way', () => {
  const way = (line: string, name: string, end: string) => liveUpdn(g, line, name)(tt('08:00:00', '', ttStationId(line, end) ?? 'MTRX')) ?? null;
  assert.deepEqual([way('1077', '강남', '광교(경기대)'), way('1077', '강남', '신사'), way('1001', '서울역', '신창(순천향대)'), way('1001', '서울역', '소요산'), way('1077', '강남', '없는역')],
    ['하행', '상행', '하행', '상행', null]);
});

test('liveUpdn: a last stop left blank or wrong goes by TAGO\'s own U/D (4호선 오이도행, 7호선 온수행, 8호선 별내행 said to end at 구리, 1호선 서동탄행)', () => {
  const way = (line: string, name: string, end: string, ud: string) => liveUpdn(g, line, name)({ ...tt('08:00:00', '', end), ud });
  assert.deepEqual([way('1004', '노원', 'MTRS14456', 'D'), way('1004', '노원', 'MTRS14405', 'U'), way('1007', '노원', '', 'D'), way('1008', '동구릉', ttStationId('1008', '구리')!, 'U'), way('1001', '서울역', 'MTRKR1P157-1', 'D')],
    ['하행', '상행', '하행', '상행', '하행']);
  assert.deepEqual([way('1065', '홍대입구', ttStationId('1065', '서울역')!, 'U'), way('1001', '서울역', ttStationId('1001', '도원')!, 'U')], ['하행', '하행']); // here U/D is the wrong one
});

test("fetchTagoTt: Saturday's list is empty on every line but 우이신설 (TAGO, 2026-12-25): the holiday one then, never on another day", async () => {
  const ask = async (daily: string, saturday: unknown) => {
    const asked: string[] = [];
    const f = (async (u: string) => { const d = new URL(u).searchParams.get('dailyTypeCode')!; asked.push(d); return { json: async () => res(d === '03' ? row('060000', '060030', '운연') : saturday) }; }) as unknown as typeof fetch;
    return [(await fetchTagoTt('k', 'MTRICI1124', daily, f))?.map(r => r.dep), asked.join(' ')];
  };
  assert.deepEqual(await ask('02', ''), [['06:00:30'], '02 02 03 03']);
  assert.deepEqual(await ask('02', row('053000', '053030', '운연')), [['05:30:30'], '02 02']);
  assert.deepEqual(await ask('01', ''), [[], '01 01']);
});

test('getTagoTt: an empty list is asked for again, not kept for 7 days (the code before 2026-12-25 stored Saturdays empty)', async t => {
  t.mock.method(globalThis, 'fetch', async (u: string) => ({ json: async () => res(u.includes('dailyTypeCode=03') ? row('060000', '060030', '운연') : '') }));
  const ask = async (trains: TtTrain[]) => (await getTagoTt(Object.assign(async () => [{ trains, fetched_on: '2026-12-26' }], { json: (x: unknown) => x }) as never, 'k', 'MTRICI1124', '2026-12-26', async () => true))?.map(r => r.dep);
  assert.deepEqual(await ask([]), ['06:00:30']);
  assert.deepEqual(await ask([tt('05:30:30', '', '')]), ['05:30:30']); // a real one stays
});

test('fetchTagoTt: a row with no arrival time starts here, or passes without stopping (9호선 급행 at 노들: 92 of 189 rows) and is dropped', async () => {
  const ask = async (U: unknown[], D: unknown[]) => (await fetchTagoTt('k', 'MTRICI1124', '03', (async (u: string) => ({ json: async () => res(u.includes('upDownTypeCode=U') ? U : D) })) as unknown as typeof fetch))?.map(r => r.dep.slice(0, 5));
  const stop = row('060000', '060030', ''), noArr = (n: number) => Array.from({ length: n }, (_, i) => row('', `0${7 + i}0000`.slice(-6), '')), endsHere = row('060000', '0', '', 'MTRICI1124');
  const count = async (U: unknown[], D: unknown[]) => (await ask(U, D))?.length;
  assert.deepEqual(await ask([stop, ...noArr(9)], [stop]), ['06:00']);
  assert.equal(await count([stop, ...noArr(9)], [endsHere, endsHere, endsHere]), 10); // 사당: about as many end here as start
  assert.equal(await count(noArr(9), []), 9); // a line's first station
  assert.equal(await count([stop, ...noArr(2)], []), 3); // 인천2호선 검암: two a day out of a siding
});

test('a 12 min walk to 강남 (신분당선 하행, 5 min from its first station): no live train is that far away, so the alert rings by the timetable', () => {
  // TAGO, holiday timetable, 2026-12-25; 14:42:54 and 14:50:54 came at 14:42:36 and 14:50:44
  const end = (n: string) => ttStationId('1077', n)!, rows = ['14:26:54', '14:34:54', '14:36:52', '14:42:54', '14:50:54'].map(t => tt(t, '', end(t === '14:36:52' ? '신사' : '광교(경기대)')));
  const now = Date.parse('2026-12-25T14:29:30+09:00');
  const directions = ttDirections('1077', end('강남'), rows, '14:29:30', now, Infinity, liveUpdn(g, '1077', '강남'));
  assert.deepEqual(directions.map(d => d.trains.map(t => t.rawSec)), [[442], [324, 804, 1284]]);
  const alert = { id: 1, name: '강남', lineId: '1077', updn: '하행', heading: '', kind: 'arrival', threshold: null, leadMin: 12, days: 127, startTime: '00:00', endTime: '23:59', active: true,
    lastNotifiedOn: null, skipHolidays: false, expressOnly: false } as SubwayAlertRow;
  const d = decideSubwayArrival(alert, [{ id: '1077', name: '', color: '', timetable: true, directions }], now);
  assert.ok(d.notify && d.message.includes('13분') && d.message.includes('시간표'), JSON.stringify(d));
});
