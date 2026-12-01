import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOUT_APPROVAL_BONUS,
  aggregatePick,
  againRate,
  defaultNeed,
  isVerified,
  judgeQueue,
  kstDayStartUtc,
  lunchLeftMin,
  needBadges,
  parseNewShop,
  parseRecInput,
  similarName,
  visibleInLists,
  walkMinutes,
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

// 맛집 1단계 (plan 2026-12-02-hidden-gems-phase1, Task 1)
test('parseRecInput keeps voted needs only, max 3, requires verdict', () => {
  assert.deepEqual(parseRecInput({ needs: ['value', 'hidden', 'lunch', 'owner', 'local'], verdict: 'again', menu: ' 제육 ', note: '' }),
    { needs: ['value', 'lunch', 'owner'], verdict: 'again', menu: '제육', note: null });
  assert.equal(parseRecInput({ needs: ['value'] }), null);
  assert.equal(parseRecInput({ needs: [], verdict: 'again', menu: 'x'.repeat(61) }), null);
  assert.equal(parseRecInput({ needs: [], verdict: 'again', note: 'x'.repeat(161) }), null);
});

test('parseNewShop validates name, Korea bounds and kakao id', () => {
  assert.equal(parseNewShop({ name: '', lat: 37.5, lng: 127 }).ok, false);
  assert.equal(parseNewShop({ name: '국밥', lat: 10, lng: 127 }).ok, false);
  assert.equal(parseNewShop({ name: '국밥', lat: 37.5, lng: 127, kakaoId: 'abc' }).ok, false);
  const ok = parseNewShop({ name: ' 국밥 ', lat: 37.5, lng: 127, kakaoId: '12345' });
  assert.ok(ok.ok && ok.value.name === '국밥' && ok.value.kakaoId === '12345' && ok.value.address === '');
});

test('needBadges: 30% rule, hidden only when verified and trust <= 30, none at 0 recs', () => {
  assert.deepEqual(needBadges({ value: 3, lunch: 2, owner: 1 }, 10, 40, true), ['value']);
  assert.deepEqual(needBadges({ value: 3 }, 10, 30, true), ['value', 'hidden']);
  assert.deepEqual(needBadges({ value: 3 }, 10, 30, false), ['value']);
  assert.deepEqual(needBadges({}, 0, 0, true), ['hidden']);
  assert.deepEqual(needBadges({ value: 1 }, 0, 0, false), []);
});

test('againRate rounds and returns null on empty', () => {
  assert.equal(againRate(0, 0), null);
  assert.equal(againRate(2, 3), 67);
});

test('isVerified: legacy picks are verified, creator does not count, needs 2 others', () => {
  assert.equal(isVerified(null, []), true);
  assert.equal(isVerified(7, [7, 8]), false);
  assert.equal(isVerified(7, [7, 8, 8, 9]), true);
});

test('aggregatePick: trust = distinct recommenders ∪ agree judges', () => {
  const r = aggregatePick(
    [{ userId: 1, needs: ['value'], verdict: 'again', menu: '제육' }, { userId: 2, needs: ['value', 'lunch'], verdict: 'no', menu: '제육' }],
    [{ userId: 2, verdict: 'agree' }, { userId: 3, verdict: 'agree' }, { userId: 4, verdict: 'nope' }],
    { verified: true, uid: 3 });
  assert.equal(r.trust, 3);
  assert.deepEqual(r.needs, ['value', 'lunch', 'hidden']);
  assert.equal(r.againRate, 60); // again 1 + agree 2 of 5 rows
  assert.equal(r.topMenu, '제육');
  assert.equal(r.myRec, null);
  assert.equal(r.myJudgment, 'agree');
});

test('walkMinutes, defaultNeed, lunchLeftMin, kstDayStartUtc use KST', () => {
  assert.equal(walkMinutes(0), 1);
  assert.equal(walkMinutes(600), 10); // 600*1.3/80 = 9.75
  assert.equal(defaultNeed(new Date('2026-12-02T02:30:00Z')), 'lunch'); // 11:30 KST
  assert.equal(defaultNeed(new Date('2026-12-02T05:00:00Z')), 'value'); // 14:00 KST
  assert.equal(lunchLeftMin(new Date('2026-12-02T04:04:00Z')), 56); // 13:04 KST
  assert.equal(lunchLeftMin(new Date('2026-12-02T01:59:00Z')), null); // 10:59 KST
  assert.equal(kstDayStartUtc(new Date('2026-12-02T14:59:00Z')).toISOString(), '2026-12-01T15:00:00.000Z'); // 23:59 KST
  assert.equal(kstDayStartUtc(new Date('2026-12-02T15:00:00Z')).toISOString(), '2026-12-02T15:00:00.000Z'); // 00:00 KST
});

test('similarName ignores spaces/case and matches containment or shared bigrams', () => {
  assert.equal(similarName('을지 골목 백반', '을지골목백반집'), true);
  assert.equal(similarName('바지락 칼국수', '2층 바지락칼국수'), true);
  assert.equal(similarName('돈가스', '쌀국수'), false);
});

test('judgeQueue: drops excluded, unverified first then nearest, caps at left', () => {
  const c = [{ id: 1, verified: true, dist: 100 }, { id: 2, verified: false, dist: 900 }, { id: 3, verified: true, dist: 50 }, { id: 4, verified: false, dist: 10 }];
  assert.deepEqual(judgeQueue(c, new Set([4]), 2).map(x => x.id), [2, 3]);
  assert.deepEqual(judgeQueue(c, new Set(), 0), []);
});

test('visibleInLists hides unverified', () => {
  assert.equal(visibleInLists({ verified: false }), false);
  assert.equal(visibleInLists({ verified: true }), true);
});
