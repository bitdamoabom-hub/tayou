// 3D 라이브 네비게이션 수학 유틸(lib/nav-math.ts): 방위각, 각도 보간, 나침반 파싱, 여정 세그먼트, 남은 시간.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  headingFromOrientation,
  journeySegments,
  lerpAngle,
  navBearing,
  normDeg,
  relativeArrowDeg,
  remainingNavSec,
  shortestAngleDelta,
} from '../lib/nav-math.ts';
import { guideSteps } from '../lib/trip-guide.ts';
import { rankOptions } from '../lib/trip-options.ts';
import type { DirectOption } from '../lib/direct-route.ts';
import type { Place } from '../lib/attractions.ts';

const bus = (id: string) => ({ kind: 'bus' as const, region: 'seoul' as const, stationId: id, stationName: `정류장${id}`, routeId: '100', routeName: '100' });
const place: Place = { id: 'p', name: '남산케이블카', addr: '', cat: '', lng: 126.9841, lat: 37.5566, dist: null };
const directOpt = rankOptions([{
  key: 'd',
  board: bus('1'),
  off: { name: '내림', lng: 126.98, lat: 37.55 },
  walkIn: 120,
  ride: 600,
  walkOut: 300,
  stops: 5,
  color: '#34d27b',
  path: [[126.97, 37.54], [126.98, 37.55]],
  routes: [{ routeId: '100', routeName: '100' }],
} as DirectOption], [], () => null)[0];

test('normDeg: wraps negative and >=360 angles into [0, 360)', () => {
  assert.equal(normDeg(0), 0);
  assert.equal(normDeg(360), 0);
  assert.equal(normDeg(-90), 270);
  assert.equal(normDeg(725), 5);
});

test('navBearing: cardinal directions and coincident points', () => {
  const o = { lat: 37.5, lng: 127.0 };
  assert.ok(Math.abs(navBearing(o, { lat: 37.51, lng: 127.0 }) - 0) < 0.5);
  assert.ok(Math.abs(navBearing(o, { lat: 37.5, lng: 127.01 }) - 90) < 0.5);
  assert.ok(Math.abs(navBearing(o, { lat: 37.49, lng: 127.0 }) - 180) < 0.5);
  assert.ok(Math.abs(navBearing(o, { lat: 37.5, lng: 126.99 }) - 270) < 0.5);
  assert.equal(navBearing(o, o), 0);
});

test('shortestAngleDelta: crosses 0/360 boundary via shortest arc', () => {
  assert.equal(shortestAngleDelta(355, 5), 10);
  assert.equal(shortestAngleDelta(5, 355), -10);
  assert.equal(shortestAngleDelta(0, 180), 180);
  assert.equal(shortestAngleDelta(180, 0), 180);
  assert.equal(shortestAngleDelta(90, 90), 0);
});

test('lerpAngle: interpolates smoothly across 359 <-> 0 without flipping', () => {
  assert.ok(Math.abs(lerpAngle(350, 10, 0.5) - 0) < 0.001);
  assert.ok(Math.abs(lerpAngle(10, 350, 0.5) - 0) < 0.001);
  assert.ok(Math.abs(lerpAngle(350, 10, 0.25) - 355) < 0.001);
  assert.equal(lerpAngle(40, 100, 0), 40);
  assert.equal(lerpAngle(40, 100, 1), 100);
});

test('relativeArrowDeg: North-up without heading, phone-relative signed delta with heading', () => {
  const from = { lat: 37.5, lng: 127.0 };
  const east = { lat: 37.5, lng: 127.01 };
  assert.ok(Math.abs(relativeArrowDeg(from, east, null) - 90) < 0.5);
  assert.ok(Math.abs(relativeArrowDeg(from, east, 90) - 0) < 0.5);
  assert.ok(Math.abs(relativeArrowDeg(from, east, 180) - -90) < 0.5);
  assert.ok(Math.abs(relativeArrowDeg(from, east, 0) - 90) < 0.5);
});

test('headingFromOrientation: handles iOS webkitCompassHeading, Android absolute alpha, and rejects non-absolute', () => {
  assert.equal(headingFromOrientation({ webkitCompassHeading: 123.5 }), 123.5);
  assert.equal(headingFromOrientation({ webkitCompassHeading: 360 }), 0);
  assert.equal(headingFromOrientation({ alpha: 90, absolute: true }), 270);
  assert.equal(headingFromOrientation({ alpha: 90, absolute: false }), null);
  assert.equal(headingFromOrientation({ alpha: null, absolute: true }), null);
  assert.equal(headingFromOrientation({}), null);
});

test('journeySegments: maps walk and ride steps with proportional weights, rideIndex, and line colors', () => {
  const steps = guideSteps(directOpt, place);
  const segs = journeySegments(directOpt, steps);
  assert.deepEqual(segs.map(s => s.kind), ['walk', 'ride', 'walk']);
  assert.deepEqual(segs.map(s => s.stepIndex), [0, 2, 3]);
  assert.deepEqual(segs.map(s => s.rideIndex), [null, 0, null]);
  assert.deepEqual(segs.map(s => s.isTransferWalk), [false, false, false]);
  assert.equal(segs[0].weight, 120);
  assert.equal(segs[0].sec, 120);
  assert.equal(segs[1].weight, 600);
  assert.equal(segs[1].sec, 600);
  assert.equal(segs[1].color, '#34d27b');
  assert.equal(segs[2].weight, 300);
});

test('remainingNavSec: sums remaining planned steps and adapts active walk to live GPS position', () => {
  const steps = guideSteps(directOpt, place);
  assert.equal(remainingNavSec(directOpt, steps, 0), 120 + 600 + 300);
  assert.equal(remainingNavSec(directOpt, steps, 2), 600 + 300);
  assert.equal(remainingNavSec(directOpt, steps, 4), 0);
  // Standing right at the target of walk step 0 clamps live walk to 30s
  const walk0Target = (steps[0] as Extract<typeof steps[number], { kind: 'walk' }>).to;
  assert.equal(remainingNavSec(directOpt, steps, 0, walk0Target), 30 + 600 + 300);
});
