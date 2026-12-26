import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARKER, markerAnchor, markerStep, stopMarkerSvg } from '../lib/stop-marker.ts';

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

test('stopMarkerSvg: resolves all CSS vars for standalone SVG data URLs', () => {
  const svg = stopMarkerSvg(90);
  assert.doesNotMatch(svg, /var\(--/);
  assert.match(svg, /#2f63d9/);
  assert.match(svg, /#3ddcff/);
});

test('markerAnchor: the face stands to the right of the way buses go, so facing stops part', () => {
  const c = MARKER / 2;
  assert.deepEqual(markerAnchor(null), { x: c, y: c });
  assert.ok(markerAnchor(0).x < c);   // northbound: the face is east of the stop
  assert.ok(markerAnchor(180).x > c); // southbound: west of it
  assert.ok(markerAnchor(90).y < c);  // eastbound: south of it
});
