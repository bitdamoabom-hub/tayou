import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineIdOf } from '../lib/subway.ts';

test('lineIdOf: numbered, extended, named and section lines; shared sections stay unknown', () => {
  assert.equal(lineIdOf('4호선'), '1004');
  assert.equal(lineIdOf('9호선(연장)'), '1009');
  assert.equal(lineIdOf('공항철도1호선'), '1065');
  assert.equal(lineIdOf('경부선'), '1001');
  assert.equal(lineIdOf('분당선'), '1075');
  assert.equal(lineIdOf('경원선'), null);
  assert.equal(lineIdOf('안산선'), null);
  assert.equal(lineIdOf('인천1호선'), null);
});
