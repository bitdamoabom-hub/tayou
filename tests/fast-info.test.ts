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

import { fastForCards } from '../lib/fast-info.ts';

test('fastForCards: exits go to the card of their direction, transfers to the card whose trains end there, the rest apart', () => {
  const ex = (toward: string, car: number) => ({ line: '2호선', toward, facility: '엘리베이터' as const, car, door: 1 });
  const tr = (end: string, car: number) => ({ line: '2호선', end, toLine: '신분당', toNext: '신사', car, door: 2 });
  const cards = [{ heading: '역삼', dests: ['성수', '성수'] }, { heading: '교대', dests: ['성수(외선)'] }];
  const r = fastForCards(cards, [ex('역삼', 3), ex('교대', 7), ex('선릉', 9), ex('역삼(2호선)', 4)], [tr('성수', 4), tr('신도림', 5), tr('', 6)]);
  assert.deepEqual(r.cards.map(c => c.exits.map(e => e.car)), [[3, 4], [7]]);
  assert.deepEqual(r.cards.map(c => c.transfers.map(t => t.car)), [[4], [6]]); // 성수 matches card 1 first; no-end row → the card left without any
  assert.deepEqual(r.rest.exits.map(e => e.car), [9]);
  assert.deepEqual(r.rest.transfers.map(t => t.car), [5]);
});

test('fastForCards: no cards → everything is rest', () => {
  const r = fastForCards([], [{ line: '2호선', toward: '역삼', facility: '계단', car: 1, door: 1 }], []);
  assert.deepEqual(r.cards, []);
  assert.equal(r.rest.exits.length, 1);
});

import { loopToward, transferUpdn } from '../lib/fast-info.ts';
import type { Graph } from '../lib/subway-graph.ts';

test('loopToward: the next station on the shorter way round the loop towards end', () => {
  const loop = ['시청', '을지로입구', '선릉', '역삼', '강남', '교대(법원.검찰청)', '서초', '방배', '사당', '낙성대', '대림(구로구청)', '충정로(경기대입구)'];
  assert.equal(loopToward('강남', '선릉', loop), '역삼');
  assert.equal(loopToward('강남', '교대(법원.검찰청)', loop), '교대(법원.검찰청)');
  assert.equal(loopToward('사당', '대림(구로구청)', loop), '낙성대');
  assert.equal(loopToward('시청', '충정로(경기대입구)', loop), '충정로(경기대입구)'); // wraps
  assert.equal(loopToward('충정로', '을지로입구', loop), '시청');
  assert.equal(loopToward('강남', '까치산', loop), null); // branch: not on the loop
  assert.equal(loopToward('강남', '강남', loop), null);
});

test('fastForCards: a transfer with toward goes to that direction\'s card, whatever the trains\' ends', () => {
  const cards = [{ heading: '역삼', dests: ['성수'] }, { heading: '교대', dests: ['성수'] }];
  const tr = (end: string, toward: string | undefined, car: number) => ({ line: '2호선', end, toward, toLine: '신분당', toNext: '양재', car, door: 1 });
  const r = fastForCards(cards, [], [tr('선릉', '역삼', 5), tr('교대(법원.검찰청)', '교대(법원.검찰청)', 6), tr('성수', undefined, 7)]);
  assert.deepEqual(r.cards.map(c => c.transfers.map(t => t.car)), [[5, 7], [6]]);
});

test('fastForCards: transfers with no end go to every card that got no directional transfer (서울역 1호선 / 4호선)', () => {
  const tr = (end: string, car: number) => ({ line: '1호선', end, toLine: '4호선', toNext: '회현', car, door: 2 });
  const cards = [{ heading: '시청', dests: ['의정부'] }, { heading: '남영', dests: ['신창(순천향대)'] }];
  // only no-end rows: same doors either way → both cards
  assert.deepEqual(fastForCards(cards, [], [tr('', 1), tr('', 10)]).cards.map(c => c.transfers.map(t => t.car)), [[1, 10], [1, 10]]);
  // mixed: the no-end rows are the other direction
  const four = [{ heading: '회현', dests: ['불암산(당고개)'] }, { heading: '숙대입구', dests: ['오이도'] }];
  const r = fastForCards(four, [], [tr('불암산(당고개)', 1), tr('', 10)]);
  assert.deepEqual(r.cards.map(c => c.transfers.map(t => t.car)), [[1], [10]]);
  assert.deepEqual(r.rest.transfers, []);
});

test('transferUpdn: resolves direction from terminal or Line 2 toward using the subway graph', () => {
  const g: Graph = {
    stations: {
      '1004000433': { name: '사당', api: '사당', line: '1004' },
      '1004000432': { name: '총신대입구(이수)', api: '총신대입구(이수)', line: '1004' },
      '1004000409': { name: '불암산', api: '불암산', line: '1004' },
      '1004000434': { name: '남태령', api: '남태령', line: '1004' },
      '1004000456': { name: '오이도', api: '오이도', line: '1004' },
      '1002000222': { name: '강남', api: '강남', line: '1002' },
      '1002000221': { name: '역삼', api: '역삼', line: '1002' },
      '1002000223': { name: '교대', api: '교대', line: '1002' },
    },
    next: {
      '1004000433|상행': ['1004000432'],
      '1004000432|상행': ['1004000409'],
      '1004000433|하행': ['1004000434'],
      '1004000434|하행': ['1004000456'],
      '1002000222|내선': ['1002000223'],
      '1002000222|외선': ['1002000221'],
    },
    express: [],
    posUpdn: {},
  };
  assert.equal(transferUpdn(g, '사당', '4호선', '불암산'), '상행');
  assert.equal(transferUpdn(g, '사당', '4호선', '오이도'), '하행');
  assert.equal(transferUpdn(g, '강남', '2호선', '교대', '교대'), '내선');
  assert.equal(transferUpdn(g, '강남', '2호선', '선릉', '역삼'), '외선');
  assert.equal(transferUpdn(g, '사당', '4호선', ''), undefined);
});
