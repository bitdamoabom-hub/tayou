import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowdAdvice } from '../lib/crowd-advice.ts';
import { tFor } from '../lib/i18n/index.ts';

const ko = tFor('ko');

const bus = (eta: number, crowd: number | null = null, seats: number | null = null) => ({ eta, crowd, seats });

test('crowdAdvice: a packed bus with a roomy one soon after', () => {
  assert.deepEqual(crowdAdvice(bus(120, 4), bus(540, 1), null, ko), { kind: 'crowd', text: '이번 차는 매우 혼잡해요 · 다음 차(9분)는 여유 있어요' });
  assert.equal(crowdAdvice(bus(120, 3), bus(540, 2), null, ko)?.text, '이번 차는 혼잡해요 · 다음 차(9분)는 덜 붐벼요');
});

test('crowdAdvice: few seats now, many on the next', () => {
  assert.deepEqual(crowdAdvice(bus(120, null, 2), bus(720, null, 31), null, ko), { kind: 'seats', text: '이번 차 2석 · 다음 차(12분) 31석' });
  assert.equal(crowdAdvice(bus(120, null, 4), bus(720, null, 31), null, ko), null);
  assert.equal(crowdAdvice(bus(120, null, 2), bus(720, null, 9), null, ko), null);
});

test('crowdAdvice: nothing when the next is more than 10 min later, unknown, or no better', () => {
  assert.equal(crowdAdvice(bus(120, 4), bus(721, 1), null, ko), null);
  assert.equal(crowdAdvice(bus(120, 4), null, null, ko), null);
  assert.equal(crowdAdvice(bus(120, 4), bus(300, null), null, ko), null);
  assert.equal(crowdAdvice(bus(120, 4), bus(300, 3), null, ko), null);
  assert.equal(crowdAdvice(bus(120, 2), bus(300, 1), null, ko), null);
});

test('crowdAdvice: nothing when this bus is out of reach anyway (the verdict already talks about the next)', () => {
  assert.equal(crowdAdvice(bus(120, 4), bus(400, 1), 180, ko), null);
  assert.ok(crowdAdvice(bus(300, 4), bus(400, 1), 180, ko));
});
