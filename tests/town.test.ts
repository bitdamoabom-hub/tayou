import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dongPlace, parsePlace, parsePostInput, parseReportInput } from '../lib/community.ts';

test('parsePlace: a 동네 is dong:<10-digit 법정동 code>, with no report mode', () => {
  assert.deepEqual(parsePlace('dong:1165010800'), { kind: 'dong', mode: null });
  for (const bad of ['dong:116501080', 'dong:11650108001', 'dong:서초동', 'dong:'])
    assert.equal(parsePlace(bad), null, bad);
});

test('parsePostInput takes a 동네 place; parseReportInput refuses it (reports are for stops and stations)', () => {
  const r = parsePostInput({ title: '산책', place: 'dong:1165010800', placeName: '서초동', category: 'news', body: '서리풀공원 산책 같이 하실 분' });
  assert.equal(r.ok && r.value.place, 'dong:1165010800');
  assert.equal(parseReportInput({ place: 'dong:1165010800', placeName: '서초동', kind: 'crowded' }).ok, false);
});

test('dongPlace: Kakao coord2RegionCode → the 법정동 (B) as a place, with a short area line', () => {
  const docs = [
    { region_type: 'H', code: '1165065100', region_1depth_name: '서울특별시', region_2depth_name: '서초구', region_3depth_name: '서초3동' },
    { region_type: 'B', code: '1165010800', region_1depth_name: '서울특별시', region_2depth_name: '서초구', region_3depth_name: '서초동' },
  ];
  assert.deepEqual(dongPlace(docs), { key: 'dong:1165010800', name: '서초동', area: '서울 서초구 서초동' });
  assert.equal(dongPlace([{ ...docs[1], region_1depth_name: '경기도', region_2depth_name: '수원시 팔달구', region_3depth_name: '매산로1가' }])?.area,
    '경기 수원시 팔달구 매산로1가');
  assert.equal(dongPlace([docs[0]]), null);
  assert.equal(dongPlace([{ ...docs[1], region_3depth_name: '' }]), null); // 바다·산: no 동
  assert.equal(dongPlace(null), null);
});
