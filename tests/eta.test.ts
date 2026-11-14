import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etaBand, rangeText, verdict, keepGo, stopsPace, recommendStops } from '../lib/eta.ts';

test('etaBand: counts down from the fetch and widens the late side', () => {
  assert.deepEqual(etaBand(300, 3), { eta: 300, early: 240, late: 390, estimated: false });
  assert.deepEqual(etaBand(300, 3, 100), { eta: 200, early: 155, late: 260, estimated: false });
  assert.deepEqual(etaBand(20, 1, 60), { eta: 0, early: 0, late: 60, estimated: false });
  assert.deepEqual(etaBand(null, 4), { eta: 360, early: 288, late: 468, estimated: true });
  assert.equal(etaBand(null, null), null);
});

test('rangeText: whole minutes, never an empty range', () => {
  assert.equal(rangeText(etaBand(240, 3)!), '보통 3~6분');
  assert.equal(rangeText(etaBand(30, 1)!), '보통 0~2분');
});

test('verdict: judged by the early end', () => {
  assert.deepEqual(verdict(etaBand(540, 6)!, 180, 6), { kind: 'relaxed', leaveIn: 192 });
  assert.deepEqual(verdict(etaBand(300, 3)!, 180, 3), { kind: 'go', leaveIn: 0 });
  assert.equal(verdict(etaBand(200, 2)!, 180, 2).kind, 'hurry');
  assert.equal(verdict(etaBand(150, 2)!, 180, 2).kind, 'if-late');
  assert.equal(verdict(etaBand(60, 3)!, 180, 3).kind, 'missed');
  assert.equal(verdict(etaBand(50, 1)!, 0, 1).kind, 'missed'); // 1 stop away, < 1 min: too late even next door
});

test('keepGo: once "지금 나가세요", only a 2+ minute slip goes back to relaxed', () => {
  assert.equal(keepGo(0, { kind: 'relaxed', leaveIn: 100 }).kind, 'go');
  assert.equal(keepGo(0, { kind: 'relaxed', leaveIn: 121 }).kind, 'relaxed');
  assert.equal(keepGo(null, { kind: 'relaxed', leaveIn: 100 }).kind, 'relaxed');
});

test('stopsPace and recommendStops', () => {
  assert.deepEqual(stopsPace(300, 3), { pace: 100, estimated: false });
  assert.deepEqual(stopsPace(null, 3), { pace: 90, estimated: true });
  assert.equal(recommendStops(90, 180), 4); // 4×90=360 → early 288 ≥ 240
  assert.equal(recommendStops(90, 0), 3);
  assert.equal(recommendStops(30, 1800), 10);
});
