import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signKo } from '../lib/sign-name.ts';

test('signKo: a translated subway station shows its Korean sign name with 역', () => {
  assert.equal(signKo('subway', '명동', 'Myeongdong'), '명동역');
  assert.equal(signKo('subway', '서울역', 'Seoul Station'), '서울역');
});

test('signKo: a translated bus stop shows the Korean name without the route-table qualifiers', () => {
  assert.equal(signKo('bus', '사당역(중)', 'Sadang Station'), '사당역');
  assert.equal(signKo('bus', '남대문시장', 'Namdaemun Market'), '남대문시장');
  assert.equal(signKo('bus', '서울역버스환승센터(6번)', 'Seoul Station Bus Transfer Center (6)'), '서울역버스환승센터(6번)');
});

test('signKo: nothing when the shown name is already Korean (Korean screen, or a stop not translated)', () => {
  assert.equal(signKo('subway', '명동', '명동역'), null);
  assert.equal(signKo('bus', '수원역', '수원역'), null);
  assert.equal(signKo('bus', '사당역(중)', '사당역'), null);
});
