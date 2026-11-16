import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearing, stopHeadings, type RouteStop } from '../lib/stop-heading.ts';

const at = (id: string, lat: number, lng: number, name = id): RouteStop => ({ id, name, lat, lng });
const D = 0.002; // ~220 m north-south

test('bearing: 0 = north, clockwise, longitude shrunk by cos(lat)', () => {
  assert.equal(bearing({ lat: 37.5, lng: 127 }, { lat: 37.502, lng: 127 }), 0);
  assert.equal(bearing({ lat: 37.5, lng: 127 }, { lat: 37.5, lng: 127.002 }), 90);
  assert.equal(bearing({ lat: 37.5, lng: 127 }, { lat: 37.498, lng: 127 }), 180);
  assert.equal(bearing({ lat: 37.5, lng: 127 }, { lat: 37.5, lng: 126.998 }), 270);
});

test('stopHeadings: each stop points at the next one; the last stop gets nothing', () => {
  const h = stopHeadings([[at('a', 37.5, 127), at('b', 37.5 + D, 127, '연신내'), at('c', 37.5 + 2 * D, 127)]]);
  assert.deepEqual(h.get('a'), { heading: 0, toward: '연신내' });
  assert.equal(h.get('b')?.heading, 0);
  assert.equal(h.has('c'), false);
});

test('stopHeadings: the two stops across a road point opposite ways', () => {
  const up = [at('w1', 37.5, 127), at('w2', 37.5 + D, 127)];
  const down = [at('e1', 37.5 + D, 127.0003), at('e2', 37.5, 127.0003)];
  const h = stopHeadings([up, down]);
  assert.equal(h.get('w1')?.heading, 0);
  assert.equal(h.get('e1')?.heading, 180);
});

test('stopHeadings: most routes win when routes at a stop turn different ways', () => {
  const s = at('s', 37.5, 127);
  const east = (n: string) => [s, at(n, 37.5, 127.002, '시장')];
  const h = stopHeadings([east('x'), east('y'), [s, at('z', 37.5 + D, 127, '학교')]]);
  assert.deepEqual(h.get('s'), { heading: 90, toward: '시장' });
});

test('stopHeadings: skips 미정차 and (가상) stops and hops that are too short or too long', () => {
  const h = stopHeadings([
    [at('g', 37.4, 127, '차고지출발(미정차)'), at('p', 37.5, 127), at('v', 37.5 + D / 2, 127.001, '양화대교(가상)'), at('q', 37.5 + D, 127, '다음')],
    [at('r', 37.5, 127.1), at('r2', 37.50001, 127.1)],   // ~1 m: same spot
    [at('t', 37.5, 127.2), at('t2', 37.55, 127.2)],      // ~5.5 km: bad data
  ]);
  assert.equal(h.has('g'), false);
  assert.equal(h.has('v'), false);
  assert.deepEqual(h.get('p'), { heading: 0, toward: '다음' });
  assert.equal(h.has('r'), false);
  assert.equal(h.has('t'), false);
});
