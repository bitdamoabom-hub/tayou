import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stationKeysFor } from '../lib/station-names.ts';

test('stationKeysFor: English, Chinese, Japanese names find the Korean station', () => {
  assert.equal(stationKeysFor('Myeongdong')[0], '명동');
  assert.equal(stationKeysFor('明洞')[0], '명동');
  assert.equal(stationKeysFor('ソウル駅')[0], '서울');
  assert.equal(stationKeysFor('Seoul Station')[0], '서울');
  assert.equal(stationKeysFor('江南')[0], '강남');
  assert.equal(stationKeysFor('Hongdae')[0], '홍대입구');
  assert.ok(stationKeysFor('incheon airport').includes('인천공항1터미널'));
});

test('stationKeysFor: nothing for junk or a stop number', () => {
  assert.deepEqual(stationKeysFor('!!'), []);
  assert.deepEqual(stationKeysFor('02904'), []);
});
