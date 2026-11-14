import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkMinFromDist, previewSource } from '../lib/nearby.ts';

test('walkMinFromDist: x1.3 path, 75m/min, +2 for subway platform, clamped 1..30', () => {
  assert.equal(walkMinFromDist(520, true), 12); // ceil(520*1.3/75)=10, +2
  assert.equal(walkMinFromDist(520, false), 10);
  assert.equal(walkMinFromDist(0, false), 1);
  assert.equal(walkMinFromDist(5000, true), 30);
});

test('previewSource: login favorites first, then location state', () => {
  assert.equal(previewSource({ loggedIn: true, favCount: 2, geo: 'denied' }), 'favorite');
  assert.equal(previewSource({ loggedIn: false, favCount: 2, geo: 'granted' }), 'nearby');
  assert.equal(previewSource({ loggedIn: true, favCount: 0, geo: 'granted' }), 'nearby');
  assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'prompt' }), 'ask');
  assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'unsupported' }), 'search');
  assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'denied' }), 'search');
  assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'unknown' }), 'wait');
});
