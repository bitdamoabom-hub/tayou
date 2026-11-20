import { test } from 'node:test';
import assert from 'node:assert/strict';
import { circleRing } from '../lib/osm-view.ts';
import { distM } from '../lib/geo.ts';

test('circleRing: closed ring whose points are r metres from the centre', () => {
  const c = { lat: 37.5665, lng: 126.978 };
  const ring = circleRing(c, 1000);
  assert.equal(ring.length, 65);
  assert.deepEqual(ring[0], ring[64]);
  for (const [lng, lat] of ring) assert.ok(Math.abs(distM(c, { lat, lng }) - 1000) < 5);
});
