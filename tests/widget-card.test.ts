import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackCells, busRow, subwayRow } from '../lib/widget-card.ts';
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
