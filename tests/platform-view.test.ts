import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformMarks, trainShape, labelLevels, kindIcon } from '../lib/platform-view.ts';

// 공덕 5호선 마포 방면 (fast_exits / fast_transfers, 2026-11-16)
const exits = [
  { line: '5호선', toward: '마포', facility: '엘리베이터' as const, car: 1, door: 1 },
  { line: '5호선', toward: '마포', facility: '에스컬레이터' as const, car: 1, door: 1 },
  { line: '5호선', toward: '마포', facility: '계단' as const, car: 5, door: 2 },
  { line: '5호선', toward: '마포', facility: '계단' as const, car: 3, door: 2 },
];
const transfers = [
  { line: '5호선', end: '방화', toLine: '공항철도', toNext: '서울역', car: 1, door: 1 },
  { line: '5호선', end: '방화', toLine: '6호선', toNext: '대흥(서강대앞)', car: 1, door: 1 },
  { line: '5호선', end: '방화', toLine: '6호선', toNext: '효창공원앞', car: 1, door: 1 },
];

test('platformMarks: one mark per door, ways out before transfer lines, sorted by car and door', () => {
  assert.deepEqual(platformMarks(exits, transfers), [
    { car: 1, door: 1, kinds: ['엘리베이터', '에스컬레이터', '공항철도', '6호선'] },
    { car: 3, door: 2, kinds: ['계단'] },
    { car: 5, door: 2, kinds: ['계단'] },
  ]);
  assert.deepEqual(platformMarks([], []), []);
});

test('trainShape: the line\'s usual length, never shorter than the data; 4 doors a car', () => {
  const m = platformMarks(exits, transfers);
  assert.deepEqual(trainShape('5호선', m), { cars: 8, doors: 4 });
  assert.deepEqual(trainShape('2호선', m), { cars: 10, doors: 4 });
  assert.deepEqual(trainShape('신분당선', [{ car: 6, door: 3, kinds: ['계단'] }]), { cars: 6, doors: 4 });
  assert.deepEqual(trainShape('신분당선', []), { cars: 8, doors: 4 });
  assert.deepEqual(trainShape('8호선', [{ car: 7, door: 5, kinds: ['계단'] }]), { cars: 7, doors: 5 });
});

test('labelLevels: a label that would overlap the one before it goes up a level', () => {
  assert.deepEqual(labelLevels([{ x: 0, w: 40 }, { x: 30, w: 40 }, { x: 100, w: 40 }], 4), [0, 1, 0]);
  assert.deepEqual(labelLevels([{ x: 0, w: 40 }, { x: 10, w: 40 }, { x: 20, w: 40 }], 4), [0, 1, 2]);
});

test('kindIcon: a facility draws its own icon, a line to change to draws the transfer icon', () => {
  assert.deepEqual(['계단', '에스컬레이터', '엘리베이터', '6호선', '공항철도'].map(kindIcon), ['stairs', 'escalator', 'elevator', 'transfer', 'transfer']);
});
