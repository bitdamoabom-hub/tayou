import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestClimateTier, recommendTransitCard, roundTopUp } from '../lib/transit-card.ts';

test('bestClimateTier maps 1–7 days to official Seoul tourist pass tiers', () => {
  assert.deepEqual(bestClimateTier(1), { passDays: 1, price: 5000 });
  assert.deepEqual(bestClimateTier(2), { passDays: 2, price: 8000 });
  assert.deepEqual(bestClimateTier(3), { passDays: 3, price: 10000 });
  assert.deepEqual(bestClimateTier(4), { passDays: 5, price: 15000 });
  assert.deepEqual(bestClimateTier(5), { passDays: 5, price: 15000 });
  assert.deepEqual(bestClimateTier(7), { passDays: 7, price: 20000 });
});

test('3-day Seoul trip with 4 rides/day + airport return clearly wins with Climate Card', () => {
  const res = recommendTransitCard({ days: 3, ridesPerDay: 4, outsideSeoul: false, airportReturn: true, wantPrepaid: false });
  assert.equal(res.winner, 'climate');
  assert.equal(res.climateTier.passDays, 3);
  assert.equal(res.costs.climate, 13000); // 3,000 card + 10,000 pass
  assert.equal(res.costs.tmoney, 26050);  // 3,000 card + 12*1,550 (18,600) + 4,450 AREX
  assert.equal(res.climateSavings, 13050);
  assert.match(res.buyCardKo, /기후동행카드/);
  assert.match(res.buyCardKo, /3일권/);
});

test('Light 1-day Seoul trip (2 rides, no airport return) wins with T-money', () => {
  const res = recommendTransitCard({ days: 1, ridesPerDay: 2, outsideSeoul: false, airportReturn: false, wantPrepaid: false });
  assert.equal(res.winner, 'tmoney');
  assert.equal(res.costs.tmoney, 6100); // 3,000 + 3,100
  assert.equal(res.costs.climate, 8000); // 3,000 + 5,000
  assert.equal(res.suggestedTopUp, 5000);
});

test('Outside Seoul trips disqualify Climate Card and recommend T-money or WOWPASS', () => {
  const tm = recommendTransitCard({ days: 5, ridesPerDay: 6, outsideSeoul: true, airportReturn: true, wantPrepaid: false });
  assert.equal(tm.climateEligible, false);
  assert.equal(tm.costs.climate, null);
  assert.equal(tm.winner, 'tmoney');

  const wp = recommendTransitCard({ days: 5, ridesPerDay: 6, outsideSeoul: true, airportReturn: true, wantPrepaid: true });
  assert.equal(wp.winner, 'wowpass');
});

test('Heavy Seoul trip with wantPrepaid still picks Climate Card and flags pairWowpass tip', () => {
  const res = recommendTransitCard({ days: 5, ridesPerDay: 6, outsideSeoul: false, airportReturn: true, wantPrepaid: true });
  assert.equal(res.winner, 'climate');
  assert.equal(res.pairWowpass, true);
  assert.ok(res.climateSavings > 30000);
});

test('roundTopUp rounds up cleanly to nearest 1,000 KRW with 5,000 floor', () => {
  assert.equal(roundTopUp(3100), 5000);
  assert.equal(roundTopUp(18600), 19000);
  assert.equal(roundTopUp(23050), 24000);
});
