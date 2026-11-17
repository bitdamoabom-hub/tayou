import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePositions, advance, ahead, trainId, MISSING_DROP, type LiveTrain } from '../lib/subway-live.ts';
import { STALE_SEC } from '../lib/subway.ts';
import type { Graph, PositionRow } from '../lib/subway-graph.ts';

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
  assert.deepEqual(parsePositions({ status: 500, code: 'INFO-200', message: '해당하는 데이터가 없습니다.' }, g), []);
  assert.equal(parsePositions({ errorMessage: { code: 'ERROR-500' } }, g), null);
});

test('a line with no posUpdn gives null (stale)', () => {
  assert.equal(parsePositions(ok([row({ subwayId: '1099' })]), g), null);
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
