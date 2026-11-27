// 길찾기 2단계 그래프 파일 만들기: 운행 시간 읽기, 노선별 구간 시간 (lib/tago.ts parseHhmm, lib/transit-graph.ts buildRoute).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHhmm } from '../lib/tago.ts';
import { buildRoute } from '../lib/transit-graph.ts';
import { busMps, rideSec } from '../lib/direct-route.ts';

test('parseHhmm: TAGO 4 digits, numbers, Seoul 14 digits', () => {
  assert.equal(parseHhmm('0430'), '0430');
  assert.equal(parseHhmm(530), '0530');
  assert.equal(parseHhmm(2240), '2240');
  assert.equal(parseHhmm('20261127233000'), '2330');
  assert.equal(parseHhmm(''), null);
  assert.equal(parseHhmm('              '), null);
  assert.equal(parseHhmm('25:00'), null);
  assert.equal(parseHhmm(2575), null);
});

test('buildRoute: missing coordinates are skipped, times keep adding up', () => {
  const r = buildRoute([{ id: 'a', lng: 127, lat: 37.5 }, { id: 'x', lng: null, lat: null }, { id: 'b', lng: 127.01, lat: 37.5 }], '3');
  assert.deepEqual(r.idx, ['a', 'b']);
  assert.equal(r.cum[0], 0);
  assert.ok(Math.abs(r.cum[1] - (885 * 1.1) / busMps('3')) < 5, `cum ${r.cum[1]}`); // 0.01° ≈ 885 m at 37.5°N
});

test('buildRoute: on an express route the expressway gap counts at expressway speed (rideSec)', () => {
  const stops = [{ id: 'a', lng: 127, lat: 37.5 }, { id: 'b', lng: 127.1, lat: 37.5 }];
  assert.equal(buildRoute(stops, '직행좌석버스').cum[1], Math.round(rideSec(stops, '직행좌석버스')));
});
