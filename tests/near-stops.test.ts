import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopCards, stopHubs, type NearStop } from '../lib/near-stops.ts';
import type { DirStop, Reach } from '../lib/directions.ts';

const me = { lat: 37.415, lng: 126.984 };
const st = (id: string, name: string, dLat: number, region: 'seoul' | 'gg' = 'seoul'): NearStop =>
  ({ id, name, region, mobile_no: null, toward: null, lat: me.lat + dLat, lng: me.lng, routes: [{ id: '1', no: '1' }], hubs: [] });
const a = st('a', '찬우물', 0.0001), b = st('b', '찬우물', -0.0004), c = st('c', '공공4', 0.003);
const dir = (s: NearStop): DirStop => ({ id: s.id, name: s.name, region: s.region, d: 0, lat: s.lat, lng: s.lng });
const reach = (routeId: string, s: NearStop, hub: string, dLat: number, hops: number, hubLines = 1): Reach =>
  ({ routeId, routeNo: routeId, stop: dir(s), hub, hubAt: { lat: me.lat + dLat, lng: me.lng }, hops, hubLines });

test('stopCards: 가까운 순서, 같은 이름은 이쪽과 길 건너', () => {
  assert.deepEqual(stopCards(me, [c, b, a], new Set()).map(x => [x.id, x.across]), [['a', false], ['b', true], ['c', null]]);
});

test('stopCards: 두 정류장까지 거리 차이가 15m보다 작으면 이쪽·길 건너를 쓰지 않는다', () => {
  assert.deepEqual(stopCards(me, [a, st('b2', '찬우물', -0.0002)], new Set()).map(x => x.across), [null, null]);
});

test('stopCards: 즐겨찾기가 먼저, 지역이 달라도 id가 같으면 같은 정류장', () => {
  const cards = stopCards(me, [a, b, st('c', '공공4', 0.003, 'gg')], new Set(['c']));
  assert.deepEqual(cards.map(x => [x.id, x.fav]), [['c', true], ['a', false], ['b', false]]);
});

test('stopCards: 버스가 없는 정류장은 뺀다', () => {
  assert.deepEqual(stopCards(me, [{ ...a, routes: [] }, c], new Set()).map(x => x.id), ['c']);
});

test('stopHubs: 버스가 많이 가는 역 3개를 가까운 순서로, 바로 옆 역은 뺀다', () => {
  const hubs = stopHubs(me, [
    reach('1', a, '사당', 0.06, 13), reach('2', a, '사당', 0.06, 13), reach('1', a, '선바위', 0.03, 9), reach('2', a, '선바위', 0.03, 9),
    reach('1', a, '이수', 0.07, 15), reach('2', a, '이수', 0.07, 15), reach('1', a, '석수', 0.05, 39), reach('1', a, '바로옆', 0.005, 2),
    reach('1', a, '서울역', 0.14, 29, 6), // 노선이 많아도 버스가 한 대뿐이면 밀린다
  ]);
  assert.deepEqual(hubs.get('a'), ['선바위', '사당', '이수']);
});

test('stopHubs: 맞은편에서 더 빨리 가는 역은 뺀다 (돌아오는 노선)', () => {
  const hubs = stopHubs(me, [reach('1', a, '사당', 0.06, 13), reach('1', a, '인덕원', -0.03, 27), reach('1', b, '인덕원', -0.03, 3)]);
  assert.deepEqual(hubs.get('a'), ['사당']);
  assert.deepEqual(hubs.get('b'), ['인덕원']);
});
