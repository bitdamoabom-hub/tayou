import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRecent, parseRecent, pushRecent, MAX_RECENT } from '../lib/recent-places.ts';
import type { Place } from '../lib/attractions.ts';

const pl = (id: string, name = `장소${id}`): Place => ({
  id, name, addr: '서울', cat: '관광명소', lng: 126.98, lat: 37.56, dist: 120,
});

test('pushRecent: prepends, deduplicates by id, caps at MAX_RECENT, ignores me', () => {
  let list: Place[] = [];
  for (let i = 1; i <= MAX_RECENT + 2; i++) list = pushRecent(list, pl(String(i)));
  assert.equal(list.length, MAX_RECENT);
  assert.equal(list[0].id, String(MAX_RECENT + 2));
  assert.equal(list[0].dist, null);

  list = pushRecent(list, pl(String(MAX_RECENT)));
  assert.equal(list.length, MAX_RECENT);
  assert.equal(list[0].id, String(MAX_RECENT));

  const before = list.map(x => x.id);
  list = pushRecent(list, pl('me', '현재 위치'));
  assert.deepEqual(list.map(x => x.id), before);
});

test('parseRecent: drops malformed items and invalid JSON', () => {
  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent('{bad'), []);
  const raw = JSON.stringify([
    pl('a', '경복궁'),
    { id: 'me', name: '현재 위치', lng: 127, lat: 37.5 },
    { id: 'bad', name: 'x', lng: 'nope', lat: 37.5 },
    pl('a', '중복'),
    { id: 'b', name: '명동역', ko: '명동', lng: 126.985, lat: 37.561, pick: 'p1' },
  ]);
  const out = parseRecent(raw);
  assert.deepEqual(out.map(x => x.id), ['a', 'b']);
  assert.equal(out[0].dist, null);
  assert.equal(out[1].ko, '명동');
  assert.equal(out[1].pick, 'p1');
});

test('최근 장소: 홈에서 지도로 넘긴 목적지(to:)는 다시 저장하지 않고, 이미 저장된 것도 빼기', () => {
  const list = pushRecent([], pl('sub:강남', '강남역'));
  assert.deepEqual(pushRecent(list, pl('to:127.02,37.49', '강남역')).map(x => x.id), ['sub:강남']);
  assert.deepEqual(parseRecent(JSON.stringify([pl('to:127.02,37.49', '강남역'), pl('sub:강남', '강남역')])).map(x => x.id), ['sub:강남']);
});

test('최근 장소: 화면이 영어일 때 저장한 이름·분류는 한국어로', () => {
  const out = parseRecent(JSON.stringify([
    { ...pl('spot:bukchon', 'Bukchon Hanok Village'), ko: '북촌한옥마을', cat: '' },
    { ...pl('att:P1', 'Seoul Forest'), ko: '서울숲', cat: 'Attraction' },
    { ...pl('sub:강남', 'Gangnam'), cat: 'Subway' },
    { ...pl('att:P2', 'Coex'), cat: '관광명소' }, // no Korean name kept: stays, can be removed
  ]));
  assert.deepEqual(out.map(x => [x.name, x.cat]), [['북촌한옥마을', ''], ['서울숲', ''], ['강남역', ''], ['Coex', '관광명소']]);
});

test('dropRecent: 하나만 지우고 나머지는 그대로', () => {
  const list = [pl('a'), pl('b'), pl('c')];
  assert.deepEqual(dropRecent(list, 'b').map(x => x.id), ['a', 'c']);
  assert.deepEqual(dropRecent(list, 'zzz').map(x => x.id), ['a', 'b', 'c']);
});
