// 길찾기: 카드 순서 (lib/trip-options.ts) — 바로 가는 노선과 갈아타기를 한 줄로, 빨리 도착하는 순.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departBaseMs, estimateFareKrw, filterTripOptions, parseAtMinute, rankOptions, tagOptions, tripPhase, tripPollUrls, worthRiding, type TripOption } from '../lib/trip-options.ts';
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

test('tripPollUrls: polls all boarding stops on the list, only the focused way when one is opened', () => {
  const b2 = { ...board, stationId: '2' };
  const b3 = { ...board, stationId: '3' };
  const d1 = opt('d1', 600);
  const d2: DirectOption = { ...opt('d2', 600), board: b2 };
  const tr: Trip = { key: 't1', walkIn: 60, legs: [
    { ...trip('t1', 300).legs[0], board: b2 },
    { ...trip('t1', 300).legs[0], board: b3 },
  ] };
  assert.deepEqual(tripPollUrls([d1, d2], [tr], null), [
    '/api/stations/seoul/1/arrivals',
    '/api/stations/seoul/2/arrivals',
    '/api/stations/seoul/3/arrivals',
  ]);
  assert.deepEqual(tripPollUrls([d1, d2], [tr], 'd1'), ['/api/stations/seoul/1/arrivals']);
  assert.deepEqual(tripPollUrls([d1, d2], [tr], 't1'), [
    '/api/stations/seoul/2/arrivals',
    '/api/stations/seoul/3/arrivals',
  ]);
  assert.deepEqual(tripPollUrls([d1, d2], [tr], 'unknown').length, 3);
});

test('parseAtMinute and departBaseMs: KST HH:MM parsing and clock base', () => {
  assert.equal(parseAtMinute('00:00'), 0);
  assert.equal(parseAtMinute('08:30'), 510);
  assert.equal(parseAtMinute('23:59'), 1439);
  for (const bad of [null, '', '8:30', '24:00', '12:60', 'ab:cd']) assert.equal(parseAtMinute(bad), null);
  const now = Date.UTC(2026, 10, 30, 0, 0); // 2026-11-30 09:00 KST
  assert.equal(departBaseMs(null, now), now);
  assert.equal(departBaseMs('08:30', now), Date.UTC(2026, 10, 29, 23, 30)); // 2026-11-30 08:30 KST
});

test('filterTripOptions: filters by subway-only / bus-only and puts least-walking first in accessible mode', () => {
  const subOpt = rankOptions([{
    ...opt('s', 600),
    board: { kind: 'subway', name: '서울역', lineId: '1004', updn: '하행', heading: '숙대입구' },
    walkIn: 300, walkOut: 300,
  } as DirectOption], [], () => null)[0];
  const busOpt = rankOptions([{ ...opt('b', 700), walkIn: 60, walkOut: 60 } as DirectOption], [], () => null)[0];
  const mixed = rankOptions([], [{
    key: 'm', walkIn: 120, legs: [
      { ...trip('m', 300).legs[0], board },
      { ...trip('m', 300).legs[0], board: { kind: 'subway', name: '사당', lineId: '1002', updn: '내선', heading: '방배' } },
    ],
  } as Trip], () => null)[0];

  assert.deepEqual(filterTripOptions([subOpt, busOpt, mixed], 'all').map(x => x.key), ['s', 'b', 'm']);
  assert.deepEqual(filterTripOptions([subOpt, busOpt, mixed], 'subway').map(x => x.key), ['s']);
  assert.deepEqual(filterTripOptions([subOpt, busOpt, mixed], 'bus').map(x => x.key), ['b']);
  // Accessible mode promotes least-walking option (busOpt: 120s walk < mixed: 240s < subOpt: 600s)
  assert.deepEqual(filterTripOptions([subOpt, mixed, busOpt], 'all', true).map(x => x.key), ['b', 'm', 's']);
});

test('estimateFareKrw: base fares, red express bus, distance surcharge and Shinbundang add-on', () => {
  const shortBus = rankOptions([opt('b', 300)], [], () => null)[0];
  assert.equal(estimateFareKrw(shortBus), 1500);

  const redBus = rankOptions([{ ...opt('m', 600), board: { ...board, routeName: 'M5107' } } as DirectOption], [], () => null)[0];
  assert.equal(estimateFareKrw(redBus), 3000);

  // ~16.7 km subway ride (0.15 deg lat ≈ 16.7 km → over10 ≈ 6.7 km → +200)
  const longSub = rankOptions([{
    ...opt('ls', 1200),
    board: { kind: 'subway', name: '서울역', lineId: '1002', updn: '내선', heading: '시청' },
    path: [[127.0, 37.4], [127.0, 37.55]],
  } as DirectOption], [], () => null)[0];
  assert.equal(estimateFareKrw(longSub), 1750);

  // Shinbundang short ride: 1550 + 1000
  const sbd = rankOptions([{
    ...opt('sbd', 400),
    board: { kind: 'subway', name: '강남', lineId: '1077', updn: '하행', heading: '양재' },
    path: [[127.02, 37.49], [127.03, 37.48]],
  } as DirectOption], [], () => null)[0];
  assert.equal(estimateFareKrw(sbd), 2550);
});

test('tripPhase: 직통이 없으면 환승 계산이 끝날 때까지 찾는 중', () => {
  assert.equal(tripPhase(false, null, false), 'idle');
  assert.equal(tripPhase(true, null, true), 'finding');
  assert.equal(tripPhase(true, [], false), 'finding');
  assert.equal(tripPhase(true, [], true), 'done');
  assert.equal(tripPhase(true, [1], false), 'done');
});

test('worthRiding: a ride must save 5 minutes on foot, else walking is the answer', () => {
  // 12-04, user: 걸어서 3분인 정류장에 7번 버스(6분 걷고, 7분 걷고)를 타라고 나옴
  const d = (key: string, walkIn: number, walkOut: number) => ({ key, walkIn, walkOut }) as DirectOption;
  const tr = (key: string, walkIn: number, after: number[]) => ({ key, walkIn, legs: after.map(walkAfter => ({ walkAfter })) }) as Trip;
  const keys = (xs: { key: string }[]) => xs.map(x => x.key);
  assert.deepEqual(keys(worthRiding([d('7번', 360, 420)], 180)), []);
  assert.deepEqual(keys(worthRiding([d('조금 덜 걷기', 300, 301)], 900)), []);
  assert.deepEqual(keys(worthRiding([d('5분 덜 걷기', 300, 300)], 900)), ['5분 덜 걷기']);
  assert.deepEqual(keys(worthRiding([tr('환승', 60, [120, 60]), tr('많이 걷는 환승', 300, [300, 300])], 900)), ['환승']);
  assert.deepEqual(keys(worthRiding([d('멀어서 못 걷는 곳', 600, 600)], null)), ['멀어서 못 걷는 곳']);
});

test('estimateFareKrw: none in Daejeon, whose fares are its own', () => {
  const path: [number, number][] = [[127.43, 36.33], [127.42, 36.33]];
  const ride = (board: object) => ({ rides: [{ board, path }] }) as unknown as TripOption;
  assert.equal(estimateFareKrw(ride({ kind: 'bus', region: 'dj', routeName: '102' })), null);
  assert.equal(estimateFareKrw(ride({ kind: 'subway', lineId: 'D1' })), null);
  assert.equal(estimateFareKrw(ride({ kind: 'bus', region: 'seoul', routeName: '102' })), 1500);
});
