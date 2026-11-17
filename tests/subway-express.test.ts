import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expressRows, expressStopsFromTrains, isExpressStop, nextExpress, withExpress, type ExpressStops } from '../lib/subway-express.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';
import type { LiveTrain } from '../lib/subway-live.ts';

const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const id = (name: string, line: string) => Object.entries(g.stations).find(([, s]) => s.name === name && s.line === line)![0];
const ex: ExpressStops = { '1009': ['당산', '염창', '가양'] };
const ex9: ExpressStops = JSON.parse(readFileSync(new URL('../lib/subway-express.json', import.meta.url), 'utf8'));
const times: Times = JSON.parse(readFileSync(new URL('../lib/subway-segments.json', import.meta.url), 'utf8'));

test('a station on a line with a list: in it or not', () => {
  assert.equal(isExpressStop(ex, '1009', '당산'), true);
  assert.equal(isExpressStop(ex, '1009', '신목동'), false);
});

test('a line without a list: unknown', () => {
  assert.equal(isExpressStop(ex, '1002', '강남'), null);
});

test('withExpress replaces the observed stops of listed lines only', () => {
  const g2 = withExpress(g, ex);
  assert.ok(g2.express.includes(id('당산', '1009')));
  assert.ok(!g2.express.includes(id('노량진', '1009'))); // observed before, not in this list
  const arex = g.express.filter(x => g.stations[x].line === '1065');
  assert.ok(arex.length > 0 && arex.every(x => g2.express.includes(x))); // other lines keep the observed list
});

// The timetable's EXPRESS_YN can't be used: on 1호선 half the trains at local-only stations (구일, 부개) are 'D'.
test('trains that skip stations are express; their stops are the express stops', () => {
  const at = (name: string, t: string) => ({ name, t });
  const trains = [
    { no: 'L1', stops: [at('여의도', '06:00:00'), at('국회의사당', '06:02:00'), at('당산', '06:04:00')] }, // local, every station
    { no: 'E1', stops: [at('여의도', '06:10:00'), at('당산', '06:13:00')] }, // skips 국회의사당
  ];
  assert.deepEqual(expressStopsFromTrains(g, '1009', trains).sort(), ['당산', '여의도']);
});

test('a station with no timetable is not a skip', () => {
  const trains = [{ no: 'L', stops: [{ name: '여의도', t: '06:00:00' }, { name: '당산', t: '06:04:00' }] }];
  assert.deepEqual(expressStopsFromTrains(g, '1009', trains, new Set(['여의도', '당산'])), []);
});

test('a train seen at one station only says nothing', () => {
  assert.deepEqual(expressStopsFromTrains(g, '1009', [{ no: 'X', stops: [{ name: '당산', t: '06:00:00' }] }]), []);
});

test('express rows of a drawn view: indexes on a listed line, null otherwise', () => {
  assert.deepEqual(expressRows(ex, '1009', ['신목동', '염창', '등촌', '당산']), [1, 3]);
  assert.equal(expressRows(ex, '1002', ['강남', '역삼']), null);
});

const T0 = 1_700_000_000_000;
const tr9 = (st: string, express: boolean, no: string, t = T0): LiveTrain =>
  ({ line: '1009', no, updn: '하행', st: id(st, '1009'), sttus: '2', t, term: id('김포공항', '1009'), dest: '김포공항', express, last: false, miss: 0 });

test('next express: express trains coming to my station, soonest first, at most 2, locals left out', () => {
  const trains = [tr9('노량진', true, 'E1'), tr9('여의도', true, 'E2'), tr9('국회의사당', false, 'L1'), tr9('동작(현충원)', true, 'E3')];
  const got = nextExpress(trains, id('당산', '1009'), '하행', withExpress(g, ex9), times, T0);
  assert.deepEqual(got.map(x => x.no), ['E2', 'E1']);
  assert.ok(got[0].sec > 0 && got[0].sec < got[1].sec);
});

test('next express: none at a station express trains pass', () => {
  assert.deepEqual(nextExpress([tr9('당산', true, 'E1')], id('선유도', '1009'), '하행', withExpress(g, ex9), times, T0), []);
});

test('next express: seconds count down from the train report', () => {
  const [a] = nextExpress([tr9('여의도', true, 'E')], id('당산', '1009'), '하행', withExpress(g, ex9), times, T0);
  const [b] = nextExpress([tr9('여의도', true, 'E')], id('당산', '1009'), '하행', withExpress(g, ex9), times, T0 + 30_000);
  assert.equal(b.sec, Math.max(0, a.sec - 30));
});
