import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bigPlaces, busTone, headed, lineBadge, nearPlaces, routeHubs, routeParts, stopCards, type NearStation, type NearStop } from '../lib/near-stops.ts';
import type { DirStop, Reach } from '../lib/directions.ts';

const me = { lat: 37.415, lng: 126.984 };
const st = (id: string, name: string, dLat: number, region: 'seoul' | 'gg' = 'seoul'): NearStop =>
  ({ id, name, region, mobile_no: null, toward: null, lat: me.lat + dLat, lng: me.lng, routes: [{ id: '1', no: '1' }] });
const a = st('a', '찬우물', 0.0001), b = st('b', '찬우물', -0.0004), c = st('c', '공공4', 0.003);
const dir = (s: NearStop): DirStop => ({ id: s.id, name: s.name, region: s.region, d: 0, lat: s.lat, lng: s.lng });
const reach = (routeId: string, s: NearStop, hub: string, dLat: number, hops: number, hubLines = 1): Reach =>
  ({ routeId, routeNo: routeId, stop: dir(s), hub, hubAt: { lat: me.lat + dLat, lng: me.lng }, hops, hubLines });

const bus = (s: NearStop, ...ids: string[]): NearStop => ({ ...s, routes: ids.map(id => ({ id, no: id })) });
const list = (stops: NearStop[], station: NearStation | null = null, favs: string[] = []) => nearPlaces(me, stops, station, new Set(favs));
const names = (ps: ReturnType<typeof nearPlaces>) => ps.map(p => p.st?.name ?? p.sides.map(s => s.map(x => x.id).join('+')).join(' | '));
const rail = (dLat: number, exits: number[] = []): NearStation => ({ name: '강남', lat: me.lat + dLat, lng: me.lng, to: {}, exits: exits.map((e, i) => ({ no: String(i + 1), lat: me.lat + e, lng: me.lng })) });

test('nearPlaces: 같은 이름에 같은 버스가 서면 길 양쪽, 가까운 쪽이 먼저', () => {
  const ps = list([c, b, a]);
  assert.deepEqual(names(ps), ['a | b', 'c']);
  assert.deepEqual(ps.map(p => p.far), [true, false]);
});

test('nearPlaces: 두 쪽까지 거리 차이가 15m보다 작으면 어느 쪽이 가깝다고 하지 않는다', () => {
  assert.equal(list([a, st('b2', '찬우물', -0.0002)])[0].far, false);
});

test('nearPlaces: 같은 이름, 겹치는 버스 없이 바로 옆이면 한 곳의 표지판 둘, 멀면 따로', () => {
  assert.deepEqual(names(list([a, bus(st('p', '찬우물', 0.0002), '2'), bus(b, '1')])), ['a+p | b']);
  assert.deepEqual(names(list([a, bus(st('p', '찬우물', 0.0006), '2')])), ['a', 'p']);
});

test('nearPlaces: 즐겨찾기가 먼저(지역이 달라도 id가 같으면 같은 정류장), 500m 밖은 뺀다', () => {
  const ps = list([a, b, st('c', '공공4', 0.003, 'gg'), st('d', '먼곳', 0.006)], null, ['c']);
  assert.deepEqual(names(ps), ['c', 'a | b']);
  assert.deepEqual(ps.map(p => p.fav), [true, false]);
});

test('nearPlaces: 한쪽이 500m 안이면 500m 밖의 반대편도 같이 나온다', () => {
  const ps = list([st('in', '지식정보타운', 0.0035), st('out', '지식정보타운', 0.0046), st('far', '먼곳', 0.0046)], null, ['out']);
  assert.deepEqual(names(ps), ['in | out']);
  assert.equal(ps[0].fav, true);
});

test('nearPlaces: 걷는 시간이 같으면 역, 버스가 많은 정류장 순서', () => {
  assert.deepEqual(names(list([a, bus(st('m', '많은곳', 0.0002), '1', '2', '3')], rail(0.0003))), ['강남', 'm', 'a']);
});

test('nearPlaces: 역까지는 가장 가까운 출구로 재고, 500m 밖의 역은 정류장이 없을 때만 800m까지', () => {
  assert.equal(names(list([a], rail(0.006, [0.007, 0.004]))).includes('강남'), true);
  assert.deepEqual(names(list([a], rail(0.006))), ['a']);
  assert.deepEqual(names(list([], rail(0.006))), ['강남']);
  assert.deepEqual(names(list([], rail(0.02))), []);
});

test('headed: 버스가 많이 가는 두 곳을 지나는 순서대로', () => {
  const to = (...ways: string[][]): NearStop => ({ ...a, routes: ways.map((w, i) => ({ id: String(i), no: String(i), to: w })) });
  assert.deepEqual(headed([to(['정부과천청사', '사당'], ['정부과천청사', '남태령', '사당'], ['양재'])]), ['정부과천청사', '사당']);
  assert.deepEqual(headed([a]), []);
});

test('stopCards: 버스가 없는 정류장은 뺀다', () => {
  assert.deepEqual(stopCards(me, [{ ...a, routes: [] }, c], new Set()).map(x => x.id), ['c']);
});

test('bigPlaces: 가는 길을 넷으로 나눠 구간마다 노선이 많은 역 하나', () => {
  const at = (name: string, hops: number, lines = 1) => ({ name, hops, lines });
  assert.deepEqual(bigPlaces([at('목동', 30), at('교대', 2, 2), at('서초', 4), at('공덕', 20, 4), at('녹사평', 12), at('삼각지', 14, 2), at('마포', 22), at('양평', 28, 1)]),
    ['교대', '삼각지', '공덕', '양평']);
  assert.deepEqual(bigPlaces([at('사당', 9, 2), at('이수', 3, 2)]), ['이수', '사당']);
});

test('routeHubs: 정류장의 버스마다 따로, 맞은편에서 같은 버스가 더 빨리 가는 역은 뺀다', () => {
  const hubs = routeHubs(me, [reach('1', a, '사당', 0.06, 13), reach('2', a, '석수', 0.05, 9), reach('1', a, '인덕원', -0.03, 27), reach('1', b, '인덕원', -0.03, 3),
    reach('2', a, '바로옆', 0.002, 1)]);
  assert.deepEqual(hubs.get('a:1'), ['사당']);
  assert.deepEqual(hubs.get('a:2'), ['석수']);
  assert.deepEqual(hubs.get('b:1'), ['인덕원']);
});

test('routeHubs: 이름이 다른 가까운 정류장에서 훨씬 빨리 가는 역도 돌아온 뒤라 뺀다, 바로 다음 정류장은 상관없다', () => {
  const next = st('n', '다음', 0.002), other = st('o', '다른이름', -0.001);
  const hubs = routeHubs(me, [reach('1', a, '양재', -0.03, 5), reach('1', next, '양재', -0.03, 4), reach('1', a, '종로3가', 0.06, 30), reach('1', other, '종로3가', 0.06, 12)]);
  assert.deepEqual(hubs.get('a:1'), ['양재']);
  assert.deepEqual(hubs.get('o:1'), ['종로3가']);
});

test('busTone: 간선은 파랑, 지선·마을·일반은 초록, 광역·좌석은 빨강', () => {
  assert.deepEqual(['3', '4', '2', '6', '일반버스', '직행좌석버스', '광역급행버스', '농어촌(좌석)버스', '간선버스', '마을버스', null].map(busTone),
    ['blue', 'green', 'green', 'red', 'green', 'red', 'red', 'red', 'blue', 'green', 'blue']);
});

test('routeParts, lineBadge: 버스 번호 뒤의 지역은 따로, 노선은 동그라미에 들어갈 만큼만', () => {
  assert.deepEqual(['11-3안양', '서초03', '541', '마을버스', '2호선'].map(routeParts), [['11-3', '안양'], ['서초03', ''], ['541', ''], ['마을버스', ''], ['2호선', '']]);
  assert.deepEqual(['2호선', '신분당선', '경의중앙선', '인천1호선', 'GTX-A'].map(lineBadge), ['2', '신분당', '경의중앙', '인천1호', 'GTX-A']);
});
