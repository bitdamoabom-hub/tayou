import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeNames, spread, type NameItem } from '../lib/map-names.ts';

const item = (key: string, x: number, y: number, must = true): NameItem => ({ key, x, y, r: 16, w: 80, h: 18, must });

test('placeNames: 이름은 얼굴 아래에', () => {
  assert.deepEqual(placeNames([item('a', 200, 100)], 390, 216, []).get('a'), { left: 160, top: 117 });
});

test('placeNames: 이웃한 정류장의 이름은 서로도, 얼굴도 덮지 않는다', () => {
  const items = [item('a', 180, 100), item('b', 215, 100), item('c', 198, 134)], got = placeNames(items, 390, 216, []);
  const boxes = [...items.map(i => [i.x - 16, i.y - 16, i.x + 16, i.y + 16]), ...[...got.values()].map(p => [p.left, p.top, p.left + 80, p.top + 18])];
  boxes.forEach((a, i) => boxes.slice(Math.max(i + 1, 3)).forEach(b => assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `${a} x ${b}`)));
});

test('placeNames: 지도 끝에서도 이름이 안에 있다', () => {
  const p = placeNames([item('a', 6, 210)], 390, 216, []).get('a')!;
  assert.ok(p.left >= 4 && p.top + 18 <= 212);
});

test('placeNames: 목록의 정류장은 늘 나오고, 나머지는 자리가 있을 때만', () => {
  const got = placeNames([item('a', 100, 100), item('b', 104, 100), item('close', 110, 104, false), item('off', 500, 100, false), item('free', 300, 100, false)], 390, 216, []);
  assert.deepEqual([...got.keys()], ['a', 'b', 'free']);
});

test('placeNames: 길 건너 얼굴도 이름이 덮지 않고, 그 자리가 없으면 나머지 정류장은 빠진다', () => {
  const p = placeNames([{ ...item('a', 200, 100), twin: { x: 200, y: 132, r: 16 } }], 390, 216, []).get('a')!;
  assert.ok(p.top >= 148 || p.top + 18 <= 116 || p.left >= 216 || p.left + 80 <= 184);
  assert.equal(placeNames([item('a', 100, 100), { ...item('b', 300, 100, false), twin: { x: 110, y: 100, r: 16 } }], 390, 216, []).has('b'), false);
});

test('spread: 마주 보는 두 곳을 있던 방향 그대로 벌린다, 이미 떨어져 있으면 그대로', () => {
  assert.deepEqual(spread({ x: 100, y: 100 }, { x: 100, y: 110 }, 30), [{ x: 100, y: 90 }, { x: 100, y: 120 }]);
  assert.deepEqual(spread({ x: 5, y: 5 }, { x: 5, y: 5 }, 30), [{ x: -10, y: 5 }, { x: 20, y: 5 }]);
  assert.deepEqual(spread({ x: 0, y: 0 }, { x: 50, y: 0 }, 30), [{ x: 0, y: 0 }, { x: 50, y: 0 }]);
});
