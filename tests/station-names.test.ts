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

test('station-names.json: no "Station"/站/駅 suffix (but 서울역), no traditional 驛, Japanese has kana', async () => {
  const names = (await import('../lib/station-names.json', { with: { type: 'json' } })).default as Record<string, string[]>;
  const bad = Object.entries(names).filter(([k, [en, zh, ja]]) => k !== '서울' && (
    / Station$/i.test(en) || /(?<!客运)站$|[驛邊區廳]/.test(zh) || /(駅|えき)$|[驛邊傑]/.test(ja) || !/[\u3040-\u30ff]/.test(ja) || /[ァ-ヶ]-[ァ-ヶ]/.test(ja)));
  assert.deepEqual(bad.map(([k]) => k), []);
  assert.deepEqual(names['강매'], ['Gangmae', '江梅', 'カンメ']);
});
