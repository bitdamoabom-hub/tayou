import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heroPick, barFill, barSegs, parseMode } from '../lib/home-hero.ts';

type It = { kind: string; sec: number | null };
const bus: It = { kind: 'bus', sec: 120 }, sub: It = { kind: 'subway', sec: 240 };

test('heroPick auto: the sooner one, a missing time loses, ties go to the bus', () => {
  assert.equal(heroPick('auto', bus, sub), bus);
  assert.equal(heroPick('auto', { ...bus, sec: 300 }, sub), sub);
  assert.equal(heroPick('auto', { ...bus, sec: null }, sub), sub);
  assert.equal(heroPick('auto', { ...bus, sec: 240 }, sub)?.kind, 'bus');
});

test('heroPick auto: waits for a loading side unless the other is missing', () => {
  assert.equal(heroPick('auto', undefined, sub), undefined);
  assert.equal(heroPick('auto', null, sub), sub);
  assert.equal(heroPick('auto', null, null), null);
});

test('heroPick bus/subway: the chosen kind, else the other when it has none', () => {
  assert.equal(heroPick('subway', bus, sub), sub);
  assert.equal(heroPick('bus', bus, sub), bus);
  assert.equal(heroPick('bus', null, sub), sub);
  assert.equal(heroPick('bus', undefined, sub), undefined);
});

test('barFill: 4 segments for the last 4 stops; arriving fills all, far fills none', () => {
  assert.equal(barFill(2), 2);
  assert.equal(barFill(0), 4);
  assert.equal(barFill(7), 0);
  assert.equal(barFill(null), 0);
});

test('barSegs: filled from the left (where the bus comes from), the front segment pulses next to my stop', () => {
  assert.deepEqual(barSegs(barFill(1)), ['on', 'on', 'on head', '']); // 1 stop away: 3 done, the bus right before mine
  assert.deepEqual(barSegs(barFill(3)), ['on head', '', '', '']);
  assert.deepEqual(barSegs(barFill(0)), ['on', 'on', 'on', 'on head']);
  assert.deepEqual(barSegs(barFill(null)), ['', '', '', '']);
});

test('parseMode: stored value or auto', () => {
  assert.equal(parseMode('bus'), 'bus');
  assert.equal(parseMode('x'), 'auto');
  assert.equal(parseMode(null), 'auto');
});
