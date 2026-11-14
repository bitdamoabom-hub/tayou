import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distM, viewInside, parseLngLat, formatDist, pickRadius, RADIUS_OPTIONS, DEFAULT_RADIUS_M } from '../lib/geo.ts';

const 수원역 = { lat: 37.2667, lng: 127.0011 };

test('distM: ~1.11km per 0.01° latitude, longitude shrinks with cos(lat)', () => {
  assert.ok(Math.abs(distM(수원역, { lat: 37.2767, lng: 127.0011 }) - 1113) < 5);
  assert.ok(Math.abs(distM(수원역, { lat: 37.2667, lng: 127.0111 }) - 886) < 5);
});

test('viewInside: small view near the loaded center needs no reload', () => {
  const view = { sw: { lat: 37.262, lng: 126.995 }, ne: { lat: 37.271, lng: 127.007 } };
  assert.equal(viewInside(view, 수원역, 5000), true);
});

test('viewInside: any corner beyond the radius means reload', () => {
  const view = { sw: { lat: 37.262, lng: 126.995 }, ne: { lat: 37.271, lng: 127.06 } }; // ne ~5.3km east
  assert.equal(viewInside(view, 수원역, 5000), false);
});

test('parseLngLat: "lng,lat" within range, otherwise null', () => {
  assert.deepEqual(parseLngLat('126.984,37.4154'), { lng: 126.984, lat: 37.4154 });
  for (const bad of [null, '', 'abc', '1,2,3', '200,37', '126,95', '126,']) assert.equal(parseLngLat(bad), null, String(bad));
});

test('formatDist: metres under 1km, one decimal km above', () => {
  assert.deepEqual([0, 349.6, 999, 1000, 1240, 12345].map(formatDist), ['0m', '350m', '999m', '1.0km', '1.2km', '12km']);
});

test('radius options: default 2km, max 5km, unknown stored value falls back to default', () => {
  assert.deepEqual(RADIUS_OPTIONS, [1000, 2000, 3000, 5000]);
  assert.equal(DEFAULT_RADIUS_M, 2000);
  assert.equal(pickRadius('3000'), 3000);
  for (const bad of [null, '', '7000', 'abc', '2500']) assert.equal(pickRadius(bad), 2000, String(bad));
});
