import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atStation, planSeoulStops, BUSY_ROUTE_STOPS, parseSeoulArrivals, routeItemsAt, parseSeoulRoutePositions, stationFromRoutes, watchedAt } from '../lib/seoul.ts';
import type { AlertRow, Arrival } from '../lib/alert-logic.ts';

// Trimmed from a real getStationByUid response (arsId 22009, 2026-11-14).
const item = (o: object) => ({ busRouteId: '100100019', rtNm: '140', adirection: 'AT센터', staOrd: '37',
  arrmsg1: '6분후[2번째 전]', traTime1: '377', arrmsg2: '14분후[4번째 전]', traTime2: '806', plainNo1: '서울74사1234', isLast1: '1', isLast2: '0', ...o });
const res = (items: object[], headerCd = '0') => ({ msgHeader: { headerCd }, msgBody: { itemList: items } });

test('parseSeoulArrivals maps to Arrival with stops from arrmsg, plate and 막차 flag', () => {
  assert.deepEqual(parseSeoulArrivals(res([item({})])), [{
    routeId: 100100019, routeName: '140', routeDestName: 'AT센터', staOrder: 37,
    locationNo1: 2, predictTimeSec1: 377, remainSeatCnt1: null, plateNo1: '서울74사1234', last1: true,
    locationNo2: 4, predictTimeSec2: 806, remainSeatCnt2: null, plateNo2: null, last2: false, nowName1: null, nowName2: null,
  }]);
});

test('parseSeoulArrivals: stationNm1/2 = the stop each bus is at now (getStationByUid / getArrInfoByRoute, checked 11-24)', () => {
  const [a] = parseSeoulArrivals(res([item({ stationNm1: '역삼역4번출구', stationNm2: '포스코건너편' })]))!;
  assert.equal(a.nowName1, '역삼역4번출구');
  assert.equal(a.nowName2, '포스코건너편');
  const [b] = parseSeoulArrivals(res([item({ arrmsg2: '운행종료', stationNm2: '종점' })]))!;
  assert.equal(b.nowName2, null); // no bus, no place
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

test('parseSeoulArrivals: vehicle ids (every call has them, getStationByUid has no plates); 0번째 전 = 1', () => {
  const [a] = parseSeoulArrivals(res([item({ vehId1: '121000123', vehId2: '0', arrmsg1: '30초후[0번째 전]' })]))!;
  assert.equal(a.veh1, '121000123');
  assert.equal(a.veh2, undefined);
  assert.equal(a.locationNo1, 1);
});

// Both recorded live on 2026-12-25 (100100022 stop 4): the same bus, waiting to leave the first stop, in the two calls' own words.
test('parseSeoulArrivals: a bus named while it stands at the first stop comes in `more`, the slots stay empty', () => {
  const [a] = parseSeoulArrivals(res([rItem({ staOrd: '4', arrmsg1: '출발대기', traTime1: '131', vehId1: '107012251', plainNo1: '서울74사1111', arrmsg2: '출발대기', traTime2: '0', vehId2: '0', plainNo2: '' })]))!;
  assert.deepEqual([a.locationNo1, a.locationNo2, a.veh1], [null, null, undefined]);
  assert.deepEqual(a.more, [{ loc: 3, sec: 131, seat: null, plate: '서울74사1111', veh: '107012251', last: false, waiting: true }]);
  const [b] = parseSeoulArrivals(res([item({ staOrd: '4', arrmsg1: '[차고지출발] ', traTime1: '142', vehId1: '107012251', plainNo1: '', isLast1: '1', arrmsg2: '출발대기', traTime2: '0', vehId2: '0' })]))!;
  assert.deepEqual(b.more, [{ loc: 3, sec: 142, seat: null, plate: null, veh: '107012251', last: true, waiting: true }]);
  const [c] = parseSeoulArrivals(res([rItem({ arrmsg1: '출발대기', vehId1: '0', arrmsg2: '출발대기', vehId2: '0' })]))!;
  assert.equal(c.more, undefined); // nobody there
});

test('parseSeoulArrivals: 회차대기 has no bus to count down, only the ids of the one gone and the one before the turnaround', () => {
  const [a] = parseSeoulArrivals(res([rItem({ staOrd: '57', arrmsg1: '회차대기', traTime1: '0', vehId1: '107000001', arrmsg2: '회차대기', traTime2: '412', vehId2: '107000002' })]))!;
  assert.deepEqual([a.turning, a.locationNo1, a.predictTimeSec2, a.veh1, a.veh2], [true, null, null, '107000001', '107000002']);
  assert.equal(parseSeoulArrivals(res([rItem({})]))![0].turning, undefined);
});

test('parseSeoulArrivals: lastAt = when the last bus gets to this stop today (the stop\'s own call has the first stop\'s time)', () => {
  assert.equal(parseSeoulArrivals(res([rItem({ staOrd: '10', lastTm: '20261225230300' })]))![0].lastAt, 23 * 3600 + 3 * 60);
  assert.equal(parseSeoulArrivals(res([rItem({ staOrd: '64', lastTm: '20261226003100' })]))![0].lastAt, 24 * 3600 + 31 * 60); // past midnight: still tonight
  assert.equal(parseSeoulArrivals(res([item({ staOrd: '5', lastTm: '2250  ' })]))![0].lastAt, 22 * 3600 + 50 * 60 + 4 * 75);
  assert.equal(parseSeoulArrivals(res([rItem({ lastTm: '2026122500' })]))![0].lastAt, undefined); // the first stop's row is cut off
});

test('parseSeoulArrivals: no result → [], errors → null', () => {
  assert.deepEqual(parseSeoulArrivals(res([], '4')), []);
  assert.deepEqual(parseSeoulArrivals({ msgHeader: { headerCd: '0' }, msgBody: { itemList: null } }), []);
  assert.equal(parseSeoulArrivals(res([], '7')), null);
  assert.equal(parseSeoulArrivals('<html/>'), null);
});

// Shaped like a getArrInfoByRouteAll item (753, 2026-11-17): same fields as getStationByUid, no adirection.
const rItem = (o: object) => ({ busRouteId: '100100118', rtNm: '753', stId: '111000181', staOrd: '5',
  arrmsg1: '3분후[2번째 전]', traTime1: '180', arrmsg2: '9분후[5번째 전]', traTime2: '540', plainNo1: '서울74사4573', plainNo2: '서울74사4600',
  sectOrd1: '3', sectOrd2: '0', isLast1: '0', isLast2: '0', ...o });

test('route-wide items parse with stationId', () => {
  const [a] = parseSeoulArrivals(res([rItem({})]))!;
  assert.equal(a.stationId, '111000181');
  assert.equal(a.locationNo1, 2);
  assert.equal(a.plateNo1, '서울74사4573');
  assert.equal(a.routeDestName, '');
});

test('a stop\'s rows in a route copy: both, when the route passes it twice', () => {
  const items = parseSeoulArrivals(res([rItem({}), rItem({ staOrd: '60' }), rItem({ stId: '999', staOrd: '7' })]))!;
  assert.deepEqual(routeItemsAt(items, 111000181).map(a => a.staOrder), [5, 60]);
});

test('watchedAt: every pass alerts watch, once each; two passes of one route → the stop\'s own call, which has both', () => {
  const row = (routeId: number, also: AlertRow['alsoRoutes'] = null) => ({ routeId, routeName: String(routeId), alsoRoutes: also } as AlertRow);
  const got = watchedAt([{ row: row(1), staOrder: 16 }, { row: row(1), staOrder: 113 }, { row: row(1), staOrder: 16 }, { row: row(2, [{ routeId: 1, routeName: '1', staOrder: 113 }]), staOrder: 7 }]);
  assert.deepEqual(got, [{ routeId: 1, ord: 16 }, { routeId: 1, ord: 113 }, { routeId: 2, ord: 7 }]);
  assert.equal(planSeoulStops(new Map([['s', got.slice(0, 2)]])).pick.get('s'), 'station');
});

test('Seoul route positions, one per plate', () => {
  const buses = parseSeoulRoutePositions(res([
    rItem({ staOrd: '5', plainNo1: '서울74사4573', sectOrd1: '3', plainNo2: '', sectOrd2: '0' }),
    rItem({ staOrd: '6', plainNo1: '서울74사4573', sectOrd1: '4', vehId1: '107012001', plainNo2: '서울74사4600', sectOrd2: '1', vehId2: '107012002' }),
  ]));
  // sectOrd is the section's far end: the stop the bus left is the one before (1,213 of 1,280 buses against getBusPosByRtid, 12-25); 1 = still at the depot
  assert.deepEqual(buses.map(b => [b.plate, b.seq, b.at, b.veh]), [['서울74사4573', 3, false, '107012001']]);
});

test('stationFromRoutes: 추가 노선까지 노선 사본에서 모으고, 하나라도 정류장이 없으면 null(정류장 자체 호출로)', () => {
  const a = (routeId: number, staOrder: number, stationId = 'S1') => ({ routeId, staOrder, stationId } as unknown as Arrival);
  const row = (routeId: number, also: AlertRow['alsoRoutes'] = null) => ({ routeId, routeName: String(routeId), alsoRoutes: also } as AlertRow);
  const items = [{ row: row(1), staOrder: 5 }, { row: row(2, [{ routeId: 3, routeName: '3', staOrder: 40 }]), staOrder: 7 }];
  const full = new Map([[1, [a(1, 5)]], [2, [a(2, 7)]], [3, [a(3, 12), a(3, 40)]]]);
  assert.deepEqual(stationFromRoutes(items, 'S1', full)?.map(x => `${x.routeId}:${x.staOrder}`), ['1:5', '2:7', '3:12', '3:40']); // 3 passes twice: rowAt takes each alert's own pass
  assert.equal(stationFromRoutes(items, 'S1', new Map([[1, [a(1, 5)]], [2, [a(2, 7)]], [3, [a(3, 9, 'OTHER')]]])), null);
  assert.equal(stationFromRoutes(items, 'S1', new Map([[1, [a(1, 5)]], [2, [a(2, 7)]]])), null); // the extra route's copy failed
});

test('planSeoulStops: 같은 노선 2곳 이상은 노선 사본(5만, 11-25), 노선 하나는 정류장·노선 호출, 나머지는 정류장 호출', () => {
  const A = 100100022, B = 100100049, C = 100100075;
  const { pick, busy } = planSeoulStops(new Map([
    ['s1', [{ routeId: A, ord: 3 }]], ['s2', [{ routeId: A, ord: 7 }]], ['s3', [{ routeId: A, ord: 11 }]],
    ['s4', [{ routeId: B, ord: 12 }]],
    ['s5', [{ routeId: C, ord: 0 }]],
    ['s6', [{ routeId: A, ord: 20 }, { routeId: B, ord: 5 }]],
  ]));
  assert.deepEqual(busy, [A, B]); // B: s4 and s6
  assert.deepEqual(Object.fromEntries(pick), { s1: 'route', s2: 'route', s3: 'route', s4: 'route', s5: 'station', s6: 'route' });
  assert.equal(BUSY_ROUTE_STOPS, 2);
});

test('parseSeoulArrivals: 운행종료 keeps the route first-bus time (firstTm "0430  ") as ended; running or 출발대기 has none', () => {
  const [done, waiting, running, unknown] = parseSeoulArrivals(res([
    item({ arrmsg1: '운행종료', arrmsg2: '운행종료', firstTm: '0430  ' }),
    item({ arrmsg1: '출발대기', firstTm: '0430  ' }),
    item({ firstTm: '0430  ' }),
    item({ arrmsg1: '운행종료', firstTm: '' }),
  ]))!;
  assert.equal(done.ended, '0430');
  assert.equal(waiting.ended, undefined);
  assert.equal(running.ended, undefined);
  assert.equal(unknown.ended, null);
});

test('atStation drops rows from another stop sharing the same 5-digit arsId (21028 사당역 vs 과천 화훼단지)', () => {
  const items = parseSeoulArrivals(res([
    item({ stId: '121001314', busRouteId: '100100234', rtNm: '4212', adirection: '남태령역' }),
    item({ stId: ' 220000016 ', busRouteId: '208000006', rtNm: '11-3안양', adirection: '잠실종합운동장' }),
    item({ stId: '220000016', busRouteId: '100100070', rtNm: '441', adirection: '한강버스압구정선착장' }),
    item({ stId: '  ', busRouteId: '100100410', rtNm: '502', adirection: '월암공영차고지' }),
  ]))!;
  assert.equal(items[1].stationId, '220000016');
  assert.equal(items[3].stationId, undefined);
  assert.deepEqual(atStation(items, 121001314).map(a => a.routeName), ['4212', '502']);
  assert.deepEqual(atStation(items, '220000016').map(a => a.routeName), ['11-3안양', '441', '502']);
});

test('parseSeoulArrivals: "[우회]" of the first bus is kept, its time and stops read as usual', () => {
  const [a, b, c] = parseSeoulArrivals(res([item({ arrmsg1: '[우회] 14분후[4번째 전]', traTime1: '840' }), item({ arrmsg2: '[우회] 14분후[4번째 전]' }), item({ arrmsg1: '[우회] 운행종료' })]))!;
  assert.deepEqual([a.detour, a.locationNo1, a.predictTimeSec1], [true, 4, 840]);
  assert.equal('detour' in b, false);
  assert.equal('detour' in c, false);
});
