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

import { springStep } from '../lib/sheet-snap.ts';

test('three stops (peek / half / full): nearest wins, a flick moves one stop', () => {
  const S = [200, 440, 760];
  assert.equal(snapHeight(300, 0, S), 200);
  assert.equal(snapHeight(330, 0, S), 440);
  assert.equal(snapHeight(450, -1, S), 760); // half, flicked up → full
  assert.equal(snapHeight(430, 1, S), 200); // half, flicked down → peek
  assert.equal(snapHeight(190, 1, S), 0); // peek, flicked down → close
});

test('spring: settles on the target within ~0.6 s, overshooting only a little, also with a flick behind it', () => {
  for (const [from, v0] of [[300, 0], [300, 3000], [760, -2500]] as const) {
    const target = 440;
    let s = { x: from as number, v: v0 as number, done: false }, t = 0, far = 0;
    while (!s.done && t < 2) { s = springStep(s.x, s.v, target, 1 / 60); t += 1 / 60; far = Math.max(far, (s.x - target) * Math.sign(target - from)); }
    assert.ok(s.done && s.x === target, `settled from ${from}`);
    assert.ok(t < 0.6, `took ${t.toFixed(2)} s`);
    assert.ok(far < 60, `overshoot ${far.toFixed(0)} px`);
  }
});

test('spring: a long dropped frame does not blow it up', () => {
  const s = springStep(0, 0, 400, 0.5);
  assert.ok(s.x > 0 && s.x < 500);
});

import { overTop } from '../lib/sheet-snap.ts';

test('overTop: 1:1 up to the top, then less and less, never past the room', () => {
  assert.equal(overTop(300, 700, 24), 300);
  assert.equal(overTop(700, 700, 24), 700);
  const at = [710, 740, 800, 2000].map(h => overTop(h, 700, 24));
  assert.ok(at[0] > 703 && at[0] < 706, `${at[0]}`);
  assert.ok(at.every((y, i) => y < 724 && (!i || y > at[i - 1])), at.join());
});
