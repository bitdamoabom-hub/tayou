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

import { parseCsv, transfersFromCsv } from '../lib/fast-info.ts';

test('parseCsv: BOM, CRLF and a trailing newline', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n1,\r\n'), [['a', 'b'], ['1', '']]);
});

// 국토교통부_철도역 빠른 환승 정보 (fileData 15151816, 2025-09-23), real rows
const HEAD = '철도운영기관명,노선명,역명,종착역명,환승철도운영기관명,환승선,환승이후역명,환승기점역명,차량순서,차량출입문번호';
test('transfersFromCsv: our lines only, line names like LINES, repeats and blanks dropped', () => {
  const rows = parseCsv([HEAD,
    '서울교통공사,4호선,사당,불암산(당고개),서울교통공사,2호선,낙성대,충정로(경기대입구),4,2',
    '서울교통공사,4호선,사당,불암산(당고개),서울교통공사,2호선,낙성대,충정로(경기대입구),4,2',
    '네오트랜스주식회사,신분당선,양재(서초구청),정자,서울교통공사,3호선,도곡,오금,6,4',
    '공항철도주식회사,공항철도,김포공항,서울역,서울시메트로9호선주식회사,9호선,,,5,2',
    '부산교통공사,1호선,서면,다대포해수욕장,부산교통공사,2호선,부암,장산,3,1',
    '코레일,동해,부전,태화강,부산교통공사,1호선,범내골,노포,1,1',
    '서울교통공사,,,,서울교통공사,1호선,동묘앞,,1,1',
    '서울교통공사,2호선,교대,,서울교통공사,3호선,남부터미널,오금,NA,1',
  ].join('\r\n'));
  assert.deepEqual(transfersFromCsv(rows), [
    { stn: '사당', line: '4호선', end: '불암산(당고개)', toLine: '2호선', toNext: '낙성대', car: 4, door: 2 },
    { stn: '양재(서초구청)', line: '신분당', end: '정자', toLine: '3호선', toNext: '도곡', car: 6, door: 4 },
    { stn: '김포공항', line: '공항철도', end: '서울역', toLine: '9호선', toNext: '', car: 5, door: 2 },
  ]);
});

test('matchStation: master line names like 신분당선(연장) and 경의중앙선 count as that line', () => {
  const st = [{ name: '신촌', lines: ['2호선'] }, { name: '신촌(경의중앙선)', lines: ['경의중앙선'] }, { name: '양재', lines: ['3호선', '신분당선(연장)'] }];
  assert.equal(matchStation('신촌', '경의중앙', st), '신촌(경의중앙선)');
  assert.equal(matchStation('양재(서초구청)', '신분당', st), '양재');
});
