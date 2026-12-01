import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOUT_APPROVAL_BONUS,
  parseTipInput,
  parseVoteInput,
  scoutScore,
  scoutTierOf,
  shopTierOf,
} from '../lib/food-tier.ts';

test('shopTierOf maps exact 0 / 100 / 1,000 / 10,000 / 100,000 boundaries', () => {
  const t0 = shopTierOf(0);
  assert.equal(t0.level, 1);
  assert.equal(t0.id, 'gem');
  assert.equal(t0.toNext, 100);
  assert.equal(t0.progress, 0);

  const t99 = shopTierOf(99);
  assert.equal(t99.level, 1);
  assert.equal(t99.toNext, 1);

  const t100 = shopTierOf(100);
  assert.equal(t100.level, 2);
  assert.equal(t100.id, 'hot');
  assert.equal(t100.toNext, 900);
  assert.equal(t100.progress, 0);

  const t1000 = shopTierOf(1000);
  assert.equal(t1000.level, 3);
  assert.equal(t1000.id, 'legend');
  assert.equal(t1000.toNext, 9000);

  const t10000 = shopTierOf(10000);
  assert.equal(t10000.level, 4);
  assert.equal(t10000.id, 'master');
  assert.equal(t10000.toNext, 90000);

  const t100000 = shopTierOf(100000);
  assert.equal(t100000.level, 5);
  assert.equal(t100000.id, 'hall');
  assert.equal(t100000.toNext, null);
  assert.equal(t100000.progress, 1);

  // Negative / fractional numbers clamp safely.
  assert.equal(shopTierOf(-5).level, 1);
  assert.equal(shopTierOf(550).progress, 0.5);
});

test('scoutScore & scoutTierOf combine approved picks and received votes on the 5-tier scale', () => {
  assert.equal(scoutScore(2, 60), 2 * SCOUT_APPROVAL_BONUS + 60); // 100
  assert.equal(scoutTierOf(scoutScore(2, 60)).level, 2);
  assert.equal(scoutTierOf(scoutScore(2, 60)).id, 'foodie');

  assert.equal(scoutTierOf(scoutScore(5, 900)).level, 3); // 1,000
  assert.equal(scoutTierOf(scoutScore(10, 99800)).level, 5); // 100,000
});

test('parseVoteInput deduplicates keywords, caps at 3, and strips unknown values', () => {
  const v = parseVoteInput({
    keywords: ['value', 'real', 'value', 'unknown', 'owner', 'nopo'],
    situation: 'solo',
    valueFeel: 'great',
    note: '  사장님이   너무   친절하세요!  ',
  });
  assert.ok(v);
  assert.deepEqual(v.keywords, ['value', 'real', 'owner']);
  assert.equal(v.situation, 'solo');
  assert.equal(v.valueFeel, 'great');
  assert.equal(v.note, '사장님이 너무 친절하세요!');

  // Empty vote (pure +1 recommendation) is valid.
  const bare = parseVoteInput({});
  assert.deepEqual(bare, { keywords: [], situation: null, valueFeel: null, note: null });

  // Over-length note is rejected.
  assert.equal(parseVoteInput({ note: '가'.repeat(161) }), null);
});

test('parseTipInput validates required fields and Korea coordinates', () => {
  const bad = parseTipInput({ name: '', reason: '짧음' });
  assert.equal(bad.ok, false);

  const ok = parseTipInput({
    name: '할매국밥',
    address: '서울 종로구 123',
    lat: 37.57,
    lng: 126.98,
    reason: '사장님이 매일 새벽 직접 육수 끓이시고 7,000원에 푸짐하게 주세요.',
    signatureMenu: '순대국밥 7,000원',
    ownerPoint: '혼밥 손님한테 항상 따뜻하게 말 걸어주심',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.name, '할매국밥');
    assert.equal(ok.value.lat, 37.57);
  }

  // Out-of-Korea coords become null rather than corrupting map bounds.
  const noCoord = parseTipInput({
    name: '골목식당',
    reason: '정말 정직하게 장사하시는 숨은 동네 맛집입니다!',
    lat: 0,
    lng: 0,
  });
  assert.equal(noCoord.ok, true);
  if (noCoord.ok) {
    assert.equal(noCoord.value.lat, null);
    assert.equal(noCoord.value.lng, null);
  }
});
