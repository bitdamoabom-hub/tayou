import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markerStep, stopMarkerSvg } from '../lib/stop-marker.ts';

test('markerStep: headings snap to 15° steps so the map reuses a few images', () => {
  assert.equal(markerStep(null), null);
  assert.equal(markerStep(7), 0);
  assert.equal(markerStep(8), 15);
  assert.equal(markerStep(359), 0);
  assert.equal(markerStep(181), 180);
});

test('stopMarkerSvg: the arrow badge only when the heading is known, rotated by it', () => {
  assert.doesNotMatch(stopMarkerSvg(null), /rotate/);
  assert.match(stopMarkerSvg(90), /rotate\(90 /);
  assert.match(stopMarkerSvg(90), /^<svg /);
});
