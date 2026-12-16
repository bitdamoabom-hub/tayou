import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareExpressVsAllStop,
  hacksForContext,
  roundtripArexBudget,
} from '../lib/travel/travel-hacks.ts';

test('roundtripArexBudget computes exact T1 surplus and T2 top-up for ₩15,000 preloaded T-money', () => {
  const t1 = roundtripArexBudget('T1');
  assert.equal(t1.oneWayKrw, 4750);
  assert.equal(t1.roundTripKrw, 9500);
  assert.equal(t1.fitsInPreloaded, true);
  assert.equal(t1.surplusKrw, 500);
  assert.equal(t1.shortfallKrw, 0);
  assert.equal(t1.recommendedTopUpKrw, 0);

  const t2 = roundtripArexBudget('T2');
  assert.equal(t2.oneWayKrw, 5350);
  assert.equal(t2.roundTripKrw, 10700);
  assert.equal(t2.fitsInPreloaded, false);
  assert.equal(t2.surplusKrw, 0);
  assert.equal(t2.shortfallKrw, 700);
  assert.equal(t2.recommendedTopUpKrw, 1000);
});

test('compareExpressVsAllStop recommends All-Stop when Express wait is long', () => {
  // T1: Express 43m (wait 28m -> 71m) vs All-Stop 59m (wait 6m -> 65m): All-Stop arrives 6m EARLIER and saves ₩8,250!
  const better = compareExpressVsAllStop('T1', 28, 6);
  assert.ok(better);
  assert.equal(better.allstopBetter, true);
  assert.equal(better.savedKrw, 8250);
  assert.equal(better.extraMinForAllStop, -6);

  // T2: Express leaving in 5m (56m total) vs All-Stop in 8m (74m total): Express is genuinely faster.
  const expressWins = compareExpressVsAllStop('T2', 5, 8);
  assert.ok(expressWins);
  assert.equal(expressWins.allstopBetter, false);
  assert.equal(expressWins.savedKrw, 7650);

  // Invalid inputs return null safely
  assert.equal(compareExpressVsAllStop('T1', null, 5), null);
  assert.equal(compareExpressVsAllStop('T1', -1, 5), null);
});

test('hacksForContext returns curated non-empty lists per context', () => {
  assert.equal(hacksForContext('airport')[0].id, 'roundtrip');
  assert.equal(hacksForContext('city')[0].id, 'bus_tag');
  assert.equal(hacksForContext('kit').length, 7);
});
