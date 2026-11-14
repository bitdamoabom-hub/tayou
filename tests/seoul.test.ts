import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSeoulArrivals } from '../lib/seoul.ts';

// Trimmed from a real getStationByUid response (arsId 22009, 2026-11-14).
const item = (o: object) => ({ busRouteId: '100100019', rtNm: '140', adirection: 'AT센터', staOrd: '37',
  arrmsg1: '6분후[2번째 전]', traTime1: '377', arrmsg2: '14분후[4번째 전]', traTime2: '806', plainNo1: '서울74사1234', isLast1: '1', isLast2: '0', ...o });
const res = (items: object[], headerCd = '0') => ({ msgHeader: { headerCd }, msgBody: { itemList: items } });

test('parseSeoulArrivals maps to Arrival with stops from arrmsg, plate and 막차 flag', () => {
  assert.deepEqual(parseSeoulArrivals(res([item({})])), [{
    routeId: 100100019, routeName: '140', routeDestName: 'AT센터', staOrder: 37,
    locationNo1: 2, predictTimeSec1: 377, remainSeatCnt1: null, plateNo1: '서울74사1234', last1: true,
    locationNo2: 4, predictTimeSec2: 806, remainSeatCnt2: null, plateNo2: null, last2: false,
  }]);
});

test('parseSeoulArrivals: 곧 도착 → 1, 운행종료/출발대기 → null, extra tags ok', () => {
  const [a] = parseSeoulArrivals(res([item({ arrmsg1: '곧 도착', traTime1: '40', arrmsg2: '운행종료', traTime2: '0' })]))!;
  assert.equal(a.locationNo1, 1);
  assert.equal(a.predictTimeSec1, 40);
  assert.equal(a.locationNo2, null);
  assert.equal(a.predictTimeSec2, null);
  const [b] = parseSeoulArrivals(res([item({ arrmsg1: '5분12초후[3번째 전] [막차]', arrmsg2: '출발대기' })]))!;
  assert.equal(b.locationNo1, 3);
  assert.equal(b.locationNo2, null);
});

test('parseSeoulArrivals: no result → [], errors → null', () => {
  assert.deepEqual(parseSeoulArrivals(res([], '4')), []);
  assert.deepEqual(parseSeoulArrivals({ msgHeader: { headerCd: '0' }, msgBody: { itemList: null } }), []);
  assert.equal(parseSeoulArrivals(res([], '7')), null);
  assert.equal(parseSeoulArrivals('<html/>'), null);
});
