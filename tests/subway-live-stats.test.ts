import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newShadow, recordPredictions, recordArrivals, recordSeen, recordResponse, summary } from '../lib/subway-live-stats.ts';
import { LEFT_LATE_SEC, type LiveTrain, type LiveEvent } from '../lib/subway-live.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';

const g: Graph = {
  stations: { A: { name: '가', api: '가', line: '1002' }, B: { name: '나', api: '나', line: '1002' }, C: { name: '다', api: '다', line: '1002' } },
  next: { 'A|외선': ['B'], 'B|외선': ['C'] }, express: [], posUpdn: {},
};
const T0 = Date.parse('2026-11-17T10:00:00+09:00');
const models = { tt: { run: { 'A>B': 60 }, dwell: {} } as Times, learned: { run: { 'A>B': 80 }, dwell: {} } as Times };
const tr: LiveTrain = { line: '1002', no: '2001', updn: '외선', st: 'A', sttus: '2', t: T0, term: 'C', dest: '다', express: false, last: false, miss: 0 };
const arrive = (st: string, t: number): LiveEvent => ({ id: '1002|2001|외선', line: '1002', updn: '외선', express: false, kind: 'arrive', st, t });

test('prediction scored on arrival for both models', () => {
  const s = newShadow();
  recordPredictions(s, [tr], g, models, T0);
  recordArrivals(s, [arrive('B', T0 + (75 - LEFT_LATE_SEC) * 1000)]);
  assert.deepEqual(s.err.tt['1002'], [15]);
  assert.deepEqual(s.err.learned['1002'], [5]);
  assert.equal(s.preds.has('1002|2001|외선|B'), false);
  assert.deepEqual(summary(s)['1002'], { n: 1, tt: { p50: 15, p90: 15 }, learned: { p50: 5, p90: 5 }, leadP50: null, changeP50: null });
});

test('prediction made under 30 s before arrival not scored', () => {
  const s = newShadow();
  recordPredictions(s, [tr], g, models, T0);
  recordArrivals(s, [arrive('B', T0 + 20_000)]);
  assert.equal(s.err.tt['1002'], undefined);
});

test('one prediction per 30 s', () => {
  const s = newShadow();
  recordPredictions(s, [tr], g, models, T0);
  recordPredictions(s, [tr], g, models, T0 + 10_000);
  assert.equal(s.preds.get('1002|2001|외선|B')!.length, 1);
  recordPredictions(s, [tr], g, models, T0 + 31_000);
  assert.equal(s.preds.get('1002|2001|외선|B')!.length, 2);
});

test('lead computed once both feeds saw the event', () => {
  const s = newShadow();
  recordSeen(s, 'pos', '2001|B|arrive', '1002', T0 + 5000);
  assert.equal(s.lead['1002'], undefined);
  recordSeen(s, 'arr', '2001|B|arrive', '1002', T0);
  recordSeen(s, 'arr', '2001|B|arrive', '1002', T0 + 9000);
  assert.deepEqual(s.lead['1002'], [5]);
});

test('change interval only when the body changes', () => {
  const s = newShadow();
  recordResponse(s, '1002', 'a', T0);
  recordResponse(s, '1002', 'a', T0 + 5000);
  recordResponse(s, '1002', 'b', T0 + 10_000);
  recordResponse(s, '1002', 'b', T0 + 15_000);
  recordResponse(s, '1002', 'c', T0 + 30_000);
  assert.deepEqual(s.change['1002'], [10, 20]);
});

test('summary percentiles', () => {
  const s = newShadow();
  s.err.tt['1002'] = [100, 10, 20, 30, 40, 50, 60, 70, 80, 90];
  s.err.learned['1002'] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  s.lead['1002'] = [15, -5, 5];
  assert.deepEqual(summary(s)['1002'], { n: 10, tt: { p50: 50, p90: 90 }, learned: { p50: 5, p90: 9 }, leadP50: 5, changeP50: null });
});
