import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFavPatch, parseBusFavPost, parseSubwayFavPost, parseFavOrder, moveItem, fitFavorites, localMoveDone, MAX_FAVORITES } from '../lib/favorites-input.ts';

test('MAX_FAVORITES is 8', () => assert.equal(MAX_FAVORITES, 8));

test('parseFavPatch: trims alias, empty clears, >12 rejected', () => {
  assert.deepEqual(parseFavPatch({ alias: '  집 앞 ' }), { ok: true, value: { alias: '집 앞' } });
  assert.deepEqual(parseFavPatch({ alias: '' }), { ok: true, value: { alias: null } });
  assert.equal(parseFavPatch({ alias: 'ㄱ'.repeat(13) }).ok, false);
});

test('parseFavPatch: walkMin integer 1..30 or null; pinnedRoute positive integer or null', () => {
  assert.deepEqual(parseFavPatch({ walkMin: 7, pinnedRoute: 200000085 }), { ok: true, value: { walkMin: 7, pinnedRoute: 200000085 } });
  assert.deepEqual(parseFavPatch({ walkMin: null }), { ok: true, value: { walkMin: null } });
  for (const bad of [0, 31, 2.5, '7']) assert.equal(parseFavPatch({ walkMin: bad }).ok, false, String(bad));
  assert.equal(parseFavPatch({ pinnedRoute: -1 }).ok, false);
  assert.equal(parseFavPatch(null).ok, false);
});

test('parseBusFavPost: 1..8 stops, region gg|seoul, id 6-12 digits, optional fields checked', () => {
  assert.deepEqual(parseBusFavPost({ stops: [{ region: 'gg', id: '206000123', alias: '회사', walkMin: 5 }] }),
    { ok: true, value: [{ region: 'gg', id: '206000123', alias: '회사', walkMin: 5 }] });
  for (const bad of [{ stops: [] }, { stops: Array(9).fill({ region: 'gg', id: '206000123' }) }, { stops: [{ region: 'busan', id: '206000123' }] },
    { stops: [{ region: 'gg', id: '12ab' }] }, { stops: [{ region: 'gg', id: '206000123', walkMin: 99 }] }, null, {}])
    assert.equal(parseBusFavPost(bad).ok, false, JSON.stringify(bad));
});

test('parseSubwayFavPost: non-empty name up to 30 chars', () => {
  assert.deepEqual(parseSubwayFavPost({ name: ' 역삼 ' }), { ok: true, value: { name: '역삼' } });
  for (const bad of [{}, { name: '' }, { name: 'ㄱ'.repeat(31) }, null]) assert.equal(parseSubwayFavPost(bad).ok, false);
});

test('fitFavorites: keeps account values for existing keys, caps at 8, reports the rest', () => {
  const k = (s: string) => s;
  assert.deepEqual(fitFavorites(['a', 'b'], ['b', 'c'], k), { add: ['c'], skipped: [] });
  assert.deepEqual(fitFavorites(['1', '2', '3', '4', '5', '6', '7'], ['x', 'y'], k), { add: ['x'], skipped: ['y'] });
  assert.deepEqual(fitFavorites(['1', '2', '3', '4', '5', '6', '7', '8'], ['x'], k), { add: [], skipped: ['x'] });
  assert.deepEqual(fitFavorites([], ['x', 'x'], k), { add: ['x'], skipped: [] });
});

test('localMoveDone: clear device favorites unless the move can still succeed later', () => {
  for (const st of [200, 400, 409]) assert.equal(localMoveDone(st), true, String(st)); // taken, unusable, or no room
  for (const st of [null, 401, 500, 502]) assert.equal(localMoveDone(st), false, String(st)); // offline, logged out, server down
});

test('parseFavOrder: 1..8 distinct non-empty keys up to 40 chars', () => {
  assert.deepEqual(parseFavOrder({ order: ['seoul:111', 'gg:222'] }), { ok: true, value: ['seoul:111', 'gg:222'] });
  assert.equal(parseFavOrder({ order: [] }).ok, false);
  assert.equal(parseFavOrder({ order: Array.from({ length: 9 }, (_, i) => `k${i}`) }).ok, false);
  assert.equal(parseFavOrder({ order: ['a', 'a'] }).ok, false);
  assert.equal(parseFavOrder({ order: ['a', ''] }).ok, false);
  assert.equal(parseFavOrder({ order: ['a', 3] }).ok, false);
  assert.equal(parseFavOrder({ order: ['x'.repeat(41)] }).ok, false);
  assert.equal(parseFavOrder(null).ok, false);
});

test('moveItem: swaps with the neighbor; null past either end', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c'], 1, -1), ['b', 'a', 'c']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 1, 1), ['a', 'c', 'b']);
  assert.equal(moveItem(['a', 'b', 'c'], 0, -1), null);
  assert.equal(moveItem(['a', 'b', 'c'], 2, 1), null);
});
