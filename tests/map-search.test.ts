import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeHits } from '../lib/map-search.ts';

test('mergeHits: subway 3, places 3, then every stop', () => {
  const h = mergeHits(['s1', 's2', 's3', 's4'], ['p1', 'p2', 'p3', 'p4'], ['b1', 'b2'])!;
  assert.deepEqual(h.map(x => `${x.kind}:${x.v}`), ['subway:s1', 'subway:s2', 'subway:s3', 'place:p1', 'place:p2', 'place:p3', 'bus:b1', 'bus:b2']);
});

test('mergeHits: null means not searched; a failed or short source just drops out', () => {
  assert.equal(mergeHits(null, null, null), null);
  assert.deepEqual(mergeHits(['강남'], null, null)!.map(x => x.kind), ['subway']); // 1 letter: only subway searched
  assert.deepEqual(mergeHits([], null, ['b'])!.map(x => x.kind), ['bus']);        // places API failed
  assert.deepEqual(mergeHits([], [], []), []);                                    // searched, nothing found
});
