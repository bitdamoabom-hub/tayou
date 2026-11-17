import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeLineState } from '../lib/subway-line-state.ts';
import type { Graph } from '../lib/subway-graph.ts';

const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const id = (name: string) => Object.entries(g.stations).find(([, s]) => s.name === name && s.line === '1004')![0];
const row = (st: string, sttus: string, time: string) => ({
  subwayId: '1004', statnId: id(st), statnNm: st, trainNo: '4634', recptnDt: `2026-11-17 ${time}`, updnLine: '0',
  statnTid: id('불암산'), statnTnm: '불암산', trainSttus: sttus, directAt: '0', lstcarAt: '0',
});
const ok = (...rows: object[]) => ({ errorMessage: { code: 'INFO-000' }, realtimePositionList: rows });
const NOW = Date.parse('2026-11-17T17:30:00+09:00');

test('a train never steps back', async () => {
  const replies = [ok(row('금정', '1', '17:29:00')), ok(row('산본', '2', '17:29:30'))]; // second reply: an older station
  const state = makeLineState(async () => replies.shift(), g, () => NOW);
  assert.equal((await state('1004'))![0].st, id('금정'));
  assert.equal((await state('1004'))![0].st, id('금정'));
});

test('a failed fetch returns null and keeps the last state', async () => {
  const replies: unknown[] = [ok(row('금정', '1', '17:29:00')), null, ok()];
  const state = makeLineState(async () => replies.shift(), g, () => NOW);
  await state('1004');
  assert.equal(await state('1004'), null);
  assert.equal((await state('1004'))![0].st, id('금정')); // absent once: kept (MISSING_DROP)
});

test('INFO-200 (no trains) → []', async () => {
  const state = makeLineState(async () => ({ errorMessage: { code: 'INFO-200' } }), g, () => NOW);
  assert.deepEqual(await state('1004'), []);
});
