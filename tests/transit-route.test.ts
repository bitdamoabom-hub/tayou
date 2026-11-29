// 길찾기 2단계: 배차 기반 RAPTOR와 결과 고르기 (lib/transit-route.ts). 가짜 노선망: 위도 37.5 위 일직선 정류장, 0.01°(약 885 m) 간격.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNet, type TransitFile } from '../lib/transit-graph.ts';
import { LESS_WALK, pickJourneys, raptor, sameLegRoutes, tripTiming, XFER_SLACK_SEC } from '../lib/transit-route.ts';
import { walkSec } from '../lib/direct-route.ts';
import { distM } from '../lib/geo.ts';
import type { Graph } from '../lib/subway-graph.ts';

const noSubway = { stations: {}, next: {}, express: [], posUpdn: {} } as Graph;
const LNG = (i: number) => 127 + i * 0.01;
// stops '0'..'9' on the line; '10' is 200 m north of '5'; '11' is far away
const STOPS: TransitFile['stops'] = [...Array.from({ length: 10 }, (_, i) => [String(i), Math.round(LNG(i) * 1e5), 3750000, 2] as TransitFile['stops'][number]),
  ['10', Math.round(LNG(5) * 1e5), 3750180, 2], ['11', 12800000, 3800000, 2]];
type R = { id: string; stops: number[]; perStop: number; term: number; first?: string; last?: string };
const net = (routes: R[]) => buildNet({ built: '', stops: STOPS, subway: {}, routes: routes.map(r =>
  [r.id, r.id, '3', 1, r.term, r.first ?? null, r.last ?? null, r.stops, r.stops.map((_, i) => i * r.perStop)]) }, noSubway, { run: {}, dwell: {} });
const netWith = (extra: TransitFile['stops'], routes: R[]) => buildNet({ built: '', stops: [...STOPS, ...extra], subway: {}, routes: routes.map(r =>
  [r.id, r.id, '3', 1, r.term, r.first ?? null, r.last ?? null, r.stops, r.stops.map((_, i) => i * r.perStop)]) }, noSubway, { run: {}, dwell: {} });
const at = (i: number) => ({ lng: LNG(i), lat: 37.5 });
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const NOON = 12 * 60;

test('direct beats a transfer that is not 5 min faster', () => {
  const n = net([{ id: 'A', stops: range(0, 9), perStop: 100, term: 10 }, { id: 'B', stops: range(0, 5), perStop: 100, term: 2 },
    { id: 'C', stops: range(5, 9), perStop: 100, term: 2 }]);
  const js = raptor(n, at(0), at(9), NOON);
  assert.deepEqual(js.map(j => [j.rides, j.arrive]), [[1, 300 + 900], [2, 60 + 500 + XFER_SLACK_SEC + 60 + 400]]); // 2 min faster only
  assert.deepEqual(pickJourneys(js), []);
});

test('one transfer when nothing goes straight', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(5, 9), perStop: 120, term: 8 }]);
  const [j] = pickJourneys(raptor(n, at(0), at(9), NOON));
  assert.equal(j.rides, 2);
  assert.equal(j.legs[0].off, j.legs[1].board);
  assert.equal(n.stops[j.legs[0].off].bus!.id, '5');
  assert.equal(j.arrive, 300 + 500 + XFER_SLACK_SEC + 240 + 480);
  assert.equal(j.walkIn, 0);
});

test('walk transfer within 250 m', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: [10, 6, 7, 8, 9], perStop: 100, term: 10 }]);
  const [j] = pickJourneys(raptor(n, at(0), at(9), NOON));
  const walk = walkSec(distM(n.stops[5], n.stops[10]));
  assert.equal(j.legs[0].walkAfter, walk);
  assert.equal(n.stops[j.legs[1].board].bus!.id, '10');
  assert.equal(j.arrive, 300 + 500 + walk + XFER_SLACK_SEC + 300 + 400);
});

test('two transfers, never three', () => {
  const three = net([{ id: 'A', stops: range(0, 3), perStop: 100, term: 4 }, { id: 'B', stops: range(3, 6), perStop: 100, term: 4 },
    { id: 'C', stops: range(6, 9), perStop: 100, term: 4 }]);
  assert.deepEqual(pickJourneys(raptor(three, at(0), at(9), NOON)).map(j => j.rides), [3]);
  const four = net([{ id: 'A', stops: range(0, 2), perStop: 100, term: 4 }, { id: 'B', stops: range(2, 4), perStop: 100, term: 4 },
    { id: 'C', stops: range(4, 6), perStop: 100, term: 4 }, { id: 'D', stops: range(6, 9), perStop: 100, term: 4 }]);
  assert.deepEqual(raptor(four, at(0), at(9), NOON), []);
});

test('service window: a night bus only at night, across midnight', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'N', stops: range(5, 9), perStop: 100, term: 30, first: '2330', last: '0400' }]);
  assert.deepEqual(pickJourneys(raptor(n, at(0), at(9), NOON)), []);
  assert.equal(pickJourneys(raptor(n, at(0), at(9), 30)).length, 1);
  assert.equal(pickJourneys(raptor(n, at(0), at(9), 23 * 60 + 45)).length, 1);
});

test('no transfer when walking', () => {
  const n = net([{ id: 'A', stops: [0, 1], perStop: 60, term: 2 }, { id: 'B', stops: [1, 2], perStop: 60, term: 2 }]);
  const to = { lng: LNG(0) + 0.0034, lat: 37.5 }; // ~300 m
  const js = raptor(n, at(0), to, NOON);
  assert.equal(js[0].rides, 0);
  assert.equal(js[0].arrive, walkSec(distM(at(0), to)));
  assert.deepEqual(pickJourneys(js), []);
});

test('outside coverage: no stop near the start, no error', () => {
  const n = net([{ id: 'A', stops: range(0, 9), perStop: 100, term: 10 }]);
  assert.deepEqual(raptor(n, { lng: 126.6, lat: 37.4 }, at(9), NOON), []);
});

test('sameLegRoutes: every running route between the same two stops in the same order', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(1, 6), perStop: 90, term: 10 },
    { id: 'C', stops: [6, 5, 4, 3, 2, 1], perStop: 100, term: 10 }, { id: 'N', stops: range(2, 4), perStop: 100, term: 30, first: '2330', last: '0400' }]);
  const leg = { route: 0, board: 2, off: 4, boardPos: 2, offPos: 4, walkAfter: 0 };
  assert.deepEqual(sameLegRoutes(n, leg, NOON).map(r => n.routes[r].id).sort(), ['A', 'B']);
});

test('tripTiming: live arrivals where they reach, else half a headway', () => {
  const legs = [{ ride: 600, headway: 600, walkAfter: 120 }, { ride: 300, headway: 480, walkAfter: 60 }];
  // first: the bus at 120 s leaves before I get there (300 s walk), the one at 900 s is mine; second: nothing live
  assert.deepEqual(tripTiming(300, legs, [[120, 900], null]), { total: 900 + 600 + 120 + XFER_SLACK_SEC + 240 + 300 + 60, first: 900, estimated: true });
  const ready = 900 + 600 + 120 + XFER_SLACK_SEC;
  assert.deepEqual(tripTiming(300, legs, [[120, 900], [ready - 100, ready + 200]]), { total: ready + 200 + 300 + 60, first: 900, estimated: false });
  assert.deepEqual(tripTiming(300, legs, [null, null]), { total: 300 + 300 + 600 + 120 + XFER_SLACK_SEC + 240 + 300 + 60, first: null, estimated: true });
});

// '12': ~480 m east of '5' (= destination; inside the 500 m stop radius). '13': 30 m from '5'. Bus A 0→5, bus B 13→12 every 12 min:
// FAST: walking ~460 s beats 30 m + 60 slack + 360 wait + 60 ride; LESS_WALK: 80 m past 400 m ×3 makes the walk ~610 → bus.
test('LESS_WALK takes a bus for a long last walk that FAST walks', () => {
  const n = netWith([['12', Math.round((LNG(5) + 0.0054) * 1e5), 3750000, 2], ['13', Math.round(LNG(5) * 1e5), 3750027, 2]],
    [{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: [13, 12], perStop: 60, term: 12 }]);
  const dest = { lng: LNG(5) + 0.0054, lat: 37.5 };
  const fast = raptor(n, at(0), dest, NOON);
  assert.deepEqual(fast.map(j => j.rides), [1]); // walks ~480 m at the end
  const less = raptor(n, at(0), dest, NOON, LESS_WALK);
  const two = less.find(j => j.rides === 2)!;
  assert.equal(n.routes[two.legs[1].route].id, 'B');
  assert.ok(two.walk < fast[0].walk);
  assert.equal(two.arrive, two.walkIn + 300 + 500 + two.legs[0].walkAfter + XFER_SLACK_SEC + 360 + 60 + two.legs[1].walkAfter);
});

test('arrive and walk are real seconds, not the penalised ones', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(5, 9), perStop: 120, term: 8 }]);
  const a = raptor(n, at(0), at(9), NOON).find(j => j.rides === 2)!;
  const b = raptor(n, at(0), at(9), NOON, LESS_WALK).find(j => j.rides === 2)!;
  assert.equal(b.arrive, a.arrive);
  assert.equal(a.walk, a.walkIn + a.legs.reduce((s, l) => s + l.walkAfter, 0));
});
