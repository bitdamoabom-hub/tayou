import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distM, parseLngLat, formatDist, pickRadius, planLoad, RADIUS_OPTIONS, DEFAULT_RADIUS_M, sideOf, snapNear, byDistance, hasMoved } from '../lib/geo.ts';

const 수원역 = { lat: 37.2667, lng: 127.0011 };

test('distM: ~1.11km per 0.01° latitude, longitude shrinks with cos(lat)', () => {
  assert.ok(Math.abs(distM(수원역, { lat: 37.2767, lng: 127.0011 }) - 1113) < 5);
  assert.ok(Math.abs(distM(수원역, { lat: 37.2667, lng: 127.0111 }) - 886) < 5);
});


test('parseLngLat: "lng,lat" within range, otherwise null', () => {
  assert.deepEqual(parseLngLat('126.984,37.4154'), { lng: 126.984, lat: 37.4154 });
  for (const bad of [null, '', 'abc', '1,2,3', '200,37', '126,95', '126,']) assert.equal(parseLngLat(bad), null, String(bad));
});

test('formatDist: metres under 1km, one decimal km above', () => {
  assert.deepEqual([0, 349.6, 999, 1000, 1240, 12345].map(formatDist), ['0m', '350m', '999m', '1.0km', '1.2km', '12km']);
});

test('radius options: default 1km, max 5km, unknown stored value falls back to default', () => {
  assert.deepEqual(RADIUS_OPTIONS, [1000, 2000, 3000, 5000]);
  assert.equal(DEFAULT_RADIUS_M, 1000);
  assert.equal(pickRadius('3000'), 3000);
  for (const bad of [null, '', '7000', 'abc', '2500']) assert.equal(pickRadius(bad), 1000, String(bad));
});

test('planLoad: first load fetches the whole circle', () => {
  assert.deepEqual(planLoad(null, 수원역, 1000), { fetch: true, min: null });
});

test('planLoad: same place, smaller or equal radius needs no query', () => {
  const loaded = { at: 수원역, r: 3000 };
  assert.deepEqual(planLoad(loaded, 수원역, 1000), { fetch: false });
  assert.deepEqual(planLoad(loaded, 수원역, 3000), { fetch: false });
  assert.deepEqual(planLoad(loaded, { lat: 37.2668, lng: 127.0012 }, 2000), { fetch: false }); // ~14m GPS jitter
});

test('planLoad: same place, bigger radius fetches only the new ring', () => {
  assert.deepEqual(planLoad({ at: 수원역, r: 1000 }, 수원역, 3000), { fetch: true, min: 1000 });
});

test('planLoad: moved away (>100m) starts over', () => {
  assert.deepEqual(planLoad({ at: 수원역, r: 5000 }, { lat: 37.2767, lng: 127.0011 }, 1000), { fetch: true, min: null });
});

test('sideOf: where a stop sits among stops with the same name', () => {
  const a = { lat: 37.2670, lng: 127.0011 }, b = { lat: 37.2664, lng: 127.0012 };
  assert.equal(sideOf(a, [a, b]), '북쪽');
  assert.equal(sideOf(b, [a, b]), '남쪽');
  const e = { lat: 37.2667, lng: 127.0020 }, w = { lat: 37.2667, lng: 127.0000 };
  assert.equal(sideOf(e, [e, w]), '동쪽');
  assert.equal(sideOf(w, [e, w]), '서쪽');
  assert.equal(sideOf(a, [a]), null); // unique name: nothing to tell apart
});

test('snapNear: ~100m grid so nearby users share one cached response', () => {
  assert.deepEqual(snapNear({ lat: 37.26662, lng: 127.00149 }), { lat: 37.267, lng: 127.001 });
  assert.deepEqual(snapNear({ lat: 37.26649, lng: 127.00051 }), { lat: 37.266, lng: 127.001 });
});

test('planLoad: neighbouring snapped points (~88m apart) start over, so a ring is never cut from a different centre', () => {
  assert.deepEqual(planLoad({ at: { lat: 37.266, lng: 127.001 }, r: 1000 }, { lat: 37.266, lng: 127.002 }, 2000), { fetch: true, min: null });
});

test('byDistance: re-sorts by the real position and sets dist', () => {
  const me = { lat: 37.2665, lng: 127.0015 };
  const a = { name: 'a', lat: 37.2670, lng: 127.0015 }, b = { name: 'b', lat: 37.2666, lng: 127.0015 };
  const out = byDistance(me, [a, b]);
  assert.deepEqual(out.map(s => s.name), ['b', 'a']);
  assert.equal(Math.round(out[0].dist), 11);
});

test('hasMoved: a real move is farther than 10 m and than the fix\'s own error', () => {
  const north = (m: number) => ({ lat: 수원역.lat + m / 111_320, lng: 수원역.lng });
  assert.equal(hasMoved(수원역, north(8), 5), false); // jitter
  assert.equal(hasMoved(수원역, north(12), 5), true); // walking
  assert.equal(hasMoved(수원역, north(60), 80), false); // indoors: the fix is no surer than that
  assert.equal(hasMoved(수원역, north(2000), 800), true); // off the subway a few stations on, still a rough fix
});
