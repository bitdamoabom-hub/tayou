import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitsFromApi } from '../lib/fast-info.ts';

// getFstExit rows, 2026-11-15 (only the fields we read, plus a few we don't)
const item = (o: Record<string, unknown>) => ({ lineNm: '2호선', stnCd: '0222', stnNm: '강남', upbdnbSe: '상행', drtnInfo: '역삼',
  qckgffVhclDoorNo: '8-1', plfmCmgFac: '엘리베이터', facPstnNm: '역삼 방면8-1', ...o });

test('exitsFromApi: car-door, facility and direction; NA and duplicates dropped', () => {
  assert.deepEqual(exitsFromApi([
    item({}),
    item({ upbdnbSe: '하행', drtnInfo: '교대', qckgffVhclDoorNo: '3-4' }),
    item({ qckgffVhclDoorNo: '8-1' }), // same row again
    item({ stnNm: '창동', lineNm: '4호선', drtnInfo: '노원', qckgffVhclDoorNo: 'NA-NA', plfmCmgFac: '계단' }),
    item({ plfmCmgFac: '무빙워크' }),
    null,
  ]), [
    { stn: '강남', line: '2호선', toward: '역삼', facility: '엘리베이터', car: 8, door: 1 },
    { stn: '강남', line: '2호선', toward: '교대', facility: '엘리베이터', car: 3, door: 4 },
  ]);
});

import { matchStation } from '../lib/fast-info.ts';

test('matchStation: same-key station serving that line, else the exact name, else the shortest', () => {
  const st = [{ name: '삼성', lines: ['수도권 광역급행철도'] }, { name: '삼성(무역센터)', lines: ['2호선'] },
    { name: '서울역', lines: ['1호선', '4호선'] }, { name: '신촌', lines: ['2호선'] }, { name: '신촌(경의중앙선)', lines: ['경의중앙선'] }];
  assert.equal(matchStation('삼성', '2호선', st), '삼성(무역센터)');
  assert.equal(matchStation('서울역', '4호선', st), '서울역');
  assert.equal(matchStation('서울', '1호선', st), '서울역');
  assert.equal(matchStation('신촌', '2호선', st), '신촌');
  assert.equal(matchStation('없는역', '2호선', st), null);
});
