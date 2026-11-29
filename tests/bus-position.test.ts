import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRouteStops, parseBusPositions, parseRouteLine, findMySeq, approaching, stopWindow, isSeoulRoute, parseSeoulStops, parseSeoulPositions, parseSeoulLine, withSeats, parseSeoulVehicle } from '../lib/bus-position.ts';

const res = (body: object, resultCode = 0) => ({ response: { msgHeader: { resultCode }, msgBody: body } });

test('parseRouteStops: keeps seq, id, name, coords; single item is not an array', () => {
  const one = res({ busRouteStationList: { stationSeq: 1, stationId: 226000109, stationName: '월암종점', x: 126.9, y: 37.3, mobileNo: ' 27016', turnSeq: 67 } });
  assert.deepEqual(parseRouteStops(one), [{ seq: 1, id: '226000109', name: '월암종점', x: 126.9, y: 37.3 }]);
  assert.deepEqual(parseRouteStops(res({}, 4)), []); // route GBIS doesn't know (Seoul-only): no position info
  assert.equal(parseRouteStops(res({}, 30)), null);
  assert.equal(parseRouteStops({ nope: 1 }), null);
});

test('parseBusPositions: state, seats (unknown for standing buses and -1), crowding, low floor; none running = []', () => {
  const r = res({ busLocationList: [
    { plateNo: '경기70바1234', stationSeq: 14, stateCd: 1, remainSeatCnt: 12, routeTypeCd: 11, crowded: 2, lowPlate: 0 },
    { plateNo: '서울74사7900', stationSeq: 3, stateCd: 2, remainSeatCnt: -1, routeTypeCd: 11, crowded: 0, lowPlate: 1 },
    { plateNo: '경기71아1', stationSeq: 5, stateCd: 0, remainSeatCnt: 0, routeTypeCd: 13, crowded: 0, lowPlate: 0 },
  ] });
  assert.deepEqual(parseBusPositions(r), [
    { plate: '경기70바1234', seq: 14, at: true, seats: 12, crowd: 2, low: false },
    { plate: '서울74사7900', seq: 3, at: false, seats: null, crowd: null, low: true },
    { plate: '경기71아1', seq: 5, at: false, seats: null, crowd: null, low: false },
  ]);
  assert.deepEqual(parseBusPositions(res({}, 4)), []);
  assert.equal(parseBusPositions(res({}, 30)), null);
});

test('parseRouteLine: flat [x, y, x, y, ...] rounded to 5 decimals', () => {
  assert.deepEqual(parseRouteLine(res({ busRouteLineList: [{ lineSeq: 1, x: 126.982071, y: 37.232674 }, { lineSeq: 2, x: 126.98197, y: 37.23275 }] })),
    [126.98207, 37.23267, 126.98197, 37.23275]);
  assert.equal(parseRouteLine(res({}, 4)), null);
});

const stops = [1, 2, 3, 4, 5, 6, 7, 8].map(seq => ({ seq, id: seq === 3 || seq === 7 ? 'S' : `x${seq}`, name: `정류장${seq}`, x: 0, y: 0 }));

test('findMySeq: the stop order from the arrival wins; else the nearest stop with that id (circular routes pass twice)', () => {
  assert.equal(findMySeq(stops, 'S', 7), 7);
  assert.equal(findMySeq(stops, 'S', 6), 7);
  assert.equal(findMySeq(stops, 'S', 2), 3);
  assert.equal(findMySeq(stops, 'nowhere', 3), null);
});

test('approaching: buses before my stop (or standing at it), nearest first, with stops left', () => {
  const buses = [
    { plate: 'A', seq: 2, at: false, seats: null, crowd: null, low: false },
    { plate: 'B', seq: 6, at: true, seats: null, crowd: null, low: false },
    { plate: 'C', seq: 6, at: false, seats: null, crowd: null, low: false }, // left my stop: gone
    { plate: 'D', seq: 7, at: false, seats: null, crowd: null, low: false },
  ];
  assert.deepEqual(approaching(buses, 6).map(b => [b.plate, b.left]), [['B', 0], ['A', 4]]);
});

test('stopWindow: 12 stops before mine and 10 after, stretched to show the chosen bus (capped at 30)', () => {
  const many = Array.from({ length: 70 }, (_, i) => ({ seq: i + 1, id: `${i + 1}`, name: '', x: 0, y: 0 }));
  assert.deepEqual(stopWindow(many, 50).map(s => s.seq), Array.from({ length: 23 }, (_, i) => 38 + i));
  assert.equal(stopWindow(many, 65).at(-1)!.seq, 70); // the route ends before 10 more
  assert.equal(stopWindow(many, 50, 30)[0].seq, 30);
  assert.equal(stopWindow(many, 50, 5)[0].seq, 20);
  assert.equal(stopWindow(many, 4)[0].seq, 1);
});

test('stopWindow: 더 보기 adds stops before and after, up to the first and last stop', () => {
  const many = Array.from({ length: 70 }, (_, i) => ({ seq: i + 1, id: `${i + 1}`, name: '', x: 0, y: 0 }));
  assert.equal(stopWindow(many, 50, undefined, 20)[0].seq, 18);
  assert.equal(stopWindow(many, 50, 30, 20)[0].seq, 10); // from the stretched start
  assert.equal(stopWindow(many, 50, undefined, 0, 20).at(-1)!.seq, 70); // 80 asked, the route ends at 70
  assert.equal(stopWindow(many, 50, undefined, 100, 100).length, 70);
});

// Seoul (ws.bus.go.kr): string fields, headerCd '0' ok / '4' none.
const seoul = (items: object[] | null, headerCd = '0') => ({ msgHeader: { headerCd }, msgBody: { itemList: items } });

test('isSeoulRoute: Seoul route ids start with 1, Gyeonggi with 2', () => {
  assert.equal(isSeoulRoute('100100585'), true);
  assert.equal(isSeoulRoute('208000027'), false);
});

test('parseSeoulStops: seq, stId, name, gps; unknown route = []', () => {
  assert.deepEqual(parseSeoulStops(seoul([{ seq: '2', station: '123000015', stationNm: '장지역.가든파이브', gpsX: '127.126126', gpsY: '37.478856' }])),
    [{ seq: 2, id: '123000015', name: '장지역.가든파이브', x: 127.126126, y: 37.478856 }]);
  assert.deepEqual(parseSeoulStops(seoul(null, '4')), []);
  assert.equal(parseSeoulStops(seoul(null, '8')), null);
});

test('parseSeoulPositions: section = last passed stop, progress into it, gps, congestion 3~6 → 여유~매우혼잡', () => {
  const r = parseSeoulPositions(seoul([
    { plainNo: '서울74사7900', sectOrd: '19', stopFlag: '0', sectDist: '0.275', fullSectDist: '0.35', gpsX: '127.05', gpsY: '37.48', congetion: '3', busType: '1', vehId: '107012092' },
    { plainNo: '서울71사1888', sectOrd: '34', stopFlag: '1', sectDist: '0', fullSectDist: '0', gpsX: '126.98', gpsY: '37.57', congetion: '0', busType: '0' },
  ]));
  assert.deepEqual(r, [
    { plate: '서울74사7900', seq: 19, at: false, seats: null, crowd: 1, low: true, frac: 0.79, gps: { x: 127.05, y: 37.48 }, veh: '107012092' },
    { plate: '서울71사1888', seq: 34, at: true, seats: null, crowd: null, low: false, frac: 0, gps: { x: 126.98, y: 37.57 } },
  ]);
  assert.deepEqual(parseSeoulPositions(seoul(null, '4')), []);
  assert.equal(parseSeoulPositions(seoul(null, '8')), null);
});

test('parseSeoulLine: flat [x, y, ...]', () => {
  assert.deepEqual(parseSeoulLine(seoul([{ no: '1', gpsX: '127.127522', gpsY: '37.470866' }])), [127.12752, 37.47087]);
});

test('withSeats copies seats and crowding by plate, leaves others', () => {
  const pos = (plate: string, o = {}) => ({ plate, seq: 3, at: false, seats: null, crowd: null, low: false, ...o });
  const out = withSeats([pos('경기1'), pos('경기2')], [pos('경기1', { seq: 4, seats: 12, crowd: 2 })]);
  assert.deepEqual(out, [pos('경기1', { seats: 12, crowd: 2 }), pos('경기2')]);
});

// Trimmed from a real getBusPosByVehId response (143번, 2026-11-24): stOrd is the same as getBusPosByRtid's sectOrd.
test('parseSeoulVehicle: one bus by vehId, stOrd = last passed stop; 결과 없음 → [], errors → null', () => {
  const one = seoul([{ vehId: '107012107', stOrd: '18', stopFlag: '1', plainNo: '서울74사1608', busType: '1', congetion: '5' }]);
  assert.deepEqual(parseSeoulVehicle(one), [{ plate: '서울74사1608', seq: 18, at: true, seats: null, crowd: 3, low: true, veh: '107012107' }]);
  assert.deepEqual(parseSeoulVehicle(seoul(null, '4')), []);
  assert.equal(parseSeoulVehicle(seoul(null, '8')), null);
});
