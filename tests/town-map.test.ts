import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, liveCount, readLayers, storyKinds, TOWN_LAYERS } from '../lib/community.ts';

test('storyKinds: a kind chip shows only that kind, 교통 제보 none, 전체 every kind a post can take', () => {
  assert.deepEqual(storyKinds('food'), ['food']);
  assert.deepEqual(storyKinds('report'), []);
  assert.deepEqual(storyKinds('all'), Object.keys(CATEGORIES));
  assert.deepEqual(storyKinds('lost'), []); // old kinds have no pin color or icon
});

test('readLayers: saved switches, anything broken falls back to all on', () => {
  assert.deepEqual(readLayers(null), TOWN_LAYERS);
  assert.deepEqual(readLayers('not json'), TOWN_LAYERS);
  assert.deepEqual(readLayers('[1,2]'), TOWN_LAYERS);
  assert.deepEqual(readLayers('{"story":false,"spot":true,"stop":false}'), { story: false, spot: true, stop: false, acc: true }); // saved before 사고·통제: on
  assert.deepEqual(readLayers('{"story":0,"stop":false,"acc":false}'), { story: true, spot: true, stop: false, acc: false }); // only real booleans count
});

test('liveCount: 교통 제보 lines plus live map reports', () => {
  assert.equal(liveCount(3, 2), 5);
  assert.equal(liveCount(0, 0), 0);
  assert.equal(liveCount(3, 2, 1), 6);
});
