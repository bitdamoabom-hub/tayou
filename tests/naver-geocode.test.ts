import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toAddrPlaces } from '../lib/naver-geocode.ts';

test('toAddrPlaces: 도로명 with 지번 under it; English for other languages; bad points dropped', () => {
  const a = { roadAddress: '경기도 성남시 분당구 불정로 6 NAVER그린팩토리', jibunAddress: '경기도 성남시 분당구 정자동 178-1', englishAddress: '6, Buljeong-ro, Bundang-gu', x: '127.1052', y: '37.3595' };
  assert.deepEqual(toAddrPlaces([a], 'ko'), [{ id: 'addr:127.1052,37.3595', name: a.roadAddress, addr: a.jibunAddress, lng: 127.1052, lat: 37.3595 }]);
  assert.equal(toAddrPlaces([a], 'en')[0].name, a.englishAddress);
  assert.equal(toAddrPlaces([{ ...a, roadAddress: '' }], 'ko')[0].name, a.jibunAddress);
  assert.deepEqual(toAddrPlaces([{ ...a, x: '' , y: 'x' }], 'ko'), []);
});
