// 길찾기 지도: 버스 노선 모양에서 탄 구간만 자르기 (lib/route-line.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipToLine } from '../lib/route-line.ts';
import type { Path } from '../lib/direct-route.ts';

const has = (p: Path | null, pt: [number, number]) => !!p?.some(([x, y]) => x === pt[0] && y === pt[1]);

test('clips board to off along the road', () => {
  const line = [0, 0, 0, 0.01, 0.01, 0.01, 0.01, 0.02];
  const got = clipToLine(line, [[0, 0.005], [0.005, 0.01], [0.01, 0.015]]);
  assert.deepEqual(got?.[0], [0, 0.005]);
  assert.deepEqual(got?.at(-1), [0.01, 0.015]);
  assert.ok(has(got, [0, 0.01]) && has(got, [0.01, 0.01]));
});

test('ignores the other direction', () => {
  // out (0,0)→(0,0.02), back ~20 m beside it (0.0002,0.02)→(0.0002,0); stops on the way back
  const line = [0, 0, 0, 0.02, 0.0002, 0.02, 0.0002, 0];
  const got = clipToLine(line, [[0.0002, 0.015], [0.0002, 0.005]]);
  assert.ok(got);
  assert.ok(got.every(([x]) => x >= 0.0001), JSON.stringify(got));
});

test('loop route clips only the ridden part', () => {
  const line = [0, 0, 0, 0.01, 0.01, 0.01, 0.01, 0, 0, 0];
  const got = clipToLine(line, [[0, 0.005], [0.005, 0.01]]);
  assert.ok(got);
  assert.ok(!has(got, [0.01, 0]));
  assert.deepEqual(got.at(-1), [0.005, 0.01]);
});

test('sparse line matches by segment', () => {
  assert.deepEqual(clipToLine([0, 0, 0, 0.02], [[0, 0.005], [0, 0.015]]), [[0, 0.005], [0, 0.015]]);
});

test('terminal stop ~100 m off the road still matches', () => {
  // real G6009: its turning stop sits 86 m from the drawn road
  assert.ok(clipToLine([0, 0, 0, 0.02], [[0, 0.005], [0.0009, 0.015]]));
});

test('far stop gives null', () => {
  assert.equal(clipToLine([0, 0, 0, 0.02], [[0, 0.005], [0.003, 0.015]]), null);
});

test('empty line gives null', () => {
  assert.equal(clipToLine([], [[0, 0.005], [0, 0.015]]), null);
  assert.equal(clipToLine([0, 0, 0, 0.02], [[0, 0.005]]), null);
});
