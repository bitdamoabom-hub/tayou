import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busSpot, follow, pace, roadNames, roadStops, roadX, rowAt, stopLines, type Track } from '../lib/bus-sign.ts';
import type { BusPos } from '../lib/bus-position.ts';

const bus = (seq: number, at: boolean, frac?: number): BusPos => ({ plate: 'A', seq, at, seats: null, crowd: null, low: false, frac });
const MINE = 10, PER = 100;
const read = (prev: Track[], b: BusPos, now: number) => follow(prev, [b], now, PER, MINE);

test('a bus moves on between readings, but never past a stop the feed has not reported', () => {
  const [t] = read([], bus(7, false, 0.2), 0);
  assert.equal(rowAt(t, 0, PER, MINE), 7.2);
  assert.equal(rowAt(t, 30_000, PER, MINE), 7.5);
  assert.equal(rowAt(t, 600_000, PER, MINE), 7.9);
});

test('it stands at a stop first, and stays at mine until the feed says it left', () => {
  assert.equal(rowAt(read([], bus(8, true), 0)[0], 10_000, PER, MINE), 8);
  assert.equal(rowAt(read([], bus(8, true), 0)[0], 35_000, PER, MINE), 8.2);
  assert.equal(rowAt(read([], bus(MINE, true), 0)[0], 300_000, PER, MINE), MINE);
});

test('the next reading never slides it back within a stretch; a new stop moves it on', () => {
  const a = read([], bus(7, false, 0.2), 0), b = read(a, bus(7, false, 0.3), 40_000);
  assert.ok(Math.abs(rowAt(b[0], 40_000, PER, MINE) - 7.6) < 1e-9);
  assert.equal(rowAt(read(b, bus(8, true), 60_000)[0], 60_000, PER, MINE), 8);
});

test('진입 · 도착 · 출발 are three places', () => {
  assert.deepEqual(busSpot(9.9, MINE), { rel: -0.25, state: '진입' });
  assert.deepEqual(busSpot(10, MINE), { rel: 0, state: '도착' });
  assert.equal(busSpot(10.3, MINE).state, '출발');
  assert.equal(busSpot(8.5, MINE).state, null);
});

test('the road: 4 to 10 stops, mine at the same place, farther = more to the left', () => {
  assert.deepEqual([roadStops(null), roadStops(-1.2), roadStops(-6.3), roadStops(-30)], [4, 4, 7, 10]);
  assert.equal(roadX(0, 4), roadX(0, 10));
  assert.ok(roadX(-4, 4) > 0 && roadX(-4, 4) < roadX(-1, 4) && roadX(1, 4) < 100);
});

test('names: all of a short road, some of a long one, never mine', () => {
  const stops = Array.from({ length: 14 }, (_, i) => ({ seq: i + 1, id: String(i), name: `n${i + 1}`, x: 0, y: 0 }));
  assert.deepEqual(roadNames(stops, MINE, 4).map(s => s.name), ['n6', 'n7', 'n8', 'n9', null]);
  assert.equal(roadNames(stops, MINE, 10).filter(s => s.name).length, 2);
  assert.ok(roadNames(stops, MINE, 10).every(s => s.rel !== 0));
});

test('stopLines and pace', () => {
  assert.deepEqual(stopLines('강남역12번출구'), ['강남역', '12번출구']);
  assert.deepEqual(stopLines('고속터미널.신반포역 중앙버스전용차로'), ['고속터미널']);
  assert.deepEqual(stopLines('논현역'), ['논현역']);
  assert.deepEqual(stopLines('숭례문교차로'), ['숭례문', '교차로']);
  assert.deepEqual([pace(300, 3), pace(5, 3), pace(null, 3), pace(60, 0)], [100, 40, 90, 90]);
});
