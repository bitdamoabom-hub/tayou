import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackCells, busRow, subwayRow, liveTrains } from '../lib/widget-card.ts';
import type { Arrival } from '../lib/alert-logic.ts';
import type { RouteStop } from '../lib/bus-position.ts';
import type { SubwayTrain } from '../lib/subway.ts';

const now = new Date('2026-11-24T08:05:00+09:00');
const arr = (over: Partial<Arrival>): Arrival => ({
  routeId: 7, routeName: '7016', routeDestName: '종점', staOrder: 12,
  locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, ...over,
});
const stops: RouteStop[] = [{ seq: 9, id: 's9', name: '○○', x: 0, y: 0 }];
const bpick = { region: 'seoul', id: '1234', routeId: 7, place: '집 앞', walkMin: 3 };

test('trackCells: full form up to 4 away, shortened beyond, null empty', () => {
  assert.deepEqual(trackCells(0), ['bus']);
  assert.deepEqual(trackCells(1), ['bus', 'mine']);
  assert.deepEqual(trackCells(3), ['bus', 'stop', 'stop', 'mine']);
  assert.deepEqual(trackCells(4), ['bus', 'stop', 'stop', 'stop', 'mine']);
  assert.deepEqual(trackCells(5), ['bus', 'gap', 'stop', 'stop', 'mine']);
  assert.deepEqual(trackCells(8), ['bus', 'gap', 'stop', 'stop', 'mine']);
  assert.deepEqual(trackCells(null), []);
});

test('busRow: times, position, leave time, url', () => {
  const r = busRow([arr({ predictTimeSec1: 420, locationNo1: 3, predictTimeSec2: 900 })], stops, bpick, now)!;
  assert.deepEqual(r.times, ['08:12', '08:20']);
  assert.equal(r.title, '7016');
  assert.equal(r.position.nowName, '○○');
  assert.equal(r.position.stopsAway, 3);
  assert.equal(r.leaveAt, '08:09');
  assert.equal(r.url, '/buses?stop=seoul:1234');
});

test('busRow: null without info or without the route', () => {
  assert.equal(busRow([arr({})], stops, bpick, now), null);
  assert.equal(busRow([arr({ routeId: 8, predictTimeSec1: 60, locationNo1: 1 })], stops, bpick, now), null);
});

const train = (over: Partial<SubwayTrain>): SubwayTrain => ({
  no: '1', dest: '당고개', kind: '일반', last: false, rawSec: 240, stops: 2, arriving: false,
  status: '2정거장 전 · 이수', now: '이수', at: now.getTime(), ...over,
});

test('subwayRow: stopsAway and nowName', () => {
  const r = subwayRow([train({}), train({ rawSec: 600 })], { name: '사당', lineId: '1004', updn: '상행', place: '출근', walkMin: 2 }, now)!;
  assert.equal(r.position.stopsAway, 2);
  assert.equal(r.position.nowName, '이수');
  assert.deepEqual(r.times, ['08:09', '08:15']);
  assert.equal(r.leaveAt, '08:07');
  assert.equal(r.url, `/subway?station=${encodeURIComponent('사당')}`);
  assert.equal(subwayRow([], { name: '사당', lineId: '1004', updn: '상행', place: '', walkMin: null }, now), null);
});

test('busRow without a route: the ★ route, else the soonest bus at the stop', () => {
  const list = [arr({ routeId: 7, routeName: '7016', predictTimeSec1: 600, locationNo1: 5 }), arr({ routeId: 8, routeName: '8100', predictTimeSec1: 120, locationNo1: 1 })];
  const any = { ...bpick, routeId: null };
  assert.equal(busRow(list, stops, any, now)!.title, '8100');
  assert.equal(busRow(list, stops, { ...any, pinned: 7 }, now)!.title, '7016');
  assert.equal(busRow([arr({})], stops, any, now), null);
});

test('liveTrains: one direction, or the direction of the soonest train; stale trains dropped', () => {
  const t = (sec: number, at = now.getTime()) => train({ rawSec: sec, at });
  const dirs = [{ updn: '상행', heading: '서울', trains: [t(600)] }, { updn: '하행', heading: '인천', trains: [t(120), t(-500)] }];
  assert.equal(liveTrains(dirs, '상행', now)!.place, '서울');
  assert.equal(liveTrains(dirs, '', now)!.place, '인천');
  assert.equal(liveTrains(dirs, '', now)!.trains.length, 1);
  assert.equal(liveTrains(dirs, '없음', now), null);
});

test('a leave time already past is dropped (the first bus is gone on foot)', () => {
  // 2 min away, 3 min walk: "08:04에 나가세요" at 08:05 would be wrong
  assert.equal(busRow([arr({ predictTimeSec1: 120, locationNo1: 1 })], stops, bpick, now)!.leaveAt, null);
  assert.equal(busRow([arr({ predictTimeSec1: 180, locationNo1: 1 })], stops, bpick, now)!.leaveAt, '08:05'); // leave now
  assert.equal(subwayRow([train({ rawSec: 60 })], { name: '사당', lineId: '1004', updn: '상행', place: '', walkMin: 2 }, now)!.leaveAt, null);
});
