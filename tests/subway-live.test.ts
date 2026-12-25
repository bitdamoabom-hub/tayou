import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePositions, advance, ahead, trainId, learn, eta, stationView, MISSING_DROP, ALPHA, DEFAULT_DWELL_SEC, LEFT_LATE_SEC, ENTER_SEC, passRun, type LiveTrain, type LiveEvent } from '../lib/subway-live.ts';
import { withSchedule } from '../lib/subway-eta.ts';
import { LINES, STALE_SEC, SUBWAY_PER_STOP_SEC, type SubwayLine, type SubwayTrain } from '../lib/subway.ts';
import type { Graph, PositionRow } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';

// 1호선 하행 회기(H) → 청량리(C) → 제기동(J); 상행 back.
const g: Graph = {
  stations: { H: { name: '회기', api: '회기', line: '1001' }, C: { name: '청량리', api: '청량리', line: '1001' }, J: { name: '제기동', api: '제기동', line: '1001' } },
  next: { 'H|하행': ['C'], 'C|하행': ['J'], 'J|상행': ['C'], 'C|상행': ['H'] },
  express: [], posUpdn: { '1001': { '0': '상행', '1': '하행' } },
};
const row = (over: Partial<PositionRow> = {}): PositionRow => ({
  subwayId: '1001', statnId: 'C', statnNm: '청량리', trainNo: '0079', recptnDt: '2026-11-17 10:13:34', updnLine: '1',
  statnTid: 'J', statnTnm: '제기동종착', trainSttus: '1', directAt: '0', lstcarAt: '0', ...over,
});
const ok = (rows: PositionRow[]) => ({ errorMessage: { status: 200, code: 'INFO-000' }, realtimePositionList: rows });
const T0 = Date.parse('2026-11-17T10:13:34+09:00');
const tr = (over: Partial<LiveTrain> = {}): LiveTrain =>
  ({ line: '1001', no: '0079', updn: '하행', st: 'C', sttus: '1', t: T0, term: 'J', dest: '제기동', express: false, last: false, miss: 0, ...over });
const one = (t: LiveTrain) => new Map([[trainId(t), t]]);

test('maps updnLine through posUpdn and strips 종착 from the destination', () => {
  const [t] = parsePositions(ok([row({ statnTnm: '인천종착', directAt: '1', lstcarAt: '1' })]), g)!;
  assert.deepEqual(t, { line: '1001', no: '0079', updn: '하행', st: 'C', sttus: '1', t: T0, term: 'J', dest: '인천', express: true, last: true, miss: 0 });
  const [i] = parsePositions(ok([row({ directAt: '9' })]), g)!; // 경춘 ITX: skips stations like an express, but isn't one for screens
  assert.equal(i.express, true);
  assert.equal(i.itx, true);
  assert.deepEqual(parsePositions({ status: 500, code: 'INFO-200', message: '해당하는 데이터가 없습니다.' }, g), []);
  assert.equal(parsePositions({ errorMessage: { code: 'ERROR-500' } }, g), null);
});

test('a line with no posUpdn gives null (stale)', () => {
  assert.equal(parsePositions(ok([row({ subwayId: '1099' })]), g), null);
});

test('2호선 성수지선: the position feed has its two directions swapped (live 2026-12-25: #1602 외선 in the arrival feed, 내선 here)', () => {
  const real: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
  const updn = (o: Partial<PositionRow>) => parsePositions(ok([row({ subwayId: '1002', ...o })]), real)![0].updn;
  assert.equal(updn({ trainNo: '1602', statnId: '1002002112', statnTid: '1002000211', statnTnm: '성수지선', updnLine: '0' }), '외선'); // 신답 → 성수
  assert.equal(updn({ trainNo: '1601', statnId: '1002000211', statnTid: '1002002114', statnTnm: '신설동', updnLine: '1' }), '내선'); // at 성수, for 신설동
  assert.equal(updn({ trainNo: '2226', statnId: '1002000211', statnTid: '1002000211', statnTnm: '성수종착', updnLine: '0' }), '내선'); // the circle at 성수
  assert.equal(updn({ trainNo: '5603', statnId: '1002002342', statnTid: '1002000234', statnTnm: '신도림지선', updnLine: '1' }), '외선'); // 신정지선 agrees
});

test('same train twice: the newest row wins', () => {
  // live 2026-11-17 #0079: 청량리 출발 10:13:22 and 회기 도착 10:13:34
  const ts = parsePositions(ok([row({ statnId: 'C', trainSttus: '2', recptnDt: '2026-11-17 10:13:22' }), row({ statnId: 'H', trainSttus: '1' })]), g)!;
  assert.equal(ts.length, 1);
  assert.equal(ts[0].st, 'H');
  assert.equal(ts[0].sttus, '1');
});

test('same train twice at the same time: the one further along wins', () => {
  const ts = parsePositions(ok([row({ statnId: 'H', trainSttus: '2' }), row({ statnId: 'C', trainSttus: '1' })]), g)!;
  assert.deepEqual(ts.map(t => [t.st, t.sttus]), [['C', '1']]);
});

test('ahead compares along the way, then by status at one station', () => {
  assert.equal(ahead(tr({ st: 'C' }), tr({ st: 'H', sttus: '2' }), g), true);
  assert.equal(ahead(tr({ st: 'H', sttus: '2' }), tr({ st: 'C' }), g), false);
  assert.equal(ahead(tr({ sttus: '2' }), tr({ sttus: '0' }), g), true);
  assert.equal(ahead(tr({ sttus: '0' }), tr({ sttus: '3' }), g), true);
});

test('a row behind the known position is ignored', () => {
  const { state, events } = advance(one(tr({ st: 'C', sttus: '1' })), [tr({ st: 'H', sttus: '2', t: T0 + 20_000 })], g, T0 + 20_000);
  assert.equal(state.get(trainId(tr()))!.st, 'C');
  assert.deepEqual(events, []);
});

test('same station, status order 3 < 0 < 1 < 2 never goes back', () => {
  const { state } = advance(one(tr({ sttus: '2' })), [tr({ sttus: '1', t: T0 + 20_000 })], g, T0 + 20_000);
  assert.equal(state.get(trainId(tr()))!.sttus, '2');
});

test('events: arrive on first 0/1 at a station, depart on 2', () => {
  const a = advance(one(tr({ st: 'H', sttus: '2' })), [tr({ st: 'C', sttus: '0', t: T0 + 60_000 })], g, T0 + 60_000);
  assert.deepEqual(a.events, [{ id: trainId(tr()), line: '1001', updn: '하행', express: false, kind: 'arrive', st: 'C', t: T0 + 60_000 }]);
  const b = advance(a.state, [tr({ st: 'C', sttus: '1', t: T0 + 70_000 })], g, T0 + 70_000);
  assert.deepEqual(b.events, []); // 진입 → 도착 is the same arrival
  const c = advance(b.state, [tr({ st: 'C', sttus: '2', t: T0 + 100_000 })], g, T0 + 100_000);
  assert.deepEqual(c.events.map(e => [e.kind, e.st, e.t]), [['depart', 'C', T0 + 100_000]]);
  const d = advance(c.state, [tr({ st: 'C', sttus: '2', t: T0 + 100_000 })], g, T0 + 105_000);
  assert.deepEqual(d.events, []); // unchanged row, no repeat
});

test('a train seen as 3 at X after 0/1 at the station before gives a depart event there', () => {
  const { events } = advance(one(tr({ st: 'H', sttus: '1' })), [tr({ st: 'C', sttus: '3', t: T0 + 30_000 })], g, T0 + 30_000);
  assert.deepEqual(events.map(e => [e.kind, e.st, e.t]), [['depart', 'H', T0 + 30_000]]);
});

test('a missing train is dropped after MISSING_DROP fetches', () => {
  let state = one(tr());
  for (let i = 1; i < MISSING_DROP; i++) {
    state = advance(state, [], g, T0 + i * 5000).state;
    assert.equal(state.get(trainId(tr()))!.miss, i);
  }
  assert.equal(advance(state, [], g, T0 + MISSING_DROP * 5000).state.size, 0);
});

test('a train whose last event is older than STALE_SEC is dropped', () => {
  const now = T0 + STALE_SEC * 1000 + 1;
  assert.equal(advance(new Map(), [tr()], g, now).state.size, 0);
  assert.equal(advance(new Map(), [tr()], g, now - 2).state.size, 1);
});

// ── learning, ETA, station view ──
// 2호선 외선 A(가)→B(나)→C(다)→D(라)→E(마), 내선 E→D→C; C is an express stop, B is not. 5호선 하행 P→Q→R1 | R2.
const g2: Graph = {
  stations: {
    A: { name: '가', api: '가', line: '1002' }, B: { name: '나', api: '나', line: '1002' }, C: { name: '다', api: '다', line: '1002' },
    D: { name: '라', api: '라', line: '1002' }, E: { name: '마', api: '마', line: '1002' },
    P: { name: '파', api: '파', line: '1005' }, Q: { name: '큐', api: '큐', line: '1005' }, R1: { name: '알1', api: '알1', line: '1005' }, R2: { name: '알2', api: '알2', line: '1005' },
  },
  next: { 'A|외선': ['B'], 'B|외선': ['C'], 'C|외선': ['D'], 'D|외선': ['E'], 'E|내선': ['D'], 'D|내선': ['C'], 'P|하행': ['Q'], 'Q|하행': ['R1', 'R2'] },
  express: ['C'], posUpdn: {},
};
const times = (): Times => ({ run: { 'A>B': 60, 'B>C': 90, 'C>D': 100 }, dwell: { 'A|외선': 20, 'B|외선': 30, 'C|외선': 40 } });
const t2 = (over: Partial<LiveTrain> = {}): LiveTrain =>
  ({ line: '1002', no: '2001', updn: '외선', st: 'A', sttus: '2', t: T0, term: 'E', dest: '마', express: false, last: false, miss: 0, ...over });
const e = (kind: LiveEvent['kind'], st: string, sec: number, over: Partial<LiveEvent> = {}): LiveEvent =>
  ({ id: '1002|2001|외선', line: '1002', updn: '외선', express: false, kind, st, t: T0 + sec * 1000, ...over });

test('learn: depart A then arrive B (one hop) updates run A>B by EWMA, from when it really left (출발 is stamped late)', () => {
  const tm: Times = { run: { 'A>B': 90 }, dwell: {} };
  const last = new Map<string, LiveEvent>();
  learn(tm, [e('depart', 'A', 0), e('arrive', 'B', 120)], last, g2);
  assert.equal(tm.run['A>B'], 90 + ALPHA * (120 + LEFT_LATE_SEC - 90));
  learn(tm, [e('depart', 'B', 200), e('arrive', 'C', 280)], last, g2);
  assert.equal(tm.run['B>C'], 80 + LEFT_LATE_SEC); // no start value: the first sample sets it
});

test('learn: arrive then depart at one station updates dwell', () => {
  const tm: Times = { run: {}, dwell: {} };
  learn(tm, [e('arrive', 'B', 0), e('depart', 'B', LEFT_LATE_SEC + 25)], new Map(), g2);
  assert.equal(tm.dwell['B|외선'], 25);
});

test('learn ignores multi-hop gaps, express trains, run outside 20–900 s, dwell outside 5–300 s', () => {
  const tm: Times = { run: {}, dwell: {} };
  const go = (evs: LiveEvent[]) => learn(tm, evs, new Map(), g2);
  go([e('depart', 'A', 0), e('arrive', 'C', 200)]);
  go([e('depart', 'A', 0, { express: true }), e('arrive', 'B', 60, { express: true })]);
  go([e('depart', 'A', 0), e('arrive', 'B', 15 - LEFT_LATE_SEC)]);
  go([e('depart', 'A', 0), e('arrive', 'B', 1000)]);
  go([e('arrive', 'B', 0), e('depart', 'B', 2)]);
  go([e('arrive', 'B', 0), e('depart', 'B', 400)]);
  assert.deepEqual(tm, { run: {}, dwell: {} });
});

test('eta at the station itself: 0 stops, 0 s when 0/1; null when 2', () => {
  assert.deepEqual(eta(t2({ st: 'C', sttus: '1' }), 'C', g2, times()), { stops: 0, sec: 0 });
  assert.deepEqual(eta(t2({ st: 'C', sttus: '0' }), 'C', g2, times()), { stops: 0, sec: 0 });
  assert.equal(eta(t2({ st: 'C', sttus: '2' }), 'C', g2, times()), null);
});

test('eta sums runs and dwells from when the train really left; unknown run uses SUBWAY_PER_STOP_SEC', () => {
  assert.deepEqual(eta(t2({ st: 'A', sttus: '1' }), 'C', g2, times()), { stops: 2, sec: 20 + 60 + 30 + 90 }); // 도착 is stamped on time
  assert.deepEqual(eta(t2({ st: 'A', sttus: '0' }), 'C', g2, times()), { stops: 2, sec: ENTER_SEC + 20 + 60 + 30 + 90 }); // 진입 comes before it
  assert.deepEqual(eta(t2({ st: 'A', sttus: '2' }), 'C', g2, times()), { stops: 2, sec: 60 + 30 + 90 - LEFT_LATE_SEC }); // 출발 comes late
  assert.deepEqual(eta(t2({ st: 'C', sttus: '2' }), 'E', g2, times()), { stops: 2, sec: 100 + DEFAULT_DWELL_SEC + SUBWAY_PER_STOP_SEC - LEFT_LATE_SEC });
  assert.deepEqual(eta(t2({ st: 'A', sttus: '2' }), 'B', g2, { run: { 'A>B': 30 }, dwell: {} }), { stops: 1, sec: 0 }); // never before the stamp
  assert.equal(eta(t2({ st: 'C', sttus: '2' }), 'A', g2, times()), null); // behind it
});

test('eta for status 3 at X counts one more stop and the run into X', () => {
  assert.deepEqual(eta(t2({ st: 'B', sttus: '3' }), 'C', g2, times()), { stops: 2, sec: 60 + 30 + 90 - LEFT_LATE_SEC }); // 전역출발 comes as late as 출발
  assert.deepEqual(eta(t2({ st: 'C', sttus: '3' }), 'C', g2, times()), { stops: 1, sec: 90 - LEFT_LATE_SEC });
});

test('express train skips a non-express station: no dwell there, and it leaves it at speed', () => {
  const g3: Graph = { ...g2, express: ['A', 'C'] }, x = (o: Partial<LiveTrain>) => eta(t2({ express: true, ...o }), 'C', g3, times());
  assert.equal(eta(t2({ express: true }), 'B', g3, times()), null);
  assert.deepEqual(x({ st: 'A', sttus: '1' }), { stops: 2, sec: Math.round(20 + 60 + 90 * passRun('1002')) });
  assert.deepEqual(x({ st: 'B', sttus: '0' }), { stops: 1, sec: Math.round(ENTER_SEC + 90 * passRun('1002')) });
  for (const sttus of ['1', '2'] as const) assert.deepEqual(x({ st: 'B', sttus }), { stops: 1, sec: Math.round(90 * passRun('1002')) }); // no wait at B, so its 출발 isn't late
  assert.equal(x({ line: '1001', st: 'B', sttus: '1' })!.sec, 63); // 1호선 expresses gain less: 0.7 of a local's 90 s, 9호선 0.55
});

test('eta: an express never takes the long stop where locals wait for it to pass', () => {
  const at = (express: boolean, sec: number) => eta(t2({ express, sttus: '1' }), 'C', g2, { ...times(), dwell: { ...times().dwell, 'A|외선': sec } }, () => true)!.sec;
  assert.equal(at(false, 155) - at(false, 30), 125);
  assert.equal(at(true, 155), at(true, 30));
});

test('eta: the caller can say where an express stops (1호선 runs several services)', () => {
  const stops = (id: string) => id === 'A' || id === 'B' || id === 'C';
  assert.deepEqual(eta(t2({ express: true, sttus: '1' }), 'C', g2, times(), stops), { stops: 2, sec: 20 + 60 + 30 + 90 });
});

test('other-branch train not listed', () => {
  const other = t2({ line: '1005', updn: '하행', st: 'P', term: 'R2', dest: '알2' });
  assert.equal(eta(other, 'R1', g2, times()), null);
  assert.deepEqual(stationView('알1', [other], g2, times(), new Set())!.lines[0].directions[0].trains, []);
  assert.equal(stationView('알2', [other], g2, times(), new Set())!.lines[0].directions[0].trains.length, 1);
});

test('stationView: same shape as /api/subway/arrivals, 2 soonest per direction, heading from the graph', () => {
  const trains = [t2({ no: 'far', st: 'A', sttus: '1' }), t2({ no: 'near', st: 'B', sttus: '2', express: true }), t2({ no: 'mid', st: 'A', sttus: '2' })];
  const v = stationView('다', trains, g2, times(), new Set())!;
  assert.deepEqual(v.stale, []);
  assert.equal(v.lines.length, 1);
  const { id, name, color, directions } = v.lines[0];
  assert.deepEqual({ id, name, color }, { id: '1002', name: LINES['1002'].name, color: LINES['1002'].color });
  assert.deepEqual(directions.map(d => [d.updn, d.heading]), [['내선', '다'], ['외선', '라']]);
  assert.deepEqual(directions[0].trains, []);
  assert.deepEqual(directions[1].trains, [
    { no: 'near', dest: '마', kind: '급행', last: false, rawSec: Math.round(90 * passRun('1002')), stops: 1, arriving: false, status: '나 출발', now: '나', at: T0 },
    { no: 'mid', dest: '마', kind: '일반', last: false, rawSec: 180 - LEFT_LATE_SEC, stops: 2, arriving: false, status: '가 출발', now: '가', at: T0 },
  ]);
  const here = stationView('다', [t2({ st: 'C', sttus: '0' })], g2, times(), new Set())!.lines[0].directions[1].trains[0];
  assert.deepEqual([here.arriving, here.status, here.stops, here.rawSec], [true, '진입 중', 0, 0]);
});

test('stationView heading drops the bracketed part like the arrival API ("교대(법원.검찰청)" → "교대")', () => {
  const gb: Graph = { ...g2, stations: { ...g2.stations, D: { name: '라(법원.검찰청)', api: '라', line: '1002' } } };
  assert.equal(stationView('다', [], gb, times(), new Set())!.lines[0].directions[1].heading, '라');
});

test('stationView lists stale lines only in stale', () => {
  assert.deepEqual(stationView('다', [t2()], g2, times(), new Set(['1002'])), { lines: [], stale: ['1002'] });
});

test('stationView is the same string for the same input (no clock inside)', () => {
  const trains = [t2(), t2({ no: '2', st: 'B' })];
  assert.equal(JSON.stringify(stationView('라', trains, g2, times(), new Set())), JSON.stringify(stationView('라', trains, g2, times(), new Set())));
});

test('stationView of an unknown name is null', () => {
  assert.equal(stationView('없는역', [], g2, times(), new Set()), null);
});

// withSchedule's fill: arrival API rows (외선 toward 다) plus the position feed's trains it left out.
const fill = (api: SubwayLine[], name: string, pos: LiveTrain[]) => withSchedule(api, name, g2, times(), {}, { pos, now: T0, fill: 3 });
const apiRow = (over: Partial<SubwayTrain> = {}): SubwayTrain =>
  ({ no: '2001', dest: '마', kind: '일반', last: false, rawSec: 120, stops: 1, arriving: false, status: '전역 출발', now: '나', at: T0, ...over });
const apiLines = (trains: SubwayTrain[]): SubwayLine[] =>
  [{ id: '1002', name: LINES['1002'].name, color: LINES['1002'].color, directions: [{ updn: '외선', heading: '라', trains }] }];

test('fill adds a train the arrival API left out, soonest first (사당: 진접 train missing)', () => {
  const api = apiLines([apiRow({ no: 'gone', arriving: true, rawSec: null, stops: 0, status: '도착', now: '다' }), apiRow({ no: 'far', rawSec: 600, stops: 2 })]);
  const pos = [t2({ no: 'far', st: 'A', sttus: '1' }), t2({ no: 'mid', st: 'B', sttus: '2', dest: '진접' })];
  const [d] = fill(api, '다', pos)[0].directions;
  assert.deepEqual(d.trains.map(t => [t.no, t.dest]), [['gone', '마'], ['mid', '진접'], ['far', '마']]);
  assert.equal(d.trains[1].rawSec, 90 - LEFT_LATE_SEC); // from the position feed
});

test('fill adds nothing when the API already lists every train', () => {
  const api = apiLines([apiRow({ no: 'a', rawSec: 90 }), apiRow({ no: 'b', rawSec: 300, stops: 2 })]);
  const nos = (x: SubwayLine[]) => x[0].directions[0].trains.map(t => t.no);
  assert.deepEqual(nos(fill(api, '다', [t2({ no: 'a', st: 'B' }), t2({ no: 'b', st: 'A', sttus: '1' })])), ['a', 'b']);
  const zero = apiLines([apiRow({ no: '0079' })]); // the same train with or without leading zeros
  assert.deepEqual(nos(fill(zero, '다', [t2({ no: '79', st: 'B' })])), ['0079']);
});

test('fill: no position trains, a missed train or an unknown station leave the lines unchanged', () => {
  const api = apiLines([apiRow()]);
  assert.deepEqual(fill(api, '다', []), api);
  assert.deepEqual(fill(api, '다', [t2({ no: 'x', st: 'B', miss: 1 })]), api);
  assert.deepEqual(fill(api, '없는역', [t2({ no: 'x', st: 'B' })]), api);
});

test('fill keeps that many rows a direction', () => {
  const api = apiLines([apiRow({ no: 'x', arriving: true, stops: 0, rawSec: null }), apiRow({ no: 'y', rawSec: 500, stops: 2 })]);
  const pos = [t2({ no: 'p', st: 'B', sttus: '2' }), t2({ no: 'q', st: 'A', sttus: '2' })];
  assert.equal(fill(api, '다', pos)[0].directions[0].trains.length, 3);
});
