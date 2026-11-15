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
