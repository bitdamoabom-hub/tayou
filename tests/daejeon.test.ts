import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fetchDjArrivals, parseDjArrivals, parseDjPositions, djIsLast } from '../lib/daejeon.ts';
import { djStop } from '../lib/stop-arrivals.ts';
import type { RouteAt } from '../lib/stop-arrivals.ts';
import type { Arrival } from '../lib/alert-logic.ts';

// Trimmed from getArrInfoByStopID at 대전역/역전시장 (8003054, 2026-12-04 18:51).
const item = (o: Record<string, string | number>) => {
  const d = { BUS_NODE_ID: 8003054, BUS_STOP_ID: 14270, CAR_REG_NO: '대전75자2044', DESTINATION: '대전역동광장', EXTIME_MIN: 13, EXTIME_SEC: 751,
    INFO_OFFER_TM: '2026-12-04 18:50:21', LAST_CAT: 3, LAST_STOP_ID: 11560, MSG_TP: '03', ROUTE_CD: 30300037, ROUTE_NO: '102', ROUTE_TP: '2  ', STATUS_POS: 8, STOP_NAME: '대전역/역전시장', ...o };
  return `<itemList>${Object.entries(d).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</itemList>`;
};
const xml = (items: string[], code = 0) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><ServiceResult><msgHeader><headerCd>${code}</headerCd><headerMsg>정상</headerMsg></msgHeader><msgBody>${items.join('')}</msgBody></ServiceResult>`;
const at = Date.parse('2026-12-04T18:50:51+09:00'); // 30 s after the estimate

test('arrivals count down from when the city made the estimate', () => {
  assert.deepEqual(parseDjArrivals(xml([item({})]), at), [{
    routeId: 250030300037, routeName: '102', routeDestName: '대전역동광장', staOrder: 0,
    locationNo1: 8, predictTimeSec1: 721, remainSeatCnt1: null, plateNo1: '대전75자2044',
    locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null }]);
  assert.equal(parseDjArrivals(xml([item({ EXTIME_SEC: 10 })]), at)![0].predictTimeSec1, 0); // never below 0
  assert.equal(parseDjArrivals(xml([item({ INFO_OFFER_TM: '2026-12-04 18:51:30' })]), at)![0].predictTimeSec1, 751); // their clock ahead of ours
});

test('a bus still waiting at the depot is not an arrival, the two nearest of a route are', () => {
  const got = parseDjArrivals(xml([
    item({ MSG_TP: '07', STATUS_POS: 0, CAR_REG_NO: '', EXTIME_SEC: 0 }),
    item({ STATUS_POS: 20, EXTIME_SEC: 1500, CAR_REG_NO: '대전75자2' }), item({ MSG_TP: '06', STATUS_POS: 1, EXTIME_SEC: 90, CAR_REG_NO: '대전75자1' }),
    item({ ROUTE_CD: 30300061, ROUTE_NO: '317', MSG_TP: '07', STATUS_POS: 0 }),
  ]), at)!;
  assert.deepEqual(got.map(a => [a.routeName, a.locationNo1, a.plateNo1, a.locationNo2, a.plateNo2]), [['102', 1, '대전75자1', 20, '대전75자2']]);
});

test('no buses is an empty list, an error or a page that is not an answer is null', () => {
  assert.deepEqual(parseDjArrivals(xml([]), at), []);
  assert.deepEqual(parseDjArrivals(xml([], 4), at), []);
  assert.equal(parseDjArrivals(xml([], 7), at), null);
  assert.equal(parseDjArrivals('<html>502</html>', at), null);
});

test('positions find their place in the route by the stop id', () => {
  const pos = (o: Record<string, string | number>) => `<itemList>${Object.entries({ ARR_TIME: '20261204184650', BUS_NODE_ID: 8001590, BUS_STOP_ID: 41210, DIR: 0, EVT_CD: 1,
    GPS_LATI: 36.354757, GPS_LONG: 127.337817, PLATE_NO: '대전75자2059', ROUTE_CD: 30300037, ...o }).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</itemList>`;
  const stops = [{ seq: 1, id: '250008001590' }, { seq: 2, id: '250008001037' }];
  assert.deepEqual(parseDjPositions(xml([pos({}), pos({ BUS_NODE_ID: 9999999, PLATE_NO: '딴 곳' }), pos({ BUS_NODE_ID: 8001037, PLATE_NO: '대전75자2044', GPS_LATI: 0, GPS_LONG: 0 })]), stops), [
    { plate: '대전75자2059', seq: 1, at: false, seats: null, crowd: null, low: false, gps: { x: 127.337817, y: 36.354757 } },
    { plate: '대전75자2044', seq: 2, at: false, seats: null, crowd: null, low: false },
  ]);
  assert.deepEqual(parseDjPositions(xml([], 4), stops), []);
  assert.equal(parseDjPositions('', stops), null);
});

test('after the per-second limit refuses, the city API is left alone for a minute', async () => {
  let now = 1_000_000, calls = 0, refuse = true;
  mock.method(Date, 'now', () => now);
  mock.method(globalThis, 'fetch', async () => {
    calls++;
    return refuse ? new Response('LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND_EXCEEDS_ERROR', { status: 429 }) : new Response(xml([item({})]));
  });
  mock.method(console, 'error', () => {});
  assert.equal(await fetchDjArrivals(250008003054, 'k', Promise.resolve([])), null);
  assert.equal(calls, 1);
  refuse = false; now += 30_000;
  assert.equal(await fetchDjArrivals(250008003054, 'k', Promise.resolve([])), null);
  assert.equal(calls, 1); // not asked
  now += 31_000;
  assert.equal((await fetchDjArrivals(250008003054, 'k', Promise.resolve([])))!.length, 1);
  assert.equal(calls, 2);
  mock.restoreAll();
});

const route = (o: Partial<RouteAt>): RouteAt => ({ routeId: 250030300037, cityCode: 25, inSeoul: false, routeTp: '간선버스', seq: 40, last: 40, toward: '대전역', back: '수통골', ...o });
const tagoJson = (rows: object[]) => ({ response: { header: { resultCode: '00' }, body: { items: rows.length ? { item: rows } : '' } } });

test('a Daejeon stop reads the city, with its order on the route; TAGO stands in', async () => {
  const city = parseDjArrivals(xml([item({})]), at, [route({})]);
  const deps = { routesAt: async () => [route({})], city: async () => city, tago: async () => assert.fail('not needed') };
  assert.equal((await djStop(250008003054, deps))![0].staOrder, 40);
  const tago = async () => tagoJson([{ routeid: 'DJB30300037', routeno: 102, arrprevstationcnt: 8, arrtime: 700 }, { routeid: 'SJB1', routeno: 1001, arrprevstationcnt: 1, arrtime: 60 }]);
  assert.deepEqual((await djStop(250008003054, { ...deps, city: async () => null, tago }))!.map(a => [a.routeId, a.staOrder, a.locationNo1, a.routeDestName]), [[250030300037, 40, 8, '대전역']]);
  assert.equal(await djStop(250008003054, { ...deps, city: async () => null, tago: async () => null }), null);
});

test('djIsLast: after the last departure, a bus with none behind it is the last one', () => {
  const at = (plate: string, seq: number) => ({ plate, seq, at: false, seats: null, crowd: null, low: false });
  const bus = { plate: 'B', seq: 50, staOrder: 60 }, dep = { lastTm: '2230', stops: 100 };
  assert.equal(djIsLast(bus, [at('B', 50), at('A', 70)], dep, '22:45:00'), true); // A has passed the stop
  assert.equal(djIsLast(bus, [at('B', 50), at('C', 5)], dep, '22:45:00'), false); // C comes after it
  assert.equal(djIsLast(bus, [at('B', 50)], dep, '22:29:00'), false); // one more departure
  assert.equal(djIsLast(bus, [at('B', 50)], dep, '22:35:00'), false); // the last one may leave late, and shows up minutes after it left
  assert.equal(djIsLast(bus, [], dep, '22:45:00'), false); // a list without the bus itself can't be trusted to show the one behind
  assert.equal(djIsLast(bus, [at('B', 50)], dep, '00:20:00'), true); // past midnight, the same night
  assert.equal(djIsLast(bus, [at('B', 50)], dep, '05:40:00'), false); // the next morning
  assert.equal(djIsLast(bus, [at('B', 50)], { ...dep, lastTm: '0010' }, '23:50:00'), false); // leaves after midnight
  assert.equal(djIsLast({ ...bus, plate: null }, [at('B', 50)], dep, '22:45:00'), false); // unknown bus
});

test('djIsLast: 47-1 as recorded 2026-12-04: just left at its last departure, not in the list yet', () => {
  assert.equal(djIsLast({ plate: '충남78자1035', seq: 1, staOrder: 36 }, [], { lastTm: '1940', stops: 103 }, '19:41:56'), true);
});

// 3번 at 학하동종점, its 32nd and 75th stop (2026-12-25): the city names the end each bus is heading for.
test('a route that passes the stop twice: a row for each pass by where the bus is heading, empty for one without a bus', async () => {
  const here = [route({ routeId: 250030300003, seq: 32, last: 75, toward: '한아름아파트', back: '군인아파트' }), route({})];
  const three = (o: Record<string, string | number>) => item({ ROUTE_CD: 30300003, ROUTE_NO: '3', ...o });
  const back = three({ DESTINATION: '군인아파트', STATUS_POS: 24, CAR_REG_NO: 'B' }), out = three({ DESTINATION: '한아름아파트', STATUS_POS: 14, CAR_REG_NO: 'A' });
  const got = (rows: string[]) => parseDjArrivals(xml(rows), at, here)!;
  const brief = (rows: Arrival[]) => rows.map(a => [a.routeId % 1000, a.staOrder, a.locationNo1, a.plateNo1, a.locationNo2]);
  assert.deepEqual(brief(got([back, out, item({}), item({ DESTINATION: '중간 종점', STATUS_POS: 20 })])), [[3, 75, 24, 'B', null], [3, 32, 14, 'A', null], [37, 40, 8, '대전75자2044', 20]]);
  assert.deepEqual(brief(got([out])), [[3, 32, 14, 'A', null], [3, 75, null, null, null]]);
  const deps = { routesAt: async () => here, city: async () => got([out]), tago: async () => assert.fail('not needed') };
  assert.deepEqual(brief((await djStop(250008003072, deps))!), [[3, 32, 14, 'A', null]]); // the screen lists buses coming
});

test('positions at a stop passed twice: the first pass on the way out, the last on the way back', () => {
  const pos = (plate: string, dir: number) => `<itemList><BUS_NODE_ID>8001590</BUS_NODE_ID><PLATE_NO>${plate}</PLATE_NO><DIR>${dir}</DIR></itemList>`;
  const stops = [{ seq: 33, id: '250008001590' }, { seq: 34, id: '250008001037' }, { seq: 72, id: '250008001590' }];
  assert.deepEqual(parseDjPositions(xml([pos('A', 0), pos('B', 1)]), stops)!.map(b => [b.plate, b.seq]), [['A', 33], ['B', 72]]);
});
