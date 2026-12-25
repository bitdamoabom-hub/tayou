// 길찾기 1단계: 바로 가는 버스·지하철 고르기 (lib/direct-route.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busOptions, busMps, catchSec, isClose, optionSecs, rankOptions, rideSec, subwayOptions, totalSec, walkOnly, walkSec, type BusNear, type BusPair, type DirectOption } from '../lib/direct-route.ts';
import { distM } from '../lib/geo.ts';
import { withExpress } from '../lib/subway-express.ts';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };
import segmentsJson from '../lib/subway-segments.json' with { type: 'json' };
import expressJson from '../lib/subway-express.json' with { type: 'json' };
import expressServices from '../lib/subway-express-services.json' with { type: 'json' };
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';

const stop = (id: string, d: number, lng: number, regions = ['seoul']): BusNear => ({ id, name: `정류장${id}`, lng, lat: 37.5, d, regions });
const pair = (routeId: string, s1: number, s2: number, from: BusNear, to: BusNear, tp: string | null = '3', inSeoul = true): BusPair =>
  ({ routeId, routeNo: `${routeId}번`, routeTp: tp, inSeoul, s1, s2, from, to });

test('busOptions: per route the pair with the least walk + ride, ride along the stops in between', () => {
  // stops 0.01° of longitude apart (~885 m at 37.5°N)
  const path = [1, 2, 3, 4, 5].map(seq => ({ seq, lng: 127 + seq * 0.01, lat: 37.5 }));
  const near = stop('1', 100, 127.01), far = stop('2', 450, 127.02), off = stop('5', 50, 127.05);
  const opts = busOptions([pair('100', 1, 5, near, off), pair('100', 2, 5, far, off)], new Map([['100', path]]));
  assert.equal(opts.length, 1);
  const o = opts[0];
  assert.equal(o.board.kind === 'bus' && o.board.stationId, '1'); // 100 m walk + 4 stops beats 450 m + 3 stops
  assert.equal(o.stops, 4);
  assert.equal(o.walkIn, walkSec(100));
  assert.ok(Math.abs(o.ride - (4 * 885 * 1.1) / busMps('3')) < 15, `ride ${o.ride}`);
  assert.deepEqual(o.path, [[127.01, 37.5], [127.02, 37.5], [127.03, 37.5], [127.04, 37.5], [127.05, 37.5]]); // for the map: every stop ridden
});

test('busOptions: a Seoul route reads the Seoul copy of a shared stop, a Gyeonggi route the gg one', () => {
  const both = stop('9', 10, 127, ['gg', 'seoul']), off = stop('8', 10, 127.01, ['gg']);
  const [seoul] = busOptions([pair('1', 1, 2, both, off, '3', true)], new Map());
  const [gg] = busOptions([pair('2', 1, 2, both, off, '직행좌석버스', false)], new Map());
  assert.equal(seoul.board.kind === 'bus' && seoul.board.region, 'seoul');
  assert.equal(gg.board.kind === 'bus' && gg.board.region, 'gg');
  assert.ok(gg.ride < seoul.ride); // the 직행좌석 is faster over the same straight line
  assert.deepEqual(seoul.path, [[127, 37.5], [127.01, 37.5]]); // no stop coordinates: the two stops
});

test('subwayOptions: 강남 → 역삼 is one stop on line 2, only the direction that gets there', () => {
  const g = withExpress(graphJson as unknown as Graph, expressJson);
  const opts = subwayOptions(g, segmentsJson as Times, expressJson, expressServices, [{ name: '강남', lng: 127.0276, lat: 37.4979, d: 80 }],
    [{ name: '역삼', lng: 127.0366, lat: 37.5006, d: 120 }]);
  const short = rankOptions(opts);
  assert.equal(short.length, 1, JSON.stringify(opts.map(o => [o.key, o.stops])));
  assert.equal(short[0].board.kind === 'subway' && short[0].board.lineId, '1002');
  assert.equal(short[0].stops, 1);
  assert.equal(short[0].walkIn, walkSec(80) + 60); // street to platform: 1 min
  assert.ok(short[0].ride > 30 && short[0].ride < 300, `ride ${short[0].ride}`);
});

test('subwayOptions: 이수 and 총신대입구(이수) are one station: no ride of 0 stops between them', () => {
  const g = withExpress(graphJson as unknown as Graph, expressJson);
  assert.deepEqual(subwayOptions(g, segmentsJson as Times, expressJson, expressServices, [{ name: '이수', lng: 126.982, lat: 37.4852, d: 80 }],
    [{ name: '총신대입구(이수)', lng: 126.982, lat: 37.4863, d: 60 }]), []);
});

test('subwayOptions: the path runs through the stations in between, at the coordinates given', () => {
  const g = withExpress(graphJson as unknown as Graph, expressJson);
  const at = new Map([['역삼', { lng: 127.0366, lat: 37.5006 }]]);
  const [o] = rankOptions(subwayOptions(g, segmentsJson as Times, expressJson, expressServices, [{ name: '강남', lng: 127.0276, lat: 37.4979, d: 80 }],
    [{ name: '선릉', lng: 127.0491, lat: 37.5045, d: 50 }], at));
  assert.deepEqual(o.path, [[127.0276, 37.4979], [127.0366, 37.5006], [127.0491, 37.5045]]);
});

test('walkSec: 4.5 km/h along streets 1.2× the straight line (500 m straight = 8 min)', () => {
  assert.equal(walkSec(500), 480);
});

test('rideSec: an express bus runs a long stop-less gap (expressway) at 60 km/h; city buses and short gaps keep their speed', () => {
  const a = { lng: 127, lat: 37.5 }, far = { lng: 127.1, lat: 37.5 }, near = { lng: 127.11, lat: 37.5 }; // ~8.8 km, then ~0.9 km
  const gap = distM(a, far), hop = distM(far, near);
  assert.ok(Math.abs(rideSec([a, far, near], '직행좌석버스') - (gap * 1.1 / (60 / 3.6) + hop * 1.1 / busMps('직행좌석버스'))) < 2);
  assert.ok(Math.abs(rideSec([a, far], '3') - gap * 1.1 / busMps('3')) < 2);
});

test('busOptions: an express route over an expressway gap rides it at expressway speed', () => {
  const path = [{ seq: 1, lng: 127, lat: 37.5 }, { seq: 2, lng: 127.1, lat: 37.5 }];
  const [o] = busOptions([pair('7', 1, 2, stop('1', 10, 127), stop('2', 10, 127.1), '직행좌석버스', false)], new Map([['7', path]]));
  assert.equal(o.ride, Math.round(rideSec(path, '직행좌석버스')));
  assert.ok(o.ride < distM(path[0], path[1]) * 1.1 / busMps('직행좌석버스') * 0.6);
});

test('rankOptions drops the far slower ones; walkOnly only when short', () => {
  const o = (key: string, ride: number): DirectOption => ({ key, board: { kind: 'subway', name: 'a', lineId: '1', updn: '상행', heading: '' },
    off: { name: 'b', lng: 0, lat: 0 }, walkIn: 0, ride, walkOut: 0, stops: 1, path: [] });
  assert.deepEqual(rankOptions([o('slow', 3000), o('fast', 900), o('ok', 1200)]).map(x => x.key), ['fast', 'ok']);
  assert.equal(walkOnly({ lng: 127, lat: 37.5 }, { lng: 127.005, lat: 37.5 }), walkSec(442));
  assert.equal(walkOnly({ lng: 127, lat: 37.5 }, { lng: 127.05, lat: 37.5 }), null);
});

test('catchSec / totalSec: the first one I reach in time, then ride and walk', () => {
  assert.equal(catchSec([60, 400, 900], 300), 400);
  assert.equal(catchSec([280], 300), 280); // 30 s slack
  assert.equal(catchSec([60], 300), null);
  const o = { walkIn: 300, ride: 600, walkOut: 120 } as DirectOption;
  assert.equal(totalSec(o, 400), 400 + 600 + 120);
  assert.equal(totalSec(o, 280), 300 + 600 + 120); // can't leave before I get there
  assert.equal(totalSec(o, null), null);
});

test('busOptions: routes between the same two stops are one card; its arrivals merge every route', () => {
  const a = stop('1', 50, 127), b = stop('2', 60, 127.01), c = stop('3', 300, 127.012);
  const opts = busOptions([pair('10', 1, 4, a, b), pair('20', 5, 8, a, b), pair('30', 1, 3, a, c)], new Map());
  assert.equal(opts.length, 2);
  const card = opts.find(o => o.off.name === b.name)!;
  assert.deepEqual(card.routes!.map(r => r.routeId).sort(), ['10', '20']);
  const arr = (routeId: number, s1: number | null, s2: number | null) => ({ routeId, predictTimeSec1: s1, predictTimeSec2: s2 }) as never;
  assert.deepEqual(optionSecs(card, { arrivals: [arr(10, 500, 1400), arr(20, 200, null), arr(30, 30, 60)] }, 0), [200, 500, 1400]);
});

test('isClose: within a 10 minute walk (위치 보기 instead of 길찾기)', () => {
  const at = (lng: number) => ({ lng, lat: 37.5 });
  assert.equal(isClose(at(127), at(127.002)), true);   // ~180 m
  assert.equal(isClose(at(127), at(127.008)), false);  // ~700 m, 11 min
});
