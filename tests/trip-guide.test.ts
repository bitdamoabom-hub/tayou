// 길찾기 단계별 안내 (lib/trip-guide.ts): 단계 목록, GPS 도착 판정, 환승 문 번호.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivedAt, guideSteps, takeStashed, transferDoor, tripTransfer, type GuideStep } from '../lib/trip-guide.ts';
import { rankOptions } from '../lib/trip-options.ts';
import type { DirectOption } from '../lib/direct-route.ts';
import type { Trip } from '../lib/transit-trips.ts';
import type { Place } from '../lib/attractions.ts';

const bus = (id: string) => ({ kind: 'bus' as const, region: 'seoul' as const, stationId: id, stationName: `정류장${id}`, routeId: '100', routeName: '100' });
const place: Place = { id: 'p', name: '남산케이블카', addr: '', cat: '', lng: 126.9841, lat: 37.5566, dist: null };
const directOpt = rankOptions([{ key: 'd', board: bus('1'), off: { name: '내림', lng: 126.98, lat: 37.55 }, walkIn: 120, ride: 600, walkOut: 300, stops: 5,
  path: [[126.97, 37.54], [126.98, 37.55]], routes: [{ routeId: '100', routeName: '100' }] } as DirectOption], [], () => null)[0];
const tripOpt2Legs = ({ walkAfter0 }: { walkAfter0: number }) => rankOptions([], [{ key: 't', walkIn: 60, legs: [
  { board: bus('1'), off: { name: '갈아탐', lng: 126.975, lat: 37.545 }, ride: 300, stops: 3, headway: 600, walkAfter: walkAfter0, path: [[126.97, 37.54], [126.975, 37.545]] },
  { board: bus('2'), off: { name: '내림', lng: 126.98, lat: 37.55 }, ride: 300, stops: 3, headway: 600, walkAfter: 60, path: [[126.975, 37.545], [126.98, 37.55]] },
] } as Trip], () => null)[0];

test('guideSteps: walk, board, ride, walk, end for a straight ride', () => {
  const steps = guideSteps(directOpt, place);
  assert.deepEqual(steps.map(s => s.kind), ['walk', 'board', 'ride', 'walk', 'end']);
  assert.equal((steps.at(-2) as Extract<GuideStep, { kind: 'walk' }>).to.name, place.name);
  assert.deepEqual((steps[0] as Extract<GuideStep, { kind: 'walk' }>).to, { name: '정류장1', lng: 126.97, lat: 37.54, station: false });
});

test('guideSteps: a change at the same stop has no 0-minute walk', () => {
  const steps = guideSteps(tripOpt2Legs({ walkAfter0: 0 }), place);
  assert.deepEqual(steps.map(s => s.kind), ['walk', 'board', 'ride', 'board', 'ride', 'walk', 'end']);
});

test('guideSteps: the walk before a ride says which ride is next; the last walk says none', () => {
  const steps = guideSteps(tripOpt2Legs({ walkAfter0: 120 }), place);
  assert.deepEqual(steps.filter(s => s.kind === 'walk').map(s => (s as Extract<GuideStep, { kind: 'walk' }>).next), [0, 1, null]);
});

test('arrivedAt: within 50 m of a stop, 150 m of a station; never on a bad fix', () => {
  const stop = { kind: 'walk', to: { name: 's', lng: 127, lat: 37.5, station: false }, sec: 60, next: 0 } as GuideStep;
  const stn = { kind: 'walk', to: { name: 'S', lng: 127, lat: 37.5, station: true }, sec: 60, next: 0 } as GuideStep;
  const at = (m: number, accuracy = 10) => ({ lng: 127, lat: 37.5 + m / 111_000, accuracy });
  assert.equal(arrivedAt(stop, at(40)), true);
  assert.equal(arrivedAt(stop, at(80)), false);
  assert.equal(arrivedAt(stn, at(140)), true);
  assert.equal(arrivedAt(stop, at(10, 300)), false); // accuracy worse than the radius
  assert.equal(arrivedAt({ kind: 'board', ride: 0 }, at(0)), false);
});

test('transferDoor: one door only; two directions with different doors → none, unless fromUpdn matches', () => {
  const r = (end: string, car: number, door: number, updn?: string) => ({ line: '2호선', end, updn, toLine: '6호선', toNext: '대흥', car, door });
  assert.deepEqual(transferDoor([r('성수', 3, 2)], '2호선', '6호선', '대흥'), { car: 3, door: 2 });
  assert.equal(transferDoor([r('성수', 3, 2), r('시청', 8, 1)], '2호선', '6호선', '대흥'), null);
  assert.equal(transferDoor([r('성수', 3, 2)], '2호선', '6호선', '광흥창'), null);
  // With fromUpdn: picks the matching arrival direction, supports blank-end fallback, never guesses opposite direction.
  assert.deepEqual(transferDoor([r('성수', 3, 2, '내선'), r('시청', 8, 1, '외선')], '2호선', '6호선', '대흥', '내선'), { car: 3, door: 2 });
  assert.deepEqual(transferDoor([r('성수', 3, 2, '내선'), r('시청', 8, 1, '외선')], '2호선', '6호선', '대흥', '외선'), { car: 8, door: 1 });
  assert.deepEqual(transferDoor([r('성수', 3, 2, '내선'), r('', 5, 4)], '2호선', '6호선', '대흥', '외선'), { car: 5, door: 4 });
  assert.equal(transferDoor([r('성수', 3, 2, '내선')], '2호선', '6호선', '대흥', '외선'), null);
});

test('tripTransfer: the next leg, the walk in whole minutes (1–30), none after the last leg', () => {
  const o = tripOpt2Legs({ walkAfter0: 130 });
  const legs = o.kind === 'trip' ? o.trip.legs : [];
  const t = tripTransfer(legs, 0)!;
  assert.equal(t.walk, 3);
  assert.deepEqual(t.next, legs[1].board);
  assert.equal(t.off.seq, null);
  assert.equal(tripTransfer(legs, 1), null);
  assert.equal(tripTransfer(tripOpt2Legs({ walkAfter0: 0 }).kind === 'trip' ? (tripOpt2Legs({ walkAfter0: 0 }) as any).trip.legs : [], 0)!.walk, 1);
});

test('takeStashed: only for the same line, direction and station', () => {
  const s = JSON.stringify({ lineId: '1002', updn: '내선', board: '홍대입구', transfer: { walk: 2 } });
  assert.deepEqual(takeStashed(s, { lineId: '1002', updn: '내선', board: '홍대입구' }), { walk: 2 });
  assert.equal(takeStashed(s, { lineId: '1002', updn: '외선', board: '홍대입구' }), null);
  assert.equal(takeStashed('{bad', { lineId: '1002', updn: '내선', board: '홍대입구' }), null);
  assert.equal(takeStashed(null, { lineId: '1002', updn: '내선', board: '홍대입구' }), null);
});
