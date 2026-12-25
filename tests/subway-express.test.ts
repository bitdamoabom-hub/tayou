import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dropPassingExpress, expressRows, expressStopsFromRows, expressStopsFromTrains, isExpressKind, isExpressStop, nextExpress, withExpress, type ExpressStops } from '../lib/subway-express.ts';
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

const namesOf = (line: string) => Object.values(g.stations).filter(s => s.line === line).map(s => s.name);
const row = (svc: string, ...names: string[]) => names.map(n => ({ 급행명: svc, 역명: n }));

test('API rows: union per line, names matched to the graph', () => {
  const rows = [...row('용산-동인천(특급)', '용산', '구로', '동인천'), ...row('서울역-신창', '서울역', '신창(순천향대)'), ...row('청량리-춘천', '청량리', '가평(자라섬.남이섬)')];
  const services = { '용산-동인천(특급)': '1001', '서울역-신창': '1001', '청량리-춘천': '1067' };
  const r = expressStopsFromRows(rows, services, namesOf);
  assert.deepEqual(r.unknown, []);
  assert.deepEqual(r.unmatched, []);
  assert.deepEqual([...r.stops['1001']].sort(), ['구로', '동인천', '서울역', '신창(순천향대)', '용산'].sort());
  assert.ok(r.stops['1067'].includes('청량리(서울시립대입구)') && r.stops['1067'].some(n => n.startsWith('가평')));
});

test('API rows: unknown services and unmatched names are reported, left-out services add nothing', () => {
  const rows = [...row('새 급행', '용산'), ...row('서울역-인천공항2터미널', '서울역'), ...row('서울역-신창', '없는역')];
  const r = expressStopsFromRows(rows, { '서울역-인천공항2터미널': '', '서울역-신창': '1001' }, namesOf);
  assert.deepEqual(r.unknown, ['새 급행']);
  assert.deepEqual(r.unmatched, ['서울역-신창 없는역']);
  assert.equal(r.stops['1065'], undefined);
});

test('express kinds: 급행 and 특급 count, ITX and 일반 do not', () => {
  assert.deepEqual(['급행', '특급', 'ITX', '일반', ''].map(isExpressKind), [true, true, false, false, false]);
});

test('next express: an ITX (positions directAt 9) is not an express', () => {
  const itx = { ...tr9('여의도', true, 'I'), itx: true as const };
  assert.deepEqual(nextExpress([itx], id('당산', '1009'), '하행', withExpress(g, ex9), times, T0), []);
});

test('passing express trains are dropped at stations they skip, kept at express stops and on lines with no list', () => {
  const t = (kind: string) => ({ no: kind, dest: '고색', kind, last: false, rawSec: 120, stops: 2, arriving: false, status: '', now: '', at: T0 });
  const lines = (id: string) => [{ id, name: '', color: '', directions: [{ updn: '하행', heading: '', trains: [t('일반'), t('급행'), t('ITX')] }] }];
  const exs: ExpressStops = { '1075': ['정자'] };
  assert.deepEqual(dropPassingExpress(lines('1075'), '보정', exs)[0].directions[0].trains.map(x => x.kind), ['일반', 'ITX']);
  assert.deepEqual(dropPassingExpress(lines('1075'), '정자', exs)[0].directions[0].trains.map(x => x.kind), ['일반', '급행', 'ITX']);
  assert.deepEqual(dropPassingExpress(lines('1002'), '보정', exs)[0].directions[0].trains.map(x => x.kind), ['일반', '급행', 'ITX']);
});

test('express services: every stop is a station on its line, and 경의중앙 has both branches', () => {
  const svc = JSON.parse(readFileSync(new URL('../lib/subway-express-services.json', import.meta.url), 'utf8'));
  assert.deepEqual(svc['1063']?.map((s: any) => s.name).sort(), ['문산-서울역', '문산-용문']);
  for (const [line, ss] of Object.entries<any[]>(svc)) for (const s of ss) for (const n of s.stops)
    assert.ok(Object.values(g.stations).some(x => x.line === line && x.name === n), `${s.name} ${n}`);
});

test('dropPassingExpress: 공항철도 직통 (급행 in the feeds) runs from 서울역 to 인천공항1터미널 without a stop', () => {
  const svc = JSON.parse(readFileSync(new URL('../lib/subway-express-services.json', import.meta.url), 'utf8'));
  const row = (kind: string, dest: string) => ({ no: kind, dest, kind, last: false, rawSec: 100, stops: 1, arriving: false, status: '', now: '', at: 0 });
  const at = (name: string) => dropPassingExpress([{ id: '1065', name: '', color: '', directions: [{ updn: '상행', heading: '', trains: [row('일반', '서울'), row('급행', '서울'), row('급행', '인천공항2터미널')] }] }], name, {}, svc)[0].directions[0].trains.length;
  assert.deepEqual([at('홍대입구'), at('김포공항'), at('인천공항1터미널')], [1, 1, 3]);
});

test('dropPassingExpress: the destination says which express it is (1호선 오류동: 용산–동인천 ones pass, 동두천–인천 ones stop)', () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8'));
  const row = (kind: string, dest: string) => ({ no: dest, dest, kind, last: false, rawSec: 100, stops: 1, arriving: false, status: '', now: '', at: 0 });
  const at = (name: string) => dropPassingExpress([{ id: '1001', name: '', color: '', directions: [{ updn: '상행', heading: '', trains: [row('일반', '의정부'), row('급행', '용산'), row('급행', '동두천'), row('급행', '구로')] }] }],
    name, read('subway-express.json'), read('subway-express-services.json'))[0].directions[0].trains.map(t => t.dest);
  assert.deepEqual(at('오류동'), ['의정부', '동두천', '구로']); // 구로: no service ends there, so the line's list decides
  assert.deepEqual(at('영등포'), ['의정부', '용산', '동두천', '구로']);
});
