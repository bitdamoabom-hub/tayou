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
const deps = (o: Partial<StopDeps>): StopDeps => ({ routesAt: async () => [], tago: fail, gbis: fail, route: fail, station: fail, ...o });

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

test('ggStop uses GBIS alone when TAGO fails', async () => {
  const g = [arr({ routeId: 200000069, locationNo1: 4 })];
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 200000069 })], gbis: async () => g }));
  assert.deepEqual(out, [{ ...g[0], routeDestName: '종점' }]);
});

// GBIS first (2026-12-22): TAGO took 0.4–5 s or refused (30/30 sessions) at stops GBIS answered in 0.1 s.
const never = <T,>() => new Promise<T>(() => {});
const later = <T,>(ms: number, v: T) => new Promise<T>(r => setTimeout(r, ms, v));

test('ggStop: GBIS answering is enough, TAGO is not asked', async () => {
  let tago = 0;
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 7 })], tago: async () => { tago++; return tagoRes([]); },
    gbis: async () => [arr({ routeId: 7, locationNo1: 2, remainSeatCnt1: 20, plateNo1: '경기1', routeDestName: '사당역' })] }));
  assert.deepEqual(out, [arr({ routeId: 7, locationNo1: 2, remainSeatCnt1: 20, plateNo1: '경기1', routeDestName: '사당역' })]);
  assert.equal(tago, 0);
});

test('ggStop: GBIS rows read like TAGO ones: our stop order, a direction, no routes without a bus', async () => {
  const routes = [route({ routeId: 7, seq: 12, toward: '종점' }), route({ routeId: 8, seq: 3 })];
  const out = await ggStop(228000677, deps({ routesAt: async () => routes, gbis: async () => [
    arr({ routeId: 7, staOrder: 13, locationNo1: 2 }), arr({ routeId: 8, staOrder: 3 }), arr({ routeId: 99, staOrder: 5, locationNo1: 1 })] }));
  assert.deepEqual(out!.map(a => [a.routeId, a.staOrder, a.routeDestName]), [[7, 12, '종점'], [99, 5, '']]);
});

test('ggStop: a route GBIS lists twice (it passes twice) keeps both orders', async () => {
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 7, seq: 12 })],
    gbis: async () => [arr({ routeId: 7, staOrder: 13, locationNo1: 2 }), arr({ routeId: 7, staOrder: 40, locationNo1: 9 })] }));
  assert.deepEqual(out!.map(a => a.staOrder), [13, 40]);
});

test('ggStop: GBIS slow → TAGO answers without waiting for it', async () => {
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 200000069 })], gbis: never,
    tago: async () => tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]) }));
  assert.deepEqual(out!.map(a => a.routeName), ['13-1']);
});

test('ggStop: GBIS slow and TAGO slower → GBIS when it comes', async () => {
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 7 })], tago: never, gbis: () => later(500, [arr({ routeId: 7, locationNo1: 2 })]) }));
  assert.deepEqual(out!.map(a => a.routeId), [7]);
});

test('ggStop: GBIS slow and TAGO failing → GBIS when it comes', async () => {
  const out = await ggStop(228000677, deps({ routesAt: async () => [route({ routeId: 7 })], gbis: () => later(500, [arr({ routeId: 7, locationNo1: 2 })]) }));
  assert.deepEqual(out!.map(a => a.routeId), [7]);
});

test('ggStop: no GBIS and one city of TAGO failing → the other cities; everything failing → null', async () => {
  const routes = [route({ routeId: 200000069 }), route({ routeId: 228000176, cityCode: 31190 })];
  const out = await ggStop(228000677, deps({ routesAt: async () => routes, tago: async c => (c === 31010 ? tagoRes([tagoRow('GGB200000069', '13-1', 5, 634)]) : null) }));
  assert.deepEqual(out!.map(a => a.routeName), ['13-1']);
  assert.equal(await ggStop(228000677, deps({ routesAt: async () => routes })), null);
});

test('ggStop: a stop the import does not know waits for GBIS', async () => {
  assert.deepEqual((await ggStop(228000677, deps({ gbis: () => later(500, [arr({ routeId: 7, locationNo1: 2 })]) })))!.map(a => a.routeId), [7]);
});

test('ggStop: routes no other source covers wait for GBIS, not "no buses"', async () => {
  const routesAt = async () => [route({ routeId: 7, cityCode: null })];
  assert.deepEqual((await ggStop(228000677, deps({ routesAt, gbis: () => later(500, [arr({ routeId: 7, locationNo1: 2 })]) })))!.map(a => a.routeId), [7]);
  assert.equal(await ggStop(228000677, deps({ routesAt })), null);
});

const withSeoul = [route({ routeId: 7 }), route({ routeId: 8, cityCode: null, inSeoul: true, seq: 30, toward: '신촌' }), route({ routeId: 9, cityCode: null, inSeoul: true, seq: 4 })];
test('ggStop: a Seoul route GBIS has no bus for comes from its route copy, only that one asked', async () => {
  const asked: number[] = [];
  const out = await ggStop(210000166, deps({ routesAt: async () => withSeoul, gbis: async () => [arr({ routeId: 7, locationNo1: 2 }), arr({ routeId: 9, locationNo1: 3 })],
    route: async id => { asked.push(id); return [arr({ routeId: id, stationId: '210000166', staOrder: 30, locationNo1: 4 })]; } }));
  assert.deepEqual(asked, [8]);
  assert.deepEqual(out!.map(a => [a.routeId, a.locationNo1, a.routeDestName]), [[7, 2, '종점'], [9, 3, '종점'], [8, 4, '신촌']]);
});

test('ggStop: a stalled route copy does not hold GBIS rows', async () => {
  const out = await ggStop(210000166, deps({ routesAt: async () => withSeoul, gbis: async () => [arr({ routeId: 7, locationNo1: 2 })], route: never }));
  assert.deepEqual(out!.map(a => a.routeId), [7]);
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
