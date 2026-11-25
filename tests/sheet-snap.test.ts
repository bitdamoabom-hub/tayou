import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapHeight, townSheetStop } from '../lib/sheet-snap.ts';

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

import { keyboardBox } from '../lib/sheet-snap.ts';

test('keyboardBox: fits the sheet in the visible area above the keyboard, also when iOS pans the page up', () => {
  assert.equal(keyboardBox(844, 844, 0), null); // no keyboard
  assert.deepEqual(keyboardBox(844, 508, 0), { bottom: 336, max: 496 }); // keyboard covers the bottom, page not moved
  assert.deepEqual(keyboardBox(844, 508, 336), { bottom: 0, max: 496 }); // iOS scrolled the page up by the keyboard height
  assert.deepEqual(keyboardBox(844, 508, 400), { bottom: 0, max: 496 }); // rubber-band overshoot
});

test('town sheet: settles on peek or full, never below peek', () => {
  assert.equal(townSheetStop(100, 0, 140, 600), 140); // dragged under peek → peek, not closed
  assert.equal(townSheetStop(30, 1, 140, 600), 140); // flicked down from peek → still peek
  assert.equal(townSheetStop(500, 0, 140, 600), 600);
  assert.equal(townSheetStop(200, -1, 140, 600), 600); // flicked up
  assert.equal(townSheetStop(560, 1, 140, 600), 140); // flicked down from full
});
