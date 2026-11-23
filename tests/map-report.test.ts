import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inArea, kindLabel, parsePostInput, spotEnds } from '../lib/community.ts';

const base = { place: 'dong:1165010800', placeName: '서초동', category: 'parking', title: '인도 위 불법 주차', body: '', at: { lat: 37.49, lng: 127.01 }, spot: '서초동 1688-6 앞' };

test('parsePostInput: a map report needs a title and an event location; the body may be empty', () => {
  const r = parsePostInput(base);
  assert.ok(r.ok);
  assert.deepEqual([r.value.at, r.value.body, r.value.spot, r.value.title], [{ lat: 37.49, lng: 127.01 }, '', '서초동 1688-6 앞', '인도 위 불법 주차']);
  assert.equal(parsePostInput({ ...base, at: null }).ok, false);
  assert.equal(parsePostInput({ ...base, title: '' }).ok, false);
  assert.equal(parsePostInput({ ...base, title: 'x'.repeat(41) }).ok, false);
  assert.equal(parsePostInput({ ...base, spot: 'x'.repeat(61) }).ok, false);
  assert.deepEqual(parsePostInput({ ...base, title: '010-1234-5678 연락' }), { ok: false, error: '전화번호·링크·계좌번호와 욕설은 쓸 수 없어요.' });
});

test('parsePostInput: the event location must be a real point in 서울·경기·인천', () => {
  assert.equal(parsePostInput({ ...base, at: { lat: 35.1, lng: 129.0 } }).ok, false); // 부산
  assert.equal(parsePostInput({ ...base, at: { lat: 127.01, lng: 37.49 } }).ok, false); // swapped
  assert.equal(parsePostInput({ ...base, at: { lat: NaN, lng: 127 } }).ok, false);
  assert.equal(parsePostInput({ ...base, at: { lat: '37.49', lng: 127.01 } }).ok, false);
});

test('parsePostInput: the old categories still post without a location', () => {
  const r = parsePostInput({ place: 'subway_station:시청', placeName: '시청', category: 'news', title: '시청역 공사', body: '3번 출구 막혔어요' });
  assert.ok(r.ok && r.value.at === null && r.value.spot === null);
});

test('spotEnds: map reports leave the map after their hours; the old categories stay', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  assert.equal(spotEnds('parking', now)?.toISOString(), '2026-11-21T00:00:00.000Z');
  assert.equal(spotEnds('hazard', now)?.toISOString(), '2026-11-23T00:00:00.000Z');
  assert.equal(spotEnds('found', now)?.toISOString(), '2026-12-04T00:00:00.000Z');
  assert.equal(spotEnds('news', now), null);
});

test('inArea: 서울·경기·인천 (islands too), not 부산', () => {
  assert.ok(inArea({ lat: 37.5665, lng: 126.978 })); // 서울시청
  assert.ok(inArea({ lat: 37.4563, lng: 126.7052 })); // 인천시청
  assert.ok(inArea({ lat: 37.48, lng: 126.0 }));
  assert.ok(!inArea({ lat: 35.18, lng: 129.07 }));
});

test('kindLabel: map report kinds and the old categories by one name', () => {
  assert.equal(kindLabel('stop_issue'), '정류장 문제');
  assert.equal(kindLabel('food'), '맛집·카페');
  assert.equal(kindLabel('boarding'), '승하차 불편');
  assert.equal(kindLabel('lost'), '분실물'); // older posts keep their name
  assert.equal(kindLabel('??'), '이야기');
});
