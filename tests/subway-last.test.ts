import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttUrl, fetchLastTrain } from '../lib/subway-last.ts';

const fake = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test('ttUrl: station code, week tag, direction', () => {
  assert.equal(ttUrl('K', '0222', 1, 1), 'http://openapi.seoul.go.kr:8088/K/json/SearchSTNTimeTableByIDService/1/1000/0222/1/1/');
});

test('fetchLastTrain: rows → last train; no data → null; error → fail', async () => {
  const rows = [{ LEFTTIME: '23:42:00', SUBWAYENAME: '오이도' }, { LEFTTIME: '24:20:00', SUBWAYENAME: '금정' }, { LEFTTIME: '00:00:00', SUBWAYENAME: '당고개' }];
  assert.deepEqual(await fetchLastTrain('K', '0426', 1, 2, fake(200, { SearchSTNTimeTableByIDService: { RESULT: { CODE: 'INFO-000' }, row: rows } })),
    { time: '24:20:00', dest: '금정', first: { time: '23:42:00', dest: '오이도' } });
  assert.equal(await fetchLastTrain('K', '1262', 1, 1, fake(200, { RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } })), null);
  assert.equal(await fetchLastTrain('K', '0222', 1, 1, fake(500, {})), 'fail');
  assert.equal(await fetchLastTrain('K', '0222', 1, 1, fake(200, { RESULT: { CODE: 'ERROR-337' } })), 'fail');
});
