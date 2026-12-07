import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSubwayExits, nearestExit, parseKakaoExit, type ExitsMap } from '../lib/subway-exits.ts';
import { attachDirectExits, attachTripHints, transferStationNames, walkHint } from '../lib/route-hints.ts';
import { transferUpdn, type FastTransfer } from '../lib/fast-info.ts';
import type { Graph } from '../lib/subway-graph.ts';
import { transferDoor } from '../lib/trip-guide.ts';
import type { DirectOption } from '../lib/direct-route.ts';
import type { Trip } from '../lib/transit-trips.ts';

const EXITS: ExitsMap = {
  정부과천청사: [
    ['1', 12699088, 3742718],
    ['2', 12699050, 3742672],
    ['11', 12699114, 3742809],
  ],
  이촌: [
    ['1', 12697333, 3752286],
    ['4', 12697341, 3752228],
  ],
  홍대입구: [
    ['3', 12692530, 3755851],
    ['9', 12692292, 3755604],
  ],
  사당: [
    ['4', 12698155, 3747605],
    ['10', 12698115, 3747750],
  ],
};

test('buildSubwayExits matches named descriptions over closer neighbours and mirrors aliases', () => {
  const stations = {
    총신대입구: { lat: 37.4867, lng: 126.9822 },
    이수: { lat: 37.4852, lng: 126.9821 },
    사당: { lat: 37.4765, lng: 126.9816 },
  };
  const built = buildSubwayExits(stations, [
    { lat: 37.4860, lng: 126.9820, ref: '10', desc: '이수역 10번출구' },
    { lat: 37.4761, lng: 126.9815, ref: '4', desc: '사당역 4번출구' },
    { lat: 37.4768, lng: 126.9812, ref: '10' }, // unnamed → closest station (사당)
  ]);
  assert.deepEqual(built['이수'].map(x => x[0]), ['10']);
  assert.deepEqual(built['총신대입구'].map(x => x[0]), ['10']); // alias mirrored
  assert.deepEqual(built['사당'].map(x => x[0]), ['4', '10']);
});

test('nearestExit returns closest exit within radius and null when too far', () => {
  assert.equal(nearestExit(EXITS, '정부과천청사', { lng: 126.99052, lat: 37.42668 }), '2');
  assert.equal(nearestExit(EXITS, '홍대입구', { lng: 126.9254, lat: 37.5588 }), '3');
  assert.equal(nearestExit(EXITS, '홍대입구', { lng: 127.05, lat: 37.50 }), null);
});

test('attachTripHints + walkHint cover bus→subway exit, subway→subway fast transfer door, and subway→destination exit', () => {
  const trip: Trip = {
    key: 'trip:502>4>gj',
    walkIn: 180,
    legs: [
      {
        board: { kind: 'bus', region: 'gg', stationId: '220000027', stationName: '찬우물', routeId: '100100410', routeName: '502' },
        off: { name: '정부과천청사역2번출구', lng: 126.99048, lat: 37.42670 },
        ride: 300, stops: 3, headway: 480, walkAfter: 120,
        path: [[126.985, 37.420], [126.99048, 37.42670]],
        routes: [{ routeId: '100100410', routeName: '502' }],
      },
      {
        board: { kind: 'subway', name: '정부과천청사', lineId: '1004', updn: '상행', heading: '과천' },
        off: { name: '이촌(국립중앙박물관)', lng: 126.9739, lat: 37.5223 },
        ride: 1200, stops: 6, headway: 300, walkAfter: 120,
        path: [[126.9903, 37.4265], [126.9739, 37.5223]],
        color: '#00a5de',
      },
      {
        board: { kind: 'subway', name: '이촌(국립중앙박물관)', lineId: '1063', updn: '상행', heading: '용산' },
        off: { name: '홍대입구', lng: 126.9245, lat: 37.5572 },
        ride: 900, stops: 4, headway: 600, walkAfter: 180,
        path: [[126.9739, 37.5223], [126.9245, 37.5572]],
        color: '#77c4a3',
      },
    ],
  };

  assert.deepEqual(transferStationNames([trip]), ['이촌(국립중앙박물관)']);

  const transfers = new Map<string, Omit<FastTransfer, 'stn'>[]>([[
    '이촌',
    [
      { line: '4호선', end: '불암산(당고개)', updn: '상행', toLine: '경의중앙', toNext: '용산', car: 4, door: 2 },
      { line: '4호선', end: '', toLine: '경의중앙', toNext: '용산', car: 7, door: 2 },
    ],
  ]]);

  const [enriched] = attachTripHints([trip], { lng: 126.984, lat: 37.419 }, { lng: 126.9255, lat: 37.5592 }, EXITS, transfers);
  assert.equal(enriched.legs[1].boardExit, '2');
  assert.equal(enriched.legs[1].offExit, undefined); // same-station transfer: no street exit
  assert.deepEqual(enriched.legs[1].xferDoor, { car: 4, door: 2 });
  assert.equal(enriched.legs[2].boardExit, undefined);
  assert.equal(enriched.legs[2].offExit, '3');

  // Walk hints for each segment
  assert.deepEqual(walkHint(enriched.legs, 0), {});
  assert.deepEqual(walkHint(enriched.legs, 1), { enterExit: '2' });
  assert.deepEqual(walkHint(enriched.legs, 2), { xfer: { toLineId: '1063', door: { car: 4, door: 2 } } });
  assert.deepEqual(walkHint(enriched.legs, null, false), { leaveExit: '3' });
  assert.deepEqual(walkHint(enriched.legs, null, true), {}); // destination is the station itself
});

test('attachTripHints sets offExit on subway→bus transfer', () => {
  const trip: Trip = {
    key: 'trip:4>bus',
    walkIn: 120,
    legs: [
      {
        board: { kind: 'subway', name: '정부과천청사', lineId: '1004', updn: '상행', heading: '과천' },
        off: { name: '사당', lng: 126.9816, lat: 37.4765 },
        ride: 600, stops: 3, headway: 300, walkAfter: 120,
        path: [[126.9903, 37.4265], [126.9816, 37.4765]],
      },
      {
        board: { kind: 'bus', region: 'seoul', stationId: '121001314', stationName: '사당역', routeId: '100100234', routeName: '4212' },
        off: { name: '남태령역', lng: 126.9877, lat: 37.4656 },
        ride: 300, stops: 2, headway: 480, walkAfter: 60,
        path: [[126.9817, 37.4748], [126.9877, 37.4656]],
      },
    ],
  };
  const [enriched] = attachTripHints([trip], { lng: 126.9912, lat: 37.4282 }, { lng: 126.988, lat: 37.465 }, EXITS, new Map());
  assert.equal(enriched.legs[0].boardExit, '11');
  assert.equal(enriched.legs[0].offExit, '4');
  assert.deepEqual(walkHint(enriched.legs, 1), { leaveExit: '4' });
});

test('attachDirectExits attaches exits only when start/end are away from station centre', () => {
  const opt: DirectOption = {
    key: 'sub:1004',
    board: { kind: 'subway', name: '정부과천청사', lineId: '1004', updn: '상행', heading: '과천' },
    off: { name: '사당', lng: 126.9816, lat: 37.4765 },
    walkIn: 120, ride: 600, walkOut: 120, stops: 3,
    path: [[126.9903, 37.4265], [126.9816, 37.4765]],
  };
  // Destination right at station centre (< 40m): no offExit guessed
  const [a] = attachDirectExits([opt], { lng: 126.9905, lat: 37.4267 }, { lng: 126.9816, lat: 37.4765 }, EXITS);
  assert.equal(a.boardExit, '2');
  assert.equal(a.offExit, undefined);
  // Destination near exit 10 (> 40m): offExit = 10
  const [b] = attachDirectExits([opt], { lng: 126.9905, lat: 37.4267 }, { lng: 126.9810, lat: 37.4778 }, EXITS);
  assert.equal(b.offExit, '10');
});

test('transferDoor matches parenthetical toNext names (총신대입구 vs 총신대입구(이수))', () => {
  const rows: Omit<FastTransfer, 'stn'>[] = [
    { line: '2호선', end: '교대(법원.검찰청)', updn: '내선', toLine: '4호선', toNext: '총신대입구(이수)', car: 5, door: 3 },
  ];
  assert.deepEqual(transferDoor(rows, '2호선', '4호선', '총신대입구', '내선'), { car: 5, door: 3 });
});

test('transferUpdn resolves parenthetical terminal names like 불암산(당고개) on Line 4', () => {
  const g = JSON.parse(fs.readFileSync('lib/subway-graph.json', 'utf8')) as Graph;
  assert.equal(transferUpdn(g, '이촌(국립중앙박물관)', '4호선', '불암산(당고개)'), '상행');
});

test('parseKakaoExit accepts official subway exits and skips non-exit or closed places', () => {
  const cat = '교통,수송 > 지하철,전철 > 지하철출구';
  assert.deepEqual(parseKakaoExit('종로5가역 1호선 8번출구', cat), { stationKey: '종로5가', no: '8' });
  assert.deepEqual(parseKakaoExit('시청역 대전1호선 4번출구', cat), { stationKey: '시청', no: '4' });
  assert.deepEqual(parseKakaoExit('고속터미널역 3호선 8-1번출구', cat), { stationKey: '고속터미널', no: '8-1' });
  assert.equal(parseKakaoExit('여의도역 5호선 4번출구(임시폐쇄)', cat), null);
  assert.equal(parseKakaoExit('종로5가역 1호선 8번출구', '음식점 > 카페'), null);
});

test('generated Kakao subway-exits.json separates same-name stations and matches major landmarks', () => {
  const exits = JSON.parse(fs.readFileSync('lib/subway-exits.json', 'utf8')) as ExitsMap;
  assert.deepEqual(exits['종로5가'].map(x => x[0]), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.deepEqual(exits['신촌(경의중앙선)'].map(x => x[0]), ['1', '2']);
  assert.equal(nearestExit(exits, '종로5가', { lat: 37.5701, lng: 126.9997 }), '8'); // 광장시장
  assert.equal(nearestExit(exits, '삼성', { lat: 37.5117, lng: 127.0592 }), '5'); // 코엑스
  assert.equal(nearestExit(exits, '시청', { lat: 37.5663, lng: 126.9779 }), '5'); // 서울시청
  assert.equal(nearestExit(exits, '시청(대전)', { lat: 36.3504, lng: 127.3845 }), '2'); // 대전시청
});
