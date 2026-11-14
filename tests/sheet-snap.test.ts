import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapHeight } from '../lib/sheet-snap.ts';

const H = [400, 700]; // half, full

test('slow drag settles on the nearest point', () => {
  assert.equal(snapHeight(390, 0, H), 400);
  assert.equal(snapHeight(600, 0, H), 700);
  assert.equal(snapHeight(150, 0, H), 0); // dragged most of the way down → close
});

test('a flick moves one step in its direction', () => {
  assert.equal(snapHeight(380, 1, H), 0); // half, flicked down → close
  assert.equal(snapHeight(680, 1, H), 400); // full, flicked down → half
  assert.equal(snapHeight(420, -1, H), 700); // half, flicked up → full
  assert.equal(snapHeight(710, -1, H), 700); // already at the top
});

test('single snap point (forms): down closes, otherwise stays', () => {
  assert.equal(snapHeight(600, 0, [700]), 700);
  assert.equal(snapHeight(300, 0, [700]), 0);
  assert.equal(snapHeight(650, 1, [700]), 0);
});
