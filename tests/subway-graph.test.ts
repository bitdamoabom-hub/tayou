import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, mergeGraphs, route, prevOf, directionsAt, headingOf, stationIds, type ArrivalRow, type PositionRow } from '../lib/subway-graph.ts';
import { idsOf } from '../lib/subway-eta.ts';
import { subwayArrivalUrl } from '../lib/subway.ts';
import { planRide } from '../lib/subway-ride.ts';

// realtimeStationArrival rows (ALL feed), only the fields the graph reads.
const a = (subwayId: string, updnLine: string, statnFid: string, statnId: string, statnTid: string, btrainNo = '', btrainSttus = '일반', statnNm = statnId): ArrivalRow =>
  ({ subwayId, updnLine, statnFid, statnId, statnTid, statnNm, btrainNo, btrainSttus });
const p = (subwayId: string, trainNo: string, updnLine: string): PositionRow => ({
  subwayId, trainNo, updnLine, statnId: '', statnNm: '', recptnDt: '', statnTid: '', statnTnm: '', trainSttus: '1', directAt: '0', lstcarAt: '0',
});
const nameOf = (api: string) => ({ 서울: '서울역' } as Record<string, string>)[api] ?? api;

// 2호선-like loop on 내선: A1→A2→A3→A4→A1. 5호선-like branch on 하행: B1→B2→B3a | B3b.
const loop = [a('1002', '내선', 'A4', 'A1', 'A2'), a('1002', '내선', 'A1', 'A2', 'A3'), a('1002', '내선', 'A2', 'A3', 'A4'), a('1002', '내선', 'A3', 'A4', 'A1')];
const branch = [
  a('1005', '하행', '', 'B1', 'B2'), a('1005', '하행', 'B1', 'B2', 'B3a', '5001', '급행'), a('1005', '하행', 'B1', 'B2', 'B3b'),
  a('1005', '하행', 'B2', 'B3a', ''), a('1005', '하행', 'B2', 'B3b', 'B3b'),
];
const nine = [a('1009', '하행', '', 'N1', '', '9001'), a('1009', '하행', '', 'N1', '', '9003'), a('1009', '상행', '', 'N1', '', '9002'), a('1009', '상행', '', 'N1', '', '9004')];
const seoul = [a('1001', '상행', '', 'S1', '', '', '일반', '서울'), a('1065', '상행', '', 'S2', '', '', '일반', '서울')];
const g = buildGraph([...loop, ...branch, ...nine, ...seoul], [p('1009', '9001', '0'), p('1009', '9003', '0'), p('1009', '9002', '1'), p('1009', '9004', '0'), p('1005', '7777', '0')], nameOf);

test('edges come from statnFid→statnId and statnId→statnTid, empty and self ids skipped', () => {
  assert.deepEqual(g.next['A1|내선'], ['A2']);
  assert.deepEqual(g.next['A4|내선'], ['A1']);
  assert.equal(g.next['B3a|하행'], undefined);
  assert.equal(g.next['B3b|하행'], undefined);
  assert.equal(g.next['|하행'], undefined);
});

test('공항철도 rows carry the next station in statnFid and the previous one in statnTid', () => {
  const ar = buildGraph([a('1065', '상행', 'X2', 'X1', 'X0'), a('1065', '하행', 'X0', 'X1', 'X2')], [], nameOf);
  assert.deepEqual(ar.next['X1|상행'], ['X2']);
  assert.deepEqual(ar.next['X0|상행'], ['X1']);
  assert.deepEqual(ar.next['X1|하행'], ['X0']);
});

test('posUpdn is a per-line majority vote by train number', () => {
  assert.deepEqual(g.posUpdn['1009'], { '0': '하행', '1': '상행' });
  assert.equal(g.posUpdn['1005'], undefined);
});

test('express lists stations where 급행 trains appear', () => {
  assert.deepEqual(g.express, ['B2']);
});

test('route wraps around a loop', () => {
  assert.deepEqual(route(g, 'A3', 'A1', '내선', 'A2'), ['A3', 'A4', 'A1']);
  assert.deepEqual(route(g, 'A3', 'A3', '내선', 'A2'), ['A3']);
  assert.equal(route(g, 'A3', 'A2', '내선', 'A1'), null); // the train ends at A1 before reaching A2
});

test("route follows the train's branch", () => {
  assert.equal(route(g, 'B1', 'B3a', '하행', 'B3b'), null);
  assert.deepEqual(route(g, 'B1', 'B3a', '하행', 'B3a'), ['B1', 'B2', 'B3a']);
  assert.equal(route(g, 'B2', 'B1', '하행', 'B3a'), null); // never backwards
});

test('route with a terminal off the graph falls back to the shortest path', () => {
  assert.deepEqual(route(g, 'B1', 'B3b', '하행', 'ZZ'), ['B1', 'B2', 'B3b']);
  assert.equal(route(g, 'B3a', 'B1', '하행', 'ZZ'), null);
});

test('mergeGraphs unions edges without duplicates and keeps both posUpdn tables', () => {
  const g1 = buildGraph([a('1005', '하행', 'B1', 'B2', 'B3a')], [], nameOf);
  const g2 = buildGraph([a('1005', '하행', 'B1', 'B2', 'B3b'), a('1005', '하행', 'B1', 'B2', 'B3a', '5001', '급행'), ...nine], [p('1009', '9001', '0'), p('1009', '9002', '1')], nameOf);
  const m = mergeGraphs({ ...g1, posUpdn: { '1002': { '0': '내선', '1': '외선' } } }, g2);
  assert.deepEqual(m.next['B2|하행'], ['B3a', 'B3b']);
  assert.deepEqual(m.next['B1|하행'], ['B2']);
  assert.deepEqual(m.express, ['B2']);
  assert.deepEqual(Object.keys(m.posUpdn).sort(), ['1002', '1009']);
  assert.ok(m.stations.B2 && m.stations.N1);
});

test('headingOf, prevOf, directionsAt, stationIds', () => {
  assert.equal(headingOf(g, 'A1', '내선'), 'A2');
  assert.equal(headingOf(g, 'B3a', '하행'), 'B3a'); // trains end here: the arrival API names the station itself ("서울방면" at 서울)
  assert.deepEqual(prevOf(g, 'B2', '하행'), ['B1']);
  assert.deepEqual(prevOf(g, 'A1', '내선'), ['A4']);
  assert.deepEqual(directionsAt(g, 'A1'), ['내선']);
  assert.deepEqual(directionsAt(g, 'B3a'), ['하행']); // a terminal still gets trains arriving
  assert.deepEqual(stationIds(g, '서울역'), ['S1', 'S2']);
  assert.deepEqual(g.stations.S1, { name: '서울역', api: '서울', line: '1001' });
});

test('a station the feeds call by another name is asked for and found by that name (삼성(무역센터) and 이수 had no trains and no alerts)', () => {
  const real = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
  for (const [ours, feeds, line, id] of [['삼성(무역센터)', '삼성', '1002', '1002000219'], ['이수', '총신대입구(이수)', '1007', '1007000736'],
    ['화전', '한국항공대', '1063', '1063075318'], ['원곡', '시우', '1093', '1093004021']]) {
    assert.ok(subwayArrivalUrl(ours, 'K').endsWith(`/${encodeURIComponent(feeds)}`), ours);
    assert.ok(stationIds(real, ours).includes(id), ours);
    assert.deepEqual(idsOf(real, line, ours), [id]);
  }
  assert.ok(subwayArrivalUrl('역삼', 'K').endsWith(`/${encodeURIComponent('역삼')}`));
  assert.equal((planRide(real, { run: {}, dwell: {} }, { lineId: '1002', updn: '외선', board: '삼성(무역센터)', dest: '잠실', term: '성수', express: false, before: 0 }) as any).board, '1002000219');
});
