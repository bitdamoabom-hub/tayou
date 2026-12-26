import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArrivals } from '../lib/gbis.ts';

// Trimmed from a real getBusArrivalListv2 response (2026-11-14).
const ok = { response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: [
  { locationNo1: 2, locationNo2: '', plateNo1: '경기70바3951', plateNo2: '', predictTimeSec1: 190, predictTimeSec2: '',
    remainSeatCnt1: 48, remainSeatCnt2: 0, routeDestName: '세이브존.성남시박물관', routeId: 200000120, routeName: 2007, staOrder: 5, turnSeq: 40,
    stationNm1: '수내역', stationNm2: '' },
] } } };

test('parseArrivals maps fields, "" → null, routeName → string', () => {
  assert.deepEqual(parseArrivals(ok), [{
    routeId: 200000120, routeName: '2007', routeDestName: '세이브존.성남시박물관', staOrder: 5,
    locationNo1: 2, predictTimeSec1: 190, remainSeatCnt1: 48, plateNo1: '경기70바3951',
    locationNo2: null, predictTimeSec2: null, remainSeatCnt2: 0, plateNo2: null, turnSeq: 40,
    nowName1: '수내역', nowName2: null, // stationNm1/2: the stop each bus is at now
  }]);
});

test('parseArrivals accepts a single object instead of an array', () => {
  const single = { response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: ok.response.msgBody.busArrivalList[0] } } };
  assert.equal(parseArrivals(single)?.length, 1);
});

test('parseArrivals reads the one-route function too (busArrivalItem), the same row as the list', () => {
  const [row] = ok.response.msgBody.busArrivalList;
  assert.deepEqual(parseArrivals({ response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalItem: row } } }), parseArrivals(ok));
});

test('parseArrivals: resultCode 4 (no result) → empty list', () => {
  assert.deepEqual(parseArrivals({ response: { msgHeader: { resultCode: 4 } } }), []);
});

test('parseArrivals: other error codes and garbage → null', () => {
  assert.equal(parseArrivals({ response: { msgHeader: { resultCode: 30 } } }), null);
  assert.equal(parseArrivals('<html>error</html>'), null);
  assert.equal(parseArrivals(null), null);
});

test('parseArrivals: standing buses (일반형·마을) report 0 seats → unknown, so seat filters never block them', () => {
  const json = { response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: [
    { routeId: 1, routeName: 35, routeTypeCd: 13, staOrder: 3, remainSeatCnt1: 0, remainSeatCnt2: 0 },
    { routeId: 2, routeName: '27-6', routeTypeCd: 30, staOrder: 3, remainSeatCnt1: -1, remainSeatCnt2: '' },
    { routeId: 3, routeName: 7770, routeTypeCd: 11, staOrder: 3, remainSeatCnt1: 0, remainSeatCnt2: 12 },
  ] } } };
  const [city, village, seat] = parseArrivals(json)!;
  assert.deepEqual([city.remainSeatCnt1, city.remainSeatCnt2], [null, null]);
  assert.deepEqual([village.remainSeatCnt1, village.remainSeatCnt2], [null, null]);
  assert.deepEqual([seat.remainSeatCnt1, seat.remainSeatCnt2], [0, 12]); // 좌석버스 0 = really full
});
