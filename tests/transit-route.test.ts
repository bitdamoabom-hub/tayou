// 길찾기 2단계: 배차 기반 RAPTOR와 결과 고르기 (lib/transit-route.ts). 가짜 노선망: 위도 37.5 위 일직선 정류장, 0.01°(약 885 m) 간격.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNet, type TransitFile } from '../lib/transit-graph.ts';
import { addBus, pickWays, raptor, sameLegRoutes, tripTiming, XFER_SLACK_SEC } from '../lib/transit-route.ts';
import { walkSec } from '../lib/direct-route.ts';
import { distM } from '../lib/geo.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Journey } from '../lib/transit-route.ts';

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

test('a faster change shows even when only 2 min faster (no 5 min rule since 11-29)', () => {
  const n = net([{ id: 'A', stops: range(0, 9), perStop: 100, term: 10 }, { id: 'B', stops: range(0, 5), perStop: 100, term: 2 },
    { id: 'C', stops: range(5, 9), perStop: 100, term: 2 }]);
  const js = raptor(n, at(0), at(9), NOON);
  assert.deepEqual(js.map(j => [j.rides, j.arrive]), [[1, 300 + 900], [2, 60 + 500 + XFER_SLACK_SEC + 60 + 400]]); // 2 min faster only
  assert.deepEqual(pickWays(js).map(j => j.rides), [2]);
});

test('one transfer when nothing goes straight', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(5, 9), perStop: 120, term: 8 }]);
  const [j] = pickWays(raptor(n, at(0), at(9), NOON));
  assert.equal(j.rides, 2);
  assert.equal(j.legs[0].off, j.legs[1].board);
  assert.equal(n.stops[j.legs[0].off].bus!.id, '5');
  assert.equal(j.arrive, 300 + 500 + XFER_SLACK_SEC + 240 + 480);
  assert.equal(j.walkIn, 0);
});

test('walk transfer within 250 m', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: [10, 6, 7, 8, 9], perStop: 100, term: 10 }]);
  const [j] = pickWays(raptor(n, at(0), at(9), NOON));
  const walk = walkSec(distM(n.stops[5], n.stops[10]));
  assert.equal(j.legs[0].walkAfter, walk);
  assert.equal(n.stops[j.legs[1].board].bus!.id, '10');
  assert.equal(j.arrive, 300 + 500 + walk + XFER_SLACK_SEC + 300 + 400);
});

test('two transfers, never three', () => {
  const three = net([{ id: 'A', stops: range(0, 3), perStop: 100, term: 4 }, { id: 'B', stops: range(3, 6), perStop: 100, term: 4 },
    { id: 'C', stops: range(6, 9), perStop: 100, term: 4 }]);
  assert.deepEqual(pickWays(raptor(three, at(0), at(9), NOON)).map(j => j.rides), [3]);
  const four = net([{ id: 'A', stops: range(0, 2), perStop: 100, term: 4 }, { id: 'B', stops: range(2, 4), perStop: 100, term: 4 },
    { id: 'C', stops: range(4, 6), perStop: 100, term: 4 }, { id: 'D', stops: range(6, 9), perStop: 100, term: 4 }]);
  assert.deepEqual(raptor(four, at(0), at(9), NOON), []);
});

test('service window: a night bus only at night, across midnight', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'N', stops: range(5, 9), perStop: 100, term: 30, first: '2330', last: '0400' }]);
  assert.deepEqual(pickWays(raptor(n, at(0), at(9), NOON)), []);
  assert.equal(pickWays(raptor(n, at(0), at(9), 30)).length, 1);
  assert.equal(pickWays(raptor(n, at(0), at(9), 23 * 60 + 45)).length, 1);
});

test('no transfer when walking', () => {
  const n = net([{ id: 'A', stops: [0, 1], perStop: 60, term: 2 }, { id: 'B', stops: [1, 2], perStop: 60, term: 2 }]);
  const to = { lng: LNG(0) + 0.0034, lat: 37.5 }; // ~300 m
  const js = raptor(n, at(0), to, NOON);
  assert.equal(js[0].rides, 0);
  assert.equal(js[0].arrive, walkSec(distM(at(0), to)));
  assert.deepEqual(pickWays(js), []);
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

// '12': ~480 m east of '5' (= destination). '13': 30 m from '5'. Bus A 0→5 then a ~480 m walk; bus B 13→12 every 12 min goes in.
const inNet = (b: Partial<R> = {}) => netWith([['12', Math.round((LNG(5) + 0.0054) * 1e5), 3750000, 2], ['13', Math.round(LNG(5) * 1e5), 3750027, 2]],
  [{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: [13, 12], perStop: 60, term: 12, ...b }]);
const inner = { lng: LNG(5) + 0.0054, lat: 37.5 };

test('addBus: the fastest way, then a bus from where I get off when the last walk is long (적게 걷기, 11-29)', () => {
  const n = inNet();
  const [fast] = raptor(n, at(0), inner, NOON);
  assert.equal(fast.rides, 1); // walking in beats waiting for B
  const j = addBus(n, fast, inner, NOON)!;
  assert.deepEqual(j.legs.map(l => n.routes[l.route].id), ['A', 'B']);
  assert.equal(j.legs[0].off, fast.legs[0].off); // the fast way unchanged up to there
  const change = walkSec(distM(n.stops[j.legs[0].off], n.stops[j.legs[1].board]));
  assert.equal(j.legs[0].walkAfter, change);
  assert.equal(j.arrive, 300 + 500 + change + XFER_SLACK_SEC + 360 + 60 + j.legs[1].walkAfter);
  assert.equal(j.walk, change + j.legs[1].walkAfter);
  assert.ok(j.walk < fast.walk);
});

test('addBus: none for a short last walk, a tour bus, or a bus not running now', () => {
  const [short] = raptor(inNet(), at(0), at(5), NOON);
  assert.equal(addBus(inNet(), short, at(5), NOON), null);
  const tour = inNet({ id: 'TOUR02' });
  assert.equal(addBus(tour, raptor(tour, at(0), inner, NOON)[0], inner, NOON), null);
  const night = inNet({ first: '2330', last: '0400' });
  assert.equal(addBus(night, raptor(night, at(0), inner, NOON)[0], inner, NOON), null);
});

test('walk counts every walk: in, changes and the end', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(5, 9), perStop: 120, term: 8 }]);
  const a = raptor(n, at(0), at(9), NOON).find(j => j.rides === 2)!;
  assert.equal(a.walk, a.walkIn + a.legs.reduce((s, l) => s + l.walkAfter, 0));
});

const J = (rides: number, arrive: number, walk: number, key = `${rides}-${arrive}-${walk}`): Journey =>
  ({ rides, arrive, walk, walkIn: 0, legs: Array.from({ length: rides }, (_, i) => ({ route: i, board: key.length + i, off: 0, boardPos: 0, offPos: 1, walkAfter: 0 })) });

test('pickWays: the same way twice is one', () => {
  const a = J(2, 1800, 300, 'x');
  assert.equal(pickWays([a], [{ ...a }]).length, 1);
});
test('pickWays: worse on every count is dropped; better on one count stays', () => {
  const fast = J(2, 1800, 600, 'a'), lessWalk = J(3, 2100, 200, 'bb'), worse = J(3, 2200, 700, 'ccc');
  assert.deepEqual(pickWays([fast, worse, lessWalk]).map(j => j.arrive), [1800, 2100]);
});
test('pickWays: one-ride and walking ways compete but are not returned', () => {
  const walkOnly = J(0, 1500, 1500, ''), one = J(1, 1600, 400, 'o'), two = J(2, 1700, 500, 'tt');
  assert.deepEqual(pickWays([walkOnly, one, two]), []); // two is worse than one on every count
});
test('pickWays: slow trips dropped against walking, but an added bus shows however slow', () => {
  assert.deepEqual(pickWays([J(0, 1200, 1200, ''), J(2, 2200, 100, 'zz')]), []); // 1000 s slower > max(900, 360)
  assert.deepEqual(pickWays([J(1, 1200, 600, 'o')], [J(2, 3600, 300, 'yy')]).map(j => j.arrive), [3600]);
});
test('pickWays: an added bus shows only when it walks less than every fastest way', () => {
  assert.deepEqual(pickWays([J(1, 1200, 600, 'o'), J(3, 1800, 420, 'ttt')], [J(2, 3600, 480, 'yy')]).map(j => j.arrive), [1800]);
});
test('pickWays: empty in, empty out; at most five, by arrive', () => {
  assert.deepEqual(pickWays([]), []);
  const many = Array.from({ length: 8 }, (_, i) => J(2 + (i % 2), 1800 + i * 60, 900 - i * 100, 'k'.repeat(i + 1)));
  const out = pickWays(many);
  assert.equal(out.length, 5);
  assert.deepEqual(out.map(j => j.arrive), [...out.map(j => j.arrive)].sort((a, b) => a - b));
});
