import test from 'node:test';
import assert from 'node:assert/strict';
import { busesJustLeft, JUST_LEFT_MS } from '../lib/just-left.ts';
import type { Arrival } from '../lib/alert-logic.ts';

const arr = (routeId: number, plate: string | null, loc: number | null, sec: number | null): Arrival => ({
  routeId, routeName: String(routeId), routeDestName: '', staOrder: 10, locationNo1: loc, predictTimeSec1: sec, remainSeatCnt1: null, plateNo1: plate,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null,
});
const T = 1_000_000;

test('busesJustLeft: a bus at the door last poll that is no longer first this poll is kept', () => {
  const prev = [arr(143, '서울1111', 0, 20), arr(401, '서울2222', 5, 600)];
  const next = [arr(143, '서울3333', 6, 700), arr(401, '서울2222', 4, 500)];
  assert.deepEqual(busesJustLeft([], prev, T - 30_000, next, T).map(x => x.a.plateNo1), ['서울1111']);
  assert.deepEqual(busesJustLeft([], prev, T - 30_000, [arr(401, '서울2222', 4, 500)], T).map(x => x.a.plateNo1), ['서울1111']); // route gone from the list
});

test('busesJustLeft: the same plate still first, a far bus, or a bus without a plate is not kept', () => {
  assert.equal(busesJustLeft([], [arr(143, 'A', 1, 50)], T - 30_000, [arr(143, 'A', 0, 10)], T).length, 0);
  assert.equal(busesJustLeft([], [arr(143, 'A', 3, 300)], T - 30_000, [arr(143, 'B', 6, 700)], T).length, 0);
  assert.equal(busesJustLeft([], [arr(143, null, 0, 10)], T - 30_000, [arr(143, null, 5, 600)], T).length, 0); // the server could only guess which bus
});

test('busesJustLeft: an old previous poll (page was hidden) says nothing; kept buses go after JUST_LEFT_MS or when they come back', () => {
  const prev = [arr(143, 'A', 0, 10)], next = [arr(143, 'B', 6, 700)];
  assert.equal(busesJustLeft([], prev, T - 5 * 60_000, next, T).length, 0);
  const kept = busesJustLeft([], prev, T - 30_000, next, T);
  assert.equal(busesJustLeft(kept, next, T, next, T + JUST_LEFT_MS - 1).length, 1);
  assert.equal(busesJustLeft(kept, next, T, next, T + JUST_LEFT_MS + 1).length, 0);
  assert.equal(busesJustLeft(kept, next, T, [arr(143, 'A', 0, 5)], T + 30_000).length, 0); // the feed flickered: it's coming after all
});

test('busesJustLeft: a second bus of the same route leaving replaces the first', () => {
  const kept = busesJustLeft([], [arr(143, 'A', 0, 10)], T - 30_000, [arr(143, 'B', 0, 30)], T);
  const again = busesJustLeft(kept, [arr(143, 'B', 0, 30)], T, [arr(143, 'C', 8, 900)], T + 30_000);
  assert.deepEqual(again.map(x => x.a.plateNo1), ['B']);
});
