// 길찾기: 카드 순서 (lib/trip-options.ts) — 바로 가는 노선과 갈아타기를 한 줄로, 빨리 도착하는 순.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankOptions, tagOptions, type TripOption } from '../lib/trip-options.ts';
import type { DirectOption } from '../lib/direct-route.ts';
import type { Trip } from '../lib/transit-trips.ts';

const board = { kind: 'bus' as const, region: 'seoul' as const, stationId: '1', stationName: 'a', routeId: '100', routeName: '100' };
const opt = (key: string, ride: number): DirectOption => ({ key, board, off: { name: 'b', lng: 0, lat: 0 }, walkIn: 60, ride, walkOut: 60, stops: 3,
  path: [[0, 0], [0, 0.01]], routes: [{ routeId: '100', routeName: '100' }] });
const trip = (key: string, ride: number): Trip => ({ key, walkIn: 60, legs: [{ board, off: { name: 'c', lng: 0, lat: 0 }, ride, stops: 4, headway: 600, walkAfter: 60,
  path: [[0, 0], [0, 0.01]], routes: [{ routeId: '100', routeName: '100' }] }] });

test('rank: first catchable comes first', () => {
  const a = opt('a', 600), b = opt('b', 600);
  const secs = new Map<object, number[]>([[a, [180]], [b, [480]]]);
  const got = rankOptions([b, a], [], x => secs.get(x) ?? null);
  assert.deepEqual(got.map(o => o.key), ['a', 'b']);
  assert.equal(got[0].first, 180);
  assert.equal(got[0].total, 180 + 600 + 60);
});

test('rank: no live arrivals still ranks', () => {
  const got = rankOptions([opt('slow', 1200), opt('fast', 300)], [], () => null);
  assert.deepEqual(got.map(o => o.key), ['fast', 'slow']);
  assert.equal(got[0].first, null);
  assert.equal(got[0].total, null);
});

test('rank: trips sort with direct', () => {
  const d = opt('d', 1500 - 120 - 300), t = trip('t', 1000);
  const secs = new Map<object, number[]>([[d, [300]], [t.legs[0], [120]]]);
  const got = rankOptions([d], [t], x => secs.get(x) ?? null);
  assert.deepEqual(got.map(o => [o.key, o.kind]), [['t', 'trip'], ['d', 'direct']]);
  assert.equal(got[0].first, 120);
});

test('tagOptions: fastest and least walking; ties go to the faster card', () => {
  const o = (key: string, total: number, walk: number) => ({ key, total, walk, tags: [] }) as unknown as TripOption;
  const out = tagOptions([o('a', 1800, 600), o('b', 2000, 200), o('c', 2100, 700)]);
  assert.deepEqual(out.map(x => [x.key, x.tags]), [['a', ['fast']], ['b', ['walk']], ['c', []]]);
  const tie = tagOptions([o('a', 1800, 300), o('b', 1900, 300)]);
  assert.deepEqual(tie.map(x => x.tags), [['fast', 'walk'], []]);
});
test('tagOptions: one card, no tags', () => {
  assert.deepEqual(tagOptions([{ key: 'a', total: 1, walk: 1, tags: [] } as unknown as TripOption])[0].tags, []);
});
test('rankOptions: walk is every walk of the card, and the cards are tagged', () => {
  const out = rankOptions([opt('d', 600)], [trip('t', 300)], () => null);
  assert.deepEqual(out.map(x => [x.key, x.walk]), [['t', 120], ['d', 120]]);
  assert.deepEqual(out.map(x => x.tags), [['fast', 'walk'], []]);
});
