import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distM, viewInside, NEAR_M } from '../lib/geo.ts';

const 수원역 = { lat: 37.2667, lng: 127.0011 };

test('distM: ~1.11km per 0.01° latitude, longitude shrinks with cos(lat)', () => {
  assert.ok(Math.abs(distM(수원역, { lat: 37.2767, lng: 127.0011 }) - 1113) < 5);
  assert.ok(Math.abs(distM(수원역, { lat: 37.2667, lng: 127.0111 }) - 886) < 5);
});

test('viewInside: small view near the loaded center needs no reload', () => {
  const view = { sw: { lat: 37.262, lng: 126.995 }, ne: { lat: 37.271, lng: 127.007 } };
  assert.equal(viewInside(view, 수원역, NEAR_M), true);
});

test('viewInside: any corner beyond the radius means reload', () => {
  const view = { sw: { lat: 37.262, lng: 126.995 }, ne: { lat: 37.271, lng: 127.06 } }; // ne ~5.3km east
  assert.equal(viewInside(view, 수원역, NEAR_M), false);
});
