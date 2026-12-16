import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toPicks, searchPicks, picksInArea, pickPlace, splitList, type FoodPick } from '../lib/food-picks.ts';
import picksJson from '../lib/food-picks.json' with { type: 'json' };
import { LANGS } from '../lib/i18n/index.ts';
import { distM } from '../lib/geo.ts';

const PICKS = picksJson as FoodPick[];
const SEOUL_STN = { lng: 126.9723, lat: 37.5547 }, MYEONGDONG = { lng: 126.9857, lat: 37.5609 }, GANGNAM = { lng: 127.0276, lat: 37.4979 };

test('parseCsv: quoted fields keep their commas, quotes and line breaks; a BOM is dropped', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"1,2","say ""hi""\nthere"\r\n'), [['a', 'b'], ['1,2', 'say "hi"\nthere']]);
});

test('splitList: " / " splits, S/M/L and 1/2 stay, full-width brackets before the slash work', () => {
  assert.deepEqual(splitList('A: 1원 (S/M/L) / B: 2원'), ['A: 1원 (S/M/L)', 'B: 2원']);
  assert.deepEqual(splitList('牛饭：16,000韩元（招牌）/ 饺子：9,000韩元'), ['牛饭：16,000韩元（招牌）', '饺子：9,000韩元']);
});

test('splitList: a " / " inside brackets stays in its item', () => {
  assert.deepEqual(splitList('Daily 10:30–21:00 (Last order 20:30 / Closed on Seollal)'), ['Daily 10:30–21:00 (Last order 20:30 / Closed on Seollal)']);
  assert.deepEqual(splitList('A: 1 (Popular / refills) / B: 2'), ['A: 1 (Popular / refills)', 'B: 2']);
  assert.deepEqual(splitList('面：12,000韩元（主打 / 续饭）/ 拌面：12,000韩元/ 豆浆面'), ['面：12,000韩元（主打 / 续饭）', '拌面：12,000韩元', '豆浆面']);
});

test('toPicks: one pick per row with every language, numbers parsed, menu split', () => {
  const rows = [['상호명_KO', '상호명_EN', '상호명_ZH', '상호명_JA', '위도', '경도', '별점', '리뷰수', '전화번호', '전체_메뉴_및_가격_KO'],
    ['가게', 'Shop', '店', '店', '37.5', '126.9', '4.5', '1,234', '02-1', 'A: 1원 / B: 2원']];
  const [p] = toPicks(rows);
  assert.equal(p.id, 'p1');
  assert.deepEqual([p.lat, p.lng, p.rating, p.reviews, p.phone], [37.5, 126.9, 4.5, 1234, '02-1']);
  assert.equal(p.t.en.name, 'Shop');
  assert.deepEqual(p.t.ko.menu, ['A: 1원', 'B: 2원']);
});

test('the shipped picks: 29 (서울역·남대문·명동 19, 경동시장 10), each with coordinates and every language filled', () => {
  assert.equal(PICKS.length, 29);
  for (const p of PICKS) {
    assert.ok(p.lat > 37.5 && p.lat < 37.6 && p.lng > 126.9 && p.lng < 127.1, p.id);
    for (const l of ['ko', 'en', 'zh', 'ja'] as const) for (const k of ['name', 'cat', 'addr', 'hours', 'intro'] as const) assert.ok(p.t[l][k], `${p.id} ${l} ${k}`);
    for (const l of ['ko', 'en', 'zh', 'ja'] as const) assert.ok(p.t[l].menu.length > 0, `${p.id} ${l} menu`);
  }
});

test('searchPicks: a name in any language finds it, wherever I am', () => {
  for (const q of ['명동교자', 'Myeongdong Kyoja', '明洞饺子', 'ミョンドンギョジャ', 'myeongdongkyoja']) {
    assert.ok(searchPicks(PICKS, q, GANGNAM).some(p => p.t.ko.name === '명동교자 본점'), q);
  }
});

test('searchPicks: a food word lists the picks near me only, nearest first', () => {
  const got = searchPicks(PICKS, '맛집', MYEONGDONG);
  assert.ok(got.length >= 10);
  const d = got.map(p => distM(MYEONGDONG, p));
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
  assert.ok(d.every(m => m <= 3000));
  assert.deepEqual(searchPicks(PICKS, 'restaurant', GANGNAM), []);
  assert.ok(searchPicks(PICKS, '美食', SEOUL_STN).length > 0);
  assert.ok(searchPicks(PICKS, 'グルメ', null).length > 0); // no position: still listed
});

test('searchPicks: unrelated words and one letter find nothing', () => {
  assert.deepEqual(searchPicks(PICKS, '경복궁', MYEONGDONG), []);
  assert.deepEqual(searchPicks(PICKS, '명', MYEONGDONG), []);
});

test('picksInArea: around 서울역·회현·명동 that cluster nearest first; elsewhere none', () => {
  const at = picksInArea(PICKS, SEOUL_STN);
  assert.equal(at.length, 19);
  assert.ok(at[0].dist <= at[1].dist && at[0].dist < 400);
  assert.equal(picksInArea(PICKS, { lng: 126.9784, lat: 37.5587 }).length, 19); // 회현역
  assert.deepEqual(picksInArea(PICKS, GANGNAM), []);
  assert.deepEqual(picksInArea(PICKS, { lng: 126.9707, lat: 37.5795 }), []); // 경복궁 서쪽, 1 km 넘게
});

test('picksInArea: at 경동시장·제기동 the 10 market picks only, not the 서울역 ones 7 km away', () => {
  for (const at of [{ lng: 127.039, lat: 37.58 }, { lng: 127.0349, lat: 37.5781 }]) { // 경동시장, 제기동역
    const got = picksInArea(PICKS, at);
    assert.equal(got.length, 10);
    assert.ok(got.every(p => p.dist <= 3000));
  }
  assert.ok(searchPicks(PICKS, 'restaurant', { lng: 127.039, lat: 37.58 }).length === 10);
  assert.ok(searchPicks(PICKS, '경동연탄', GANGNAM).length === 1);
});

test('pickPlace: the search row in the app language with its Korean name and distance', () => {
  const p = PICKS.find(x => x.t.ko.name === '명동교자 본점')!;
  const r = pickPlace(p, 'en', MYEONGDONG);
  assert.equal(r.id, `pick:${p.id}`);
  assert.equal(r.pick, p.id);
  assert.equal(r.name, 'Myeongdong Kyoja Main Branch');
  assert.equal(r.ko, '명동교자 본점');
  assert.ok(r.dist! < 300);
  assert.equal(pickPlace(p, 'ko', null).dist, null);
});
