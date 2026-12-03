// 길찾기 관광지 검색: 서울시 관광 명소 데이터 다루기 (lib/attractions.ts). Plan: docs/superpowers/plans/2026-11-27-attraction-search.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillMissing, fromKakao, geocodeQueries, likePattern, mergePlaces, nearAttractions, pickName, placeCode, subwayShort, toRows, type NearRow, type Place, type RawAttraction } from '../lib/attractions.ts';

const raw = (lang: string, prefix: string, name: string, addr: string): RawAttraction => ({
  POST_URL: `https://x.visitseoul.net/attractions/63SkyPicnic/${prefix}P5pejiz?utm_source=seoulopendata`, LANG_CODE_ID: lang, POST_SJ: ` ${name} `,
  ADDRESS: ` ${addr} `, NEW_ADDRESS: '', CMMN_USE_TIME: '10:00-22:00\r\n', CMMN_RSTDE: '', SUBWAY_INFO: '', TAG: '',
});
const five = [raw('ko', 'KO', '63 스카이피크닉', '서울 영등포구 여의도동 60'), raw('en', 'EN', '63 Sky Picnic', '50 63-ro, Yeongdeungpo-gu, Seoul'),
  raw('ja', 'JP', '63スカイピクニック', 'ソウル市'), raw('zh-CN', 'CN', '63天空野餐', '首尔市'), raw('zh-TW', 'TC', '63天空野餐繁', '首爾特別市')];

test('placeCode: language prefix off, query off', () => {
  assert.equal(placeCode('https://korean.visitseoul.net/attractions/63SkyPicnic/KOP5pejiz?utm_source=x'), 'P5pejiz');
  assert.equal(placeCode('https://english.visitseoul.net/attractions/63SkyPicnic/ENP5pejiz'), 'P5pejiz');
});

test('toRows: one place, five languages, trimmed', () => {
  const m = toRows(five);
  assert.equal(m.size, 1);
  const rows = m.get('P5pejiz')!;
  assert.equal(rows.length, 5);
  assert.equal(rows[0].name, '63 스카이피크닉');
  assert.equal(rows[0].useTime, '10:00-22:00');
  assert.equal(rows[0].url, 'https://x.visitseoul.net/attractions/63SkyPicnic/KOP5pejiz');
});

test('geocodeQueries: Seoul Korean address first, then ko name, then en name', () => {
  assert.deepEqual(geocodeQueries(toRows(five).get('P5pejiz')!), [
    { kind: 'address', q: '서울 영등포구 여의도동 60' }, { kind: 'keyword', q: '63 스카이피크닉' }, { kind: 'keyword', q: '63 Sky Picnic' }]);
  // no Korean row, but the English row carries a Korean address
  const noKo = toRows([raw('en', 'EN', 'Euljiro Luggage', '서울 중구 을지로3가 347-3')]).get('P5pejiz')!;
  assert.deepEqual(geocodeQueries(noKo), [{ kind: 'address', q: '서울 중구 을지로3가 347-3' }, { kind: 'keyword', q: 'Euljiro Luggage' }]);
});

test('geocodeQueries: 서울 밖 주소도 주소로 먼저 찾는다 (서울대공원은 과천)', () => {
  const rows = toRows([raw('ko', 'KO', '서울대공원', '경기 과천시 막계동 159-1')]).get('P5pejiz')!;
  assert.deepEqual(geocodeQueries(rows)[0], { kind: 'address', q: '경기 과천시 막계동 159-1' });
});

test('pickName: zh shows zh-CN, falls back to zh-TW, en, ko', () => {
  const r = (lang: string) => ({ lang });
  assert.equal(pickName([r('ko'), r('en'), r('zh-TW'), r('zh-CN')], 'zh').lang, 'zh-CN');
  assert.equal(pickName([r('ko'), r('en'), r('zh-TW')], 'zh').lang, 'zh-TW');
  assert.equal(pickName([r('ko'), r('en')], 'ja').lang, 'en');
  assert.equal(pickName([r('ko')], 'en').lang, 'ko');
  assert.equal(pickName([r('ja')], 'ko').lang, 'ja');
});

test('likePattern escapes wildcards', () => {
  assert.equal(likePattern('63%_\\'), '%63\\%\\_\\\\%');
  assert.equal(likePattern(' 경복궁 '), '%경복궁%');
});

test('mergePlaces: attractions first, same place from Kakao once, Kakao failing alone still answers', () => {
  const p = (id: string, name: string, lng: number): Place => ({ id, name, addr: '', cat: '', lng, lat: 37.5796, dist: null });
  const att = p('att:1', '경복궁', 126.977);
  const out = mergePlaces([att], [p('k1', '경복궁', 126.9775), p('k2', '경복궁 주차장', 126.9772), p('k3', '경복궁', 127.1)]);
  assert.deepEqual(out!.map(x => x.id), ['att:1', 'k2', 'k3']); // the 경복궁 ~45 m away is the same place; one 11 km away is not
  assert.equal(mergePlaces([], null), null);
  assert.deepEqual(mergePlaces([att], null)!.map(x => x.id), ['att:1']);
  assert.deepEqual(mergePlaces([], []), []);
});

test('mergePlaces: an attraction shown in Japanese still swallows Kakao\'s Korean-named copy, and keeps its Korean name for the detail panel', () => {
  const att = { id: 'att:1', name: 'キョンボックン(景福宮)', ko: '경복궁', addr: '', cat: '', lng: 126.977, lat: 37.5796, dist: null };
  const out = mergePlaces([att], [{ id: 'k1', name: '경복궁', addr: '', cat: '', lng: 126.9775, lat: 37.5796, dist: null }])!;
  assert.deepEqual(out.map(x => x.id), ['att:1']);
  assert.equal(out[0].ko, '경복궁');
});

test('fromKakao: subway stations (SW8) dropped, others mapped', () => {
  const docs = [
    { id: '1', place_name: '사당역 2호선', category_group_code: 'SW8', category_group_name: '지하철역', x: '126.98', y: '37.47', road_address_name: '', address_name: 'a', distance: '120' },
    { id: '2', place_name: '사당역 스타벅스', category_group_code: 'CE7', category_group_name: '카페', x: '126.98', y: '37.47', road_address_name: 'r', address_name: 'a', distance: '' },
  ];
  const out = fromKakao(docs);
  assert.deepEqual(out.map(p => p.id), ['2']);
  assert.equal(out[0].dist, null);
  assert.equal(out[0].cat, '카페');
  assert.equal(out[0].addr, 'r');
});

// 도착지 근처 볼거리 (/api/places/near)
const at = { lng: 126.977, lat: 37.5796 };
const north = (m: number) => at.lat + m / 111_320;
const row = (code: string, lang: string, name: string, m: number): NearRow => ({ code, lang, name, use_time: null, closed: null, lng: at.lng, lat: north(m) });

test('near: within 1 km, nearest first', () => {
  const got = nearAttractions([row('c', 'ko', '먼 곳', 1500), row('b', 'ko', '팔백', 800), row('a', 'ko', '삼백', 300)], at, 'ko');
  assert.deepEqual(got.map(p => p.name), ['삼백', '팔백']);
  assert.ok(got.every(p => Number.isInteger(p.dist)));
  assert.equal(got[0].dist, 300);
});

test('near: at most 8', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(`c${i}`, 'ko', `곳${i}`, 200 + i * 50));
  const got = nearAttractions(rows, at, 'ko');
  assert.equal(got.length, 8);
  assert.deepEqual(got.map(p => p.code), ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
});

test('near: name in my language, Korean when missing', () => {
  const got = nearAttractions([row('a', 'ko', '북촌', 300), row('a', 'en', 'Bukchon', 300), row('b', 'ko', '서촌', 400)], at, 'en');
  assert.deepEqual(got.map(p => p.name), ['Bukchon', '서촌']);
});

test('near: skips the destination itself', () => {
  assert.deepEqual(nearAttractions([row('a', 'ko', '경복궁', 30), row('b', 'ko', '북촌', 300)], at, 'ko').map(p => p.name), ['북촌']);
});

test('near: none nearby gives empty', () => {
  assert.deepEqual(nearAttractions([row('a', 'ko', '멀리', 2000), row('b', 'ko', '더 멀리', 5000)], at, 'ko'), []);
});

// 지도 탭 근처 갈만한 곳 (/api/places/near?mine=1)
test('near mine: 2 km, the place I am at included', () => {
  assert.deepEqual(nearAttractions([row('a', 'ko', '여기', 30), row('b', 'ko', '천팔백', 1800), row('c', 'ko', '멀리', 2500)], at, 'ko', 2000, 5, 0).map(p => p.name), ['여기', '천팔백']);
});

test('subwayShort: the way from the station, no distance or bus after it', () => {
  assert.equal(subwayShort('지하철 3호선 안국역 2번 출구, 780m'), '지하철 3호선 안국역 2번 출구');
  assert.equal(subwayShort('Subway Suin Bundang Line  Seoul Forest Station  Exit 3,  699m'), 'Subway Suin Bundang Line Seoul Forest Station Exit 3');
  assert.equal(subwayShort('Subway Line 3, Gyeongbokgung Station, Exit 3 → transfer to Bus 1711'), 'Subway Line 3, Gyeongbokgung Station, Exit 3');
  assert.equal(subwayShort('지하철 3호선 경복궁역 3번출구에서 1711번 환승 후 예능교회 하차'), '지하철 3호선 경복궁역 3번출구');
  assert.equal(subwayShort('地铁3号线景福宫站3号出口，换乘1711路'), '地铁3号线景福宫站3号出口');
  assert.equal(subwayShort(null), '');
});

test('subwayShort: the first station only', () => {
  assert.equal(subwayShort('지하철 2호선 삼성역 6번출구, 274m / 9호선 봉은사역 7번출구'), '지하철 2호선 삼성역 6번출구');
  assert.equal(subwayShort('Subway Lines 1/2, City Hall Station, Exit 4, 200m Subway Line 2, Euljiro 1(il)-ga Station, Exit 1-1'), 'Subway Lines 1/2, City Hall Station, Exit 4');
});

test('fillMissing: adds only the languages the API left out', () => {
  const places = toRows([raw('ko', 'KO', '서대문독립공원', '서울 서대문구 현저동 101')]);
  const f = { name: 'Seodaemun Independence Park', addr: 'Hyeonjeo-dong', useTime: '24 hours', closed: '', subwayInfo: 'Line 3' };
  fillMissing(places, { P5pejiz: { en: f, ko: { ...f, name: '덮어쓰면 안 됨' } }, P9: { en: f } });
  const list = places.get('P5pejiz')!;
  assert.deepEqual(list.map(r => [r.lang, r.name]), [['ko', '서대문독립공원'], ['en', 'Seodaemun Independence Park']]);
  assert.equal(list[1].url, list[0].url);
  assert.equal(places.has('P9'), false);
});
