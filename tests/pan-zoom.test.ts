import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, coast, fitK, zoomAt } from '../lib/pan-zoom.ts';

const b = { cw: 400, ch: 600, w: 2000, h: 2000 };

test('fitK: the whole image fits', () => assert.equal(fitK(b), 0.2));

test('clamp: centered where smaller, covering where larger, k within bounds', () => {
  assert.deepEqual(clamp({ x: 50, y: 50, k: 0.1 }, b, 1), { k: 0.2, x: 0, y: 100 }); // 400×400 in 400×600: centered vertically
  assert.deepEqual(clamp({ x: 10, y: -5000, k: 1 }, b, 1), { k: 1, x: 0, y: -1400 }); // no gap at the left or bottom
  assert.equal(clamp({ x: 0, y: 0, k: 9 }, b, 1.5).k, 1.5);
});

test('zoomAt: the point under the finger stays put', () => {
  const v = zoomAt({ x: -100, y: -200, k: 0.5 }, 1, 200, 300);
  assert.deepEqual(v, { k: 1, x: -400, y: -700 }); // image point (600, 1000) was at (200, 300) and still is
});

test('coast: the same distance however the frames fall, about 500 px for a flick of 1 px/ms', () => {
  let v = 1, x = 0;
  for (let i = 0; i < 250; i++) { const { far, keep } = coast(16); x += v * far; v *= keep; }
  assert.ok(Math.abs(x - coast(4000).far) < 0.01 && v < 0.001);
  assert.ok(x > 480 && x < 520, `${x}`);
});
