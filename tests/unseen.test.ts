import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, type AlertRow, type Arrival } from '../lib/alert-logic.ts';
import type { BusPos } from '../lib/bus-position.ts';
import { fillUnseen, hopSec, isBlind, withUnseen, type Service } from '../lib/unseen.ts';

const SEOUL = 100100056, GG = 200000070, DJ = 250030300037;
const row = (o: Partial<Arrival> = {}): Arrival => ({
  routeId: SEOUL, routeName: '341', routeDestName: '', staOrder: 5,
  locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, ...o,
});
const alert = (o: Partial<AlertRow> = {}): AlertRow => ({ id: 1, routeId: SEOUL, routeName: '341', stationName: '집 앞', threshold: 3, days: 127,
  startTime: '00:00', endTime: '23:59', active: true, lastNotifiedOn: null, leadMin: 6, ...o });
const at = (...seqs: number[]): BusPos[] => seqs.map(seq => ({ plate: `P${seq}`, seq, at: false, seats: null, crowd: null, low: false }));
const day: Service = { term: 12, first: '0430', last: '2220', hop: 75 };
const more = (r: Partial<Arrival>, buses: BusPos[], d: Partial<Service> = {}, time = '17:00:00', ord = 5) => withUnseen(row(r), ord, buses, { ...day, ...d }, time).more;
const due = (sec: number, loc = 4) => ({ loc, sec, seat: null, plate: null, waiting: true });

test('the next bus to leave: a headway after the last one left, 75 s a stop', () => {
  assert.deepEqual(more({}, at(3)), [due(720 - 150 + 300)]); // left 2 stops ago
  assert.deepEqual(more({}, at(8, 14, 20, 26)), [due(300)]); // real gaps of 6 stops = 450 s beat the timetable's 12 min: overdue, so leaving now
  assert.deepEqual(more({}, at(8, 40, 72, 104)), [due(720 - 525 + 300)]); // wider than the timetable: the timetable's
});

test('seconds a stop go by how far apart the stops are', () => {
  assert.equal(hopSec(589, 8), 34); // 강북10, recorded 31
  assert.equal(hopSec(1309, 5), 75);
  assert.equal(hopSec(null, 5), 75); // no places in the DB
  const got = withUnseen(row(), 8, at(3), { ...day, hop: 34 }, '17:00:00');
  assert.deepEqual([got.hop, got.more], [34, [due(720 - 2 * 75 + 7 * 34, 7)]]); // the ride to me by the distance, how long ago the last one left by the flat 75 s
});

test('a bus can come into sight closer than the distance says: 경기 8, 4 min 22 s before its 8th stop, by distance 7 min', () => { // 2026-12-25 18:09
  const got = withUnseen(row({ staOrder: 8 }), 8, at(9, 17, 25, 30, 40), { ...day, term: 10, hop: 71 }, '18:03:00');
  assert.equal(decide(alert({ leadMin: 6 }), got).notify, true);
});

test('the newest bus keeps the time it left, however long it rests on the way', () => { // 마포15 stands 8 min at its 3rd stop
  const bus = (seq: number) => [{ ...at(seq)[0], plate: 'A' }], look = (seq: number, time: string, was?: Arrival['left']) => withUnseen(row(), 5, bus(seq), day, time, was);
  const first = look(3, '17:00:00');
  assert.deepEqual(first.left, { plate: 'A', seq: 3, at: 17 * 3600 - 150 });
  assert.deepEqual(look(3, '17:06:00', first.left).more, [due(720 - 150 - 360 + 300)]);
  assert.deepEqual(look(4, '17:06:00', first.left).left, { plate: 'A', seq: 4, at: 17 * 3600 - 150 });
  assert.deepEqual(look(6, '17:00:30', first.left).more, [due(720 - 375 + 300)]); // farther than the memory says: it left earlier
  assert.deepEqual(look(2, '17:06:00', first.left).left, { plate: 'A', seq: 2, at: 17 * 3600 + 360 - 75 }); // a route's only bus on its next trip
  assert.deepEqual(look(3, '17:06:00', { ...first.left!, plate: 'B' }).left, { plate: 'A', seq: 3, at: 17 * 3600 + 360 - 150 });
  assert.equal(withUnseen(row({ more: [{ loc: 4, sec: 240, seat: null, plate: 'C', waiting: true }] }), 5, bus(3), day, '17:00:00').left, undefined); // one stands at the first stop: the next goes by it
  // The arrivals still have it one stop back: the same bus, and the farther place counts. Two stops back is another one.
  const behind = (locationNo1: number) => withUnseen(row({ locationNo1, predictTimeSec1: 60, plateNo1: 'A' }), 5, bus(4), day, '17:06:00', first.left);
  assert.deepEqual([behind(2).left, behind(3).left], [{ plate: 'A', seq: 4, at: 17 * 3600 - 150 }, undefined]);
});

test('a route without a headway in the timetable goes by the gaps on the road, however few', () => {
  assert.deepEqual(more({}, at(3, 11), { term: null }), [due(600 - 150 + 300)]);
  assert.deepEqual(more({}, at(3), { term: null }), []); // nothing to go by
});

test('buses at stop 1 are no departures: Seoul lists there the ones parked in the depot for hours', () => {
  assert.deepEqual(more({}, at(1, 1, 3)), more({}, at(3)));
  assert.deepEqual(more({}, at(1)), []); // none has left, and the first bus of the day is long past
});

test('a bus standing at the first stop is kept, and the next is due a headway after it', () => {
  const standing = { loc: 4, sec: 240, seat: null, plate: 'A', veh: '1', waiting: true };
  const arr = row({ more: [standing] });
  assert.deepEqual(withUnseen(arr, 5, at(9), day, '17:00:00').more, [standing, due(720 + 300)]);
  assert.deepEqual(arr.more, [standing]); // the feed's own row is left alone
});

test('nothing is due before the first bus of the day, after the last, or when the headway is long over', () => {
  assert.deepEqual(more({}, [], {}, '04:20:00'), [due(600 + 300)]); // the first bus leaves at 04:30
  assert.deepEqual(more({}, at(3), {}, '22:19:00'), []);
  assert.deepEqual(more({}, at(3), {}, '22:15:00'), [due(870)]); // 22:24, near enough to the 22:20
  assert.deepEqual(more({}, at(21), { term: 10 }), []); // left 25 min ago
  assert.deepEqual(more({}, at(3), { last: '0010', term: 30 }, '23:50:00'), [due(1950)]); // the last leaves after midnight
});

test('Daejeon names one bus a route: the one behind it comes from the positions', () => {
  const [b] = more({ routeId: DJ, locationNo1: 1, predictTimeSec1: 30, plateNo1: 'P23', staOrder: 24 }, at(23, 18, 12), {}, '17:00:00', 24)!;
  assert.deepEqual(b, { loc: 6, sec: 30 + 5 * 75, seat: null, plate: 'P18', last: false });
});

test('two slots taken: the third bus; one slot taken: there is no other on the road', () => {
  const two = { locationNo1: 1, predictTimeSec1: 30, plateNo1: 'P29', locationNo2: 2, predictTimeSec2: 100, plateNo2: 'P28' };
  assert.deepEqual(more(two, at(29, 28, 27, 20), {}, '17:00:00', 30)!.map(b => [b.loc, b.sec, b.plate]).slice(0, 1), [[10, 100 + 8 * 75, 'P20']]); // P27 may be P28, a stop behind in the other feed
  assert.equal(more({ locationNo1: 1, predictTimeSec1: 30, plateNo1: 'P29' }, at(29, 20), {}, '17:00:00', 30)!.some(b => b.plate === 'P20'), false);
});

test('회차대기: the bus before the turnaround, not the one just gone', () => {
  const buses = [{ ...at(56)[0], veh: '11' }, { ...at(53)[0], veh: '12' }];
  const got = more({ turning: true, veh1: '11', veh2: '12', last2: true }, buses, {}, '17:00:00', 57)!;
  assert.deepEqual(got[0], { loc: 4, sec: 4 * 75 + 60, seat: null, plate: 'P53', veh: '12', last: true });
  assert.equal(got.some(b => b.veh === '11'), false);
});

test('막차 near the first stop: seconds to the last bus, the feed\'s own time for the stop first', () => {
  const lastSec = (r: Partial<Arrival>, d: Partial<Service>, time: string, ord = 5) => withUnseen(row(r), ord, [], { ...day, ...d }, time).lastSec;
  assert.equal(lastSec({}, {}, '22:00:00'), 20 * 60 + 300);
  assert.equal(lastSec({ lastAt: 23 * 3600 }, {}, '22:00:00'), 3600);
  assert.equal(lastSec({}, { last: '0010' }, '23:50:00'), 20 * 60 + 300);
  assert.equal(lastSec({}, {}, '22:30:00'), undefined); // gone
  assert.equal(lastSec({}, { last: null }, '22:00:00'), undefined);
  assert.equal(lastSec({}, {}, '22:00:00', 40), undefined); // far on, the flagged bus shows up long before
});

test('isBlind: no bus to watch, and one may be left out', () => {
  assert.equal(isBlind(alert(), row(), 5), true);
  assert.equal(isBlind(alert(), row(), 13), true); // not on most routes, but on a 마을버스: how far apart the stops are comes with the answer
  assert.equal(isBlind(alert(), row(), 30), false); // it will be seen in time
  assert.equal(isBlind(alert(), row({ locationNo1: 9, predictTimeSec1: 700 }), 5), false);
  assert.equal(isBlind(alert(), row({ turning: true }), 57), true);
  const close = { locationNo1: 1, predictTimeSec1: 30 };
  assert.equal(isBlind(alert(), row(close), 30), false);
  assert.equal(isBlind(alert(), row({ ...close, locationNo2: 2, predictTimeSec2: 90 }), 30), true);
  assert.equal(isBlind(alert(), row({ ...close, routeId: DJ }), 30), true);
  // 막차 asks only where the last bus may show up under 20 minutes away
  assert.equal(isBlind(alert({ kind: 'last' }), row({ ...close, routeId: DJ }), 50), false);
  assert.equal(isBlind(alert({ kind: 'last' }), row(close), 5), true);
});

test('fillUnseen: asks for blind rows only, once a route, and adds the row of a route the feed left out', async () => {
  const asked: [number, number, boolean][] = [];
  const ask = async (id: number, ord: number, buses: boolean) => { asked.push([id, ord, buses]); return { buses: at(3), day }; };
  const a = alert({ alsoRoutes: [{ routeId: GG, routeName: '7770', staOrder: 6 }, { routeId: 100100022, routeName: '143', staOrder: 40 }] });
  const got = await fillUnseen([{ row: a, staOrder: 5 }, { row: alert({ id: 2, leadMin: 10 }), staOrder: 5 }], [row()], '17:00:00', ask);
  assert.deepEqual(asked, [[SEOUL, 5, true], [GG, 6, true]]);
  assert.deepEqual(got.map(r => [r.routeId, r.staOrder, r.more?.length]), [[SEOUL, 5, 1], [GG, 6, 1]]);
  assert.deepEqual(decide(alert({ leadMin: 10 }), got[0]), { notify: false, diff: 5 });
});

test('fillUnseen: 막차 alone needs no positions, with another alert on the route they are read', async () => {
  const asked: boolean[] = [];
  const ask = async (_: number, _ord: number, buses: boolean) => { asked.push(buses); return { buses: buses ? at(3) : [], day }; };
  const last = { row: alert({ id: 2, kind: 'last' }), staOrder: 5 }, walk = { row: alert(), staOrder: 5 };
  const [r] = await fillUnseen([last], [row()], '22:00:00', ask);
  assert.deepEqual([asked, r.lastSec, r.more], [[false], 1500, []]);
  const [both] = await fillUnseen([last, walk], [row()], '22:00:00', ask);
  assert.deepEqual([asked, both.lastSec, both.more?.length], [[false, true], 1500, 1]);
});

test('fillUnseen: what the last look knew of the route goes in, what this one knows comes out', async () => {
  const [r] = await fillUnseen([{ row: alert(), staOrder: 5 }], [row()], '17:06:00', async () => ({ buses: at(3), day }), { [SEOUL]: { plate: 'P3', seq: 3, at: 17 * 3600 - 150 } });
  assert.deepEqual([r.more, r.left], [[due(720 - 150 - 360 + 300)], { plate: 'P3', seq: 3, at: 17 * 3600 - 150 }]);
});

test('fillUnseen: a route that can\'t be read keeps its row', async () => {
  const rows = [row({ locationNo1: 1, predictTimeSec1: 20 })];
  assert.deepEqual(await fillUnseen([{ row: alert(), staOrder: 5 }], rows, '17:00:00', async () => null), rows);
});

test('fillUnseen: a route that passes the stop twice: the pass each alert is set on, once', async () => {
  const asked: number[] = [];
  const ask = async (_: number, ord: number) => { asked.push(ord); return { buses: at(2), day }; };
  const w = (ord: number, id = ord) => ({ row: alert({ id, staOrder: ord }), staOrder: ord });
  const got = await fillUnseen([w(8), w(3), w(3, 9)], [row({ staOrder: 3 }), row({ staOrder: 8 })], '17:00:00', ask);
  assert.deepEqual([asked, got.map(r => [r.staOrder, r.more?.length])], [[8, 3], [[3, 1], [8, 1]]]);
});
