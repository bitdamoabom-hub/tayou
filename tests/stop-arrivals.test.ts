import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Arrival } from '../lib/alert-logic.ts';
import { parseTagoArrivals, parseTagoPositions } from '../lib/tago.ts';
import { ggStop, seoulStop, type StopDeps, type RouteAt } from '../lib/stop-arrivals.ts';

// Trimmed from TAGO getSttnAcctoArvlPrearngeInfoList at 영통입구 (GGB228000677, 2026-11-17): one row per bus, unsorted.
const tagoRow = (routeid: string, routeno: string | number, cnt: number, sec: number) =>
  ({ arrprevstationcnt: cnt, arrtime: sec, nodeid: 'GGB228000677', nodenm: '영통입구', routeid, routeno, routetp: '일반버스', vehicletp: '저상버스' });
const tagoRes = (rows: object[]) => ({ response: { header: { resultCode: '00' }, body: { items: rows.length ? { item: rows } : '', totalCount: rows.length } } });

const arr = (o: Partial<Arrival>): Arrival => ({ routeId: 1, routeName: '1', routeDestName: '', staOrder: 1,
  locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, ...o });
const route = (o: Partial<RouteAt>): RouteAt => ({ routeId: 1, cityCode: 31010, inSeoul: false, routeTp: '일반버스', seq: 1, last: o.seq ?? 1, toward: '종점', back: '기점', ...o });
const fail = async () => null;
const deps = (o: Partial<StopDeps>): StopDeps => ({ routesAt: async () => [], tago: fail, gbis: fail, seats: fail, route: fail, station: fail, ...o });

test('parseTagoArrivals pairs first and second bus per route', () => {
  const [a, ...rest] = parseTagoArrivals(tagoRes([tagoRow('GGB200000069', '13-1', 18, 1582), tagoRow('GGB200000069', '13-1', 5, 634)]), () => 12);
  assert.equal(rest.length, 0);
  assert.deepEqual(a, arr({ routeId: 200000069, routeName: '13-1', staOrder: 12,
    locationNo1: 5, predictTimeSec1: 634, locationNo2: 18, predictTimeSec2: 1582 }));
});

test('TAGO positions keep plate, order and GPS', () => {
  const json = tagoRes([{ gpslati: 37.24454, gpslong: 127.07924, nodeid: 'GGB228000703', nodeord: 1, routenm: 5100, routetp: '직행좌석버스', vehicleno: '경기70바1672' },
    { nodeord: 16, vehicleno: '경기70바5756' }]);
  assert.deepEqual(parseTagoPositions(json), [
    { plate: '경기70바1672', seq: 1, at: false, seats: null, crowd: null, low: false, gps: { x: 127.07924, y: 37.24454 } },
    { plate: '경기70바5756', seq: 16, at: false, seats: null, crowd: null, low: false },
  ]);
});

test('merges arrivals from every city of the stop', async () => {
  // 영통입구 serves 수원, 용인 and 화성 routes; TAGO answers each city's routes only.
  const byCity: Record<number, object[]> = {
    31010: [tagoRow('GGB200000069', '13-1', 5, 634), tagoRow('GGB200000095', 3, 1, 109)],
    31190: [tagoRow('GGB228000176', '5005', 7, 900), tagoRow('GGB228000177', '5007', 9, 1000)],
    31240: [tagoRow('GGB233000031', '1008', 4, 500)],
  };
  const routes = [[200000069, 31010], [200000095, 31010], [228000176, 31190], [228000177, 31190], [233000031, 31240]]
    .map(([routeId, cityCode]) => route({ routeId, cityCode, toward: `to ${routeId}` }));
  const asked: number[] = [];
  const out = await ggStop(228000677, deps({ routesAt: async () => routes, tago: async c => { asked.push(c); return tagoRes(byCity[c]); } }));
  assert.deepEqual(asked.sort(), [31010, 31190, 31240]);
  assert.deepEqual(out!.map(a => a.routeId).sort(), [200000069, 200000095, 228000176, 228000177, 233000031]);
  assert.equal(out!.find(a => a.routeId === 233000031)!.routeDestName, 'to 233000031');
});

// Outside commute hours (gbis gives null): TAGO for the times, GBIS for seats (2026-12-24).
const tago7 = async () => tagoRes([tagoRow('GGB200000007', '7770', 5, 600)]);
const seatRoute = async () => [route({ routeId: 200000007, routeTp: '직행좌석버스', seq: 12 })];
const seatRow = (o: Partial<Arrival> = {}) => arr({ routeId: 200000007, locationNo1: 4, predictTimeSec1: 500, remainSeatCnt1: 20, plateNo1: '경기1', remainSeatCnt2: 30, plateNo2: '경기2', ...o });

test('ggStop: a seat bus coming, however far → TAGO times with GBIS seats and plates', async () => {
  const [o] = (await ggStop(228000677, deps({ routesAt: seatRoute, tago: tago7, seats: async () => [seatRow()] })))!;
  assert.deepEqual([o.locationNo1, o.predictTimeSec1, o.remainSeatCnt1, o.plateNo1, o.remainSeatCnt2, o.plateNo2, o.routeDestName, o.staOrder], [5, 600, 20, '경기1', 30, '경기2', '종점', 12]);
  const far = await ggStop(228000677, deps({ routesAt: seatRoute, tago: async () => tagoRes([tagoRow('GGB200000007', '7770', 15, 1800)]), seats: async () => [seatRow({ locationNo1: 14 })] }));
  assert.equal(far![0].remainSeatCnt1, 20);
});

test('ggStop: GBIS more than a stop away from TAGO may be another bus: no seats', async () => {
  const out = await ggStop(228000677, deps({ routesAt: seatRoute, tago: tago7, seats: async () => [seatRow({ locationNo1: 3 })] }));
  assert.deepEqual([out![0].remainSeatCnt1, out![0].plateNo1], [null, null]);
});

test('ggStop: no seat bus coming → GBIS is not asked', async () => {
  let asked = 0;
  const count = async () => { asked++; return []; };
  const both = async () => [route({ routeId: 200000069 }), route({ routeId: 200000007, routeTp: '직행좌석버스' })];
  const out = await ggStop(228000677, deps({ routesAt: both, tago: async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]), seats: count }));
  assert.deepEqual([out!.length, asked], [1, 0]);
});

test('ggStop: GBIS stalled, failed or out of quota → the times without seats', async () => {
  for (const seats of [() => new Promise<null>(() => {}), fail]) {
    const out = await ggStop(228000677, deps({ routesAt: seatRoute, tago: tago7, seats }));
    assert.deepEqual([out![0].predictTimeSec1, out![0].remainSeatCnt1], [600, null]);
  }
});

test('ggStop: TAGO failing outside commute hours (gbis gives null) → never the times of the seats feed', async () => {
  let asked = 0;
  const seats = async () => { asked++; return [seatRow()]; };
  assert.equal(await ggStop(228000677, deps({ routesAt: seatRoute, seats })), null);
  assert.equal(await ggStop(228000677, deps({ seats })), null); // a stop the import does not know
  assert.equal(asked, 0);
});

// Commute hours: GBIS first (2026-12-26).
const never = <T,>() => new Promise<T>(() => {});
const later = <T,>(ms: number, v: T) => new Promise<T>(r => setTimeout(r, ms, v));
test('ggStop: GBIS answering at commute hours → TAGO is not asked, and its rows read like TAGO ones', async () => {
  let tago = 0;
  const routesAt = async () => [route({ routeId: 200000069, seq: 12 }), route({ routeId: 228000176, cityCode: 31190 })];
  const out = await ggStop(228000677, deps({ routesAt, tago: async () => { tago++; return tagoRes([]); },
    gbis: async () => [arr({ routeId: 200000069, staOrder: 13, locationNo1: 4 }), arr({ routeId: 228000176, locationNo1: 2, remainSeatCnt1: 9 }), arr({ routeId: 5 })] }));
  assert.deepEqual(out!.map(a => [a.routeId, a.locationNo1, a.remainSeatCnt1, a.routeDestName]), [[200000069, 4, null, '종점'], [228000176, 2, 9, '종점']]);
  assert.equal(out![0].staOrder, 12); // our stop order, and no route without a bus
  assert.equal(tago, 0);
});

test('ggStop: GBIS slow → TAGO is asked too and the first whole answer wins; a stop the import does not know waits for GBIS', async () => {
  const routesAt = async () => [route({ routeId: 200000069 })], tago = async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]);
  const slow = () => later(500, [arr({ routeId: 200000069, locationNo1: 3 })]);
  const near = async (o: Partial<StopDeps>) => (await ggStop(228000677, deps(o)))![0].locationNo1;
  assert.deepEqual(await Promise.all([near({ routesAt, tago, gbis: never }), near({ routesAt, tago: never, gbis: slow }), near({ routesAt, gbis: slow }), near({ gbis: slow })]), [5, 3, 3, 3]);
});

test('ggStop: GBIS failed or its share spent at commute hours → TAGO', async () => {
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 200000069 })], tago: async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]), gbis: () => later(500, null) }));
  assert.equal(out![0].locationNo1, 5);
});

test('ggStop: GBIS first keeps Seoul routes it lacks, and does not wait for a stalled copy', async () => {
  const routesAt = async () => [route({ routeId: 7, seq: 12 }), route({ routeId: 8, cityCode: null, inSeoul: true, seq: 30, toward: '신촌' })];
  const gbis = async () => [arr({ routeId: 7, staOrder: 13, locationNo1: 2 }), arr({ routeId: 7, staOrder: 40, locationNo1: 9 })]; // passes twice: keeps its own orders
  const out = await ggStop(210000166, deps({ routesAt, gbis, route: async id => [arr({ routeId: id, stationId: '210000166', staOrder: 30, locationNo1: 4 })] }));
  assert.deepEqual(out!.map(a => [a.routeId, a.staOrder]), [[7, 13], [7, 40], [8, 30]]);
  assert.equal((await ggStop(210000166, deps({ routesAt, gbis, route: never })))!.length, 2);
});

test('ggStop: one city failing → the other cities; "no buses" only when every city said so', async () => {
  const routesAt = async () => [route({ routeId: 200000069 }), route({ routeId: 228000176, cityCode: 31190 })];
  const one = (rows: object[]) => async (c: number) => (c === 31010 ? tagoRes(rows) : null);
  assert.deepEqual((await ggStop(228000677, deps({ routesAt, tago: one([tagoRow('GGB200000069', '13-1', 5, 634)]) })))!.map(a => a.routeName), ['13-1']);
  assert.equal(await ggStop(228000677, deps({ routesAt, tago: one([]) })), null);
  assert.deepEqual(await ggStop(228000677, deps({ routesAt, tago: async () => tagoRes([]) })), []);
});

test('seoulStop falls back to route copies of every in-Seoul route when the stop call fails', async () => {
  const items: Record<number, Arrival[]> = {
    100100118: [arr({ routeId: 100100118, routeName: '753', stationId: '111000181', staOrder: 5, locationNo1: 2 }),
      arr({ routeId: 100100118, routeName: '753', stationId: '121000929', staOrder: 40, locationNo1: 6 })],
    200000104: [arr({ routeId: 200000104, routeName: '3000', stationId: '121000929', staOrder: 39, locationNo1: 3 })],
  };
  const routes = [route({ routeId: 100100118, cityCode: null, inSeoul: true, seq: 40, toward: '상도동' }),
    route({ routeId: 200000104, inSeoul: true, seq: 39, toward: '강남역' }), route({ routeId: 200000999, inSeoul: false })];
  const asked: number[] = [];
  const out = await seoulStop(121000929, deps({ routesAt: async () => routes, route: async id => { asked.push(id); return items[id]; } }));
  assert.deepEqual(asked.sort(), [100100118, 200000104]);
  assert.deepEqual(out!.map(a => [a.routeName, a.locationNo1, a.routeDestName]), [['753', 6, '상도동'], ['3000', 3, '강남역']]);
});

test('seoulStop uses getStationByUid first and asks no route copy', async () => {
  const st = [arr({ routeId: 100100118, locationNo1: 2 })];
  const routes = [route({ routeId: 100100118, inSeoul: true })];
  const asked: number[] = [];
  assert.deepEqual(await seoulStop(121000929, deps({ routesAt: async () => routes, station: async () => st, route: async id => { asked.push(id); return []; } })), st);
  assert.deepEqual(asked, []);
});

test('seoulStop: 경기 좌석버스의 좌석만 GBIS에서 붙인다 (GBIS는 한 정거장 많게 셈), 다른 버스면 그대로', async () => {
  const routes = [route({ routeId: 1, routeTp: '직행좌석버스' }), route({ routeId: 2, routeTp: '직행좌석버스' }), route({ routeId: 3, inSeoul: true, routeTp: '간선' })];
  const st = [arr({ routeId: 1, locationNo1: 1, predictTimeSec1: 60, plateNo1: null }), arr({ routeId: 2, locationNo1: 3, predictTimeSec1: 600 }), arr({ routeId: 3, locationNo1: 2, predictTimeSec1: 100 })];
  const seats = async () => [arr({ routeId: 1, locationNo1: 3, predictTimeSec1: 90, remainSeatCnt1: 37, plateNo1: '경기70바1' }), arr({ routeId: 2, locationNo1: 8, predictTimeSec1: 900, remainSeatCnt1: 12 })];
  const at = (o: Partial<StopDeps>) => seoulStop(121000929, deps({ routesAt: async () => routes, station: async () => st, ...o }));
  assert.deepEqual(await at({ seats }), [{ ...st[0], remainSeatCnt1: 37 }, st[1], st[2]]);
  assert.deepEqual(await at({ seats: async () => null }), st); // out of quota: the times stand
  assert.deepEqual(await at({ seats: () => new Promise(() => {}) }), st); // GBIS slow: not waited for
});

test('seoulStop: 좌석버스가 오지 않으면 GBIS를 부르지 않는다', async () => {
  let asked = 0;
  const st = [arr({ routeId: 1 }), arr({ routeId: 3, locationNo1: 2, predictTimeSec1: 100 })];
  const routes = [route({ routeId: 1, routeTp: '직행좌석버스' }), route({ routeId: 3, inSeoul: true, routeTp: '간선' })];
  assert.deepEqual(await seoulStop(121000929, deps({ routesAt: async () => routes, station: async () => st, seats: async () => { asked++; return []; } })), st);
  assert.equal(asked, 0);
});

test('seoulStop: the stop call saying no buses now ([]) stands, no route copy asked', async () => {
  const asked: number[] = [];
  const routes = [route({ routeId: 100100118, inSeoul: true })];
  assert.deepEqual(await seoulStop(121000929, deps({ routesAt: async () => routes, station: async () => [], route: async id => { asked.push(id); return []; } })), []);
  assert.deepEqual(asked, []);
});

test('seoulStop: stop call and every route copy failing → null', async () => {
  const routes = [route({ routeId: 100100118, inSeoul: true })];
  assert.equal(await seoulStop(121000929, deps({ routesAt: async () => routes, station: async () => null, route: async () => null })), null);
});

test('ggStop adds routes TAGO lacks (Seoul/Incheon routes) from their route copies', async () => {
  const routes = [route({ routeId: 200000069 }), route({ routeId: 165000421, cityCode: null, inSeoul: true, seq: 30, toward: '신촌' })];
  const copies: Record<number, Arrival[]> = { 165000421: [arr({ routeId: 165000421, routeName: '1302인천', stationId: '210000166', staOrder: 30, locationNo1: 4 })] };
  const out = await ggStop(210000166, deps({ routesAt: async () => routes, tago: async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]),
    route: async id => copies[id] ?? null }));
  assert.deepEqual(out!.map(a => [a.routeName, a.locationNo1, a.routeDestName]), [['13-1', 5, '종점'], ['1302인천', 4, '신촌']]);
});

// Route copies this server already holds (deps.fresh): the stop fills from them without its own call.
const held = (routes: RouteAt[], items: Record<number, Arrival[]>, have: number[], log: { station: number; route: number[] }) => deps({
  routesAt: async () => routes,
  fresh: id => have.includes(id),
  route: async id => { if (!have.includes(id)) log.route.push(id); return items[id] ?? null; },
  station: async () => { log.station++; return [arr({ routeId: 1, routeName: 'station' })]; },
});
const two = [route({ routeId: 100100118, cityCode: null, inSeoul: true, seq: 40, toward: '상도동' }), route({ routeId: 100100500, cityCode: null, inSeoul: true, seq: 7, toward: '서울역' })];
const twoItems: Record<number, Arrival[]> = {
  100100118: [arr({ routeId: 100100118, routeName: '753', stationId: '121000929', staOrder: 40, locationNo1: 6 })],
  100100500: [arr({ routeId: 100100500, routeName: '500', stationId: '121000929', staOrder: 7, locationNo1: 1 })],
};

test('seoulStop: every route here held as a fresh copy → filled from them, no stop call', async () => {
  const log = { station: 0, route: [] as number[] };
  const out = await seoulStop(121000929, held(two, twoItems, [100100118, 100100500], log));
  assert.deepEqual(out!.map(a => [a.routeName, a.locationNo1, a.routeDestName]), [['753', 6, '상도동'], ['500', 1, '서울역']]);
  assert.deepEqual(log, { station: 0, route: [] });
});

test('seoulStop: one route not held → only that route copy is fetched, still no stop call', async () => {
  const log = { station: 0, route: [] as number[] };
  const out = await seoulStop(121000929, held(two, twoItems, [100100118], log));
  assert.equal(out!.length, 2);
  assert.deepEqual(log, { station: 0, route: [100100500] });
});

test('seoulStop: two routes not held → the stop call, no route copy', async () => {
  const log = { station: 0, route: [] as number[] };
  const out = await seoulStop(121000929, held(two, twoItems, [], log));
  assert.deepEqual(out!.map(a => a.routeName), ['station']);
  assert.deepEqual(log, { station: 1, route: [] });
});

test('seoulStop: a Gyeonggi route stops here too → the stop call even with every Seoul copy held', async () => {
  const log = { station: 0, route: [] as number[] };
  await seoulStop(121000929, held([...two, route({ routeId: 200000104, inSeoul: false })], twoItems, [100100118, 100100500], log));
  assert.equal(log.station, 1);
});

test('seoulStop: the one missing copy failing → the stop call', async () => {
  const log = { station: 0, route: [] as number[] };
  const out = await seoulStop(121000929, held(two, { 100100118: twoItems[100100118] }, [100100118], log));
  assert.deepEqual(out!.map(a => a.routeName), ['station']);
  assert.deepEqual(log, { station: 1, route: [100100500] });
});

test('seoulStop: a stop the import does not know (no routes) → the stop call', async () => {
  const log = { station: 0, route: [] as number[] };
  await seoulStop(121000929, held([], {}, [], log));
  assert.equal(log.station, 1);
});

test('seoulStop filters getStationByUid rows by stationId when two stops share an arsId', async () => {
  const mixed = [
    arr({ routeId: 100100234, routeName: '4212', stationId: '121001314', locationNo1: 1 }),
    arr({ routeId: 208000006, routeName: '11-3안양', stationId: '220000016', locationNo1: 1 }),
    arr({ routeId: 100100070, routeName: '441', stationId: '220000016', locationNo1: 7 }),
  ];
  const sadang = await seoulStop(121001314, deps({ station: async () => mixed }));
  assert.deepEqual(sadang!.map(a => a.routeName), ['4212']);
  const flower = await seoulStop(220000016, deps({ station: async () => mixed }));
  assert.deepEqual(flower!.map(a => a.routeName), ['11-3안양', '441']);
  // Only rows for the other colliding stop → [] stands (no fallback to route copies).
  const asked: number[] = [];
  const none = await seoulStop(121001314, deps({
    routesAt: async () => [route({ routeId: 100100234, inSeoul: true })],
    station: async () => mixed.slice(1),
    route: async id => { asked.push(id); return []; },
  }));
  assert.deepEqual(none, []);
  assert.deepEqual(asked, []);
});

test('seoulStop: a route that passes here twice → both rows from its copy, each with its way', async () => {
  const routes = [route({ routeId: 100100038, cityCode: null, inSeoul: true, seq: 16, last: 113 })];
  const row = (staOrder: number) => arr({ routeId: 100100038, stationId: '221000073', staOrder, locationNo1: 7 });
  const out = await seoulStop(221000073, held(routes, { 100100038: [row(16), row(113)] }, [100100038], { station: 0, route: [] }));
  assert.deepEqual(out!.map(a => [a.staOrder, a.routeDestName]), [[16, '종점'], [113, '기점']]);
});

test('ggStop: a route that passes here twice → its rows from GBIS at any hour (TAGO mixes the two ways), the rest from TAGO', async () => {
  const routes = [route({ routeId: 200000069, seq: 12 }), route({ routeId: 231000027, seq: 61, last: 84 })];
  const tago = async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634), tagoRow('GGB231000027', '7-4', 42, 3011), tagoRow('GGB231000027', '7-4', 65, 3011)]);
  const rows = [arr({ routeId: 231000027, staOrder: 61, locationNo1: 41 }), arr({ routeId: 231000027, staOrder: 84, locationNo1: 64 }), arr({ routeId: 200000069, staOrder: 12, locationNo1: 4 })];
  const at = async (gbis: StopDeps['gbis']) => (await ggStop(231000060, deps({ routesAt: async () => routes, tago, gbis })))!.map(a => [a.routeId, a.staOrder, a.locationNo1]);
  assert.deepEqual(await at(async anyHour => (anyHour ? rows : null)), [[200000069, 12, 5], [231000027, 61, 41], [231000027, 84, 64]]);
  for (const none of [fail, never] as StopDeps['gbis'][]) assert.deepEqual(await at(none), [[200000069, 12, 5], [231000027, 61, 42]]); // out of quota or stalled: TAGO's one row
});
