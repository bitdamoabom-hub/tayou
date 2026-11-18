import test from 'node:test';
import assert from 'node:assert/strict';
import { newToken, busTrip, subwayTrip, plateTail, parseShareInput } from '../lib/share-trip.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { LiveTrain } from '../lib/subway-live.ts';

test('newToken: 22 url-safe characters, never the same', () => {
  const a = newToken(), b = newToken();
  assert.match(a, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(a, b);
});

const bus = (plate: string, seq: number, at = false) => ({ plate, seq, at, seats: null, crowd: null, low: false });

test('busTrip: stops left to the destination; arrived at or past it; lost when the bus is gone', () => {
  assert.deepEqual(busTrip(20, '서울74사1234', [bus('서울74사1234', 16)]), { state: 'moving', stopsLeft: 4, sec: null });
  assert.deepEqual(busTrip(20, '경기70아1234', [bus('70아1234', 18)]), { state: 'moving', stopsLeft: 2, sec: null }); // feeds differ in prefix
  assert.equal(busTrip(20, '서울74사1234', [bus('서울74사1234', 20, true)]).state, 'arrived');
  assert.equal(busTrip(20, '서울74사1234', [bus('서울74사1234', 22)]).state, 'arrived');
  assert.equal(busTrip(20, '서울74사1234', [bus('서울74사9999', 16)]).state, 'lost');
  assert.equal(busTrip(20, '서울74사1234', null).state, 'lost');
  assert.equal(busTrip(20, '서울74사1234', [bus('', 16)]).state, 'lost'); // an empty plate matches nothing
});

const st = (n: string) => ({ name: n, api: n, line: '1004' });
const g: Graph = { stations: { A: st('A'), B: st('B'), C: st('C') }, next: { 'A|하행': ['B'], 'B|하행': ['C'] }, express: [], posUpdn: {} };
const times = { run: { 'A>B': 120, 'B>C': 100 }, dwell: {} };
const tr = (o: Partial<LiveTrain>): LiveTrain => ({ line: '1004', no: '4123', updn: '하행', st: 'A', sttus: '2', t: 0, term: 'C', dest: 'C', express: false, last: false, miss: 0, ...o });

test('subwayTrip: stops and seconds from the position feed', () => {
  assert.deepEqual(subwayTrip('4123', '하행', 'C', [tr({})], g, times), { state: 'moving', stopsLeft: 2, sec: 250 });
  assert.equal(subwayTrip('4123', '하행', 'C', [tr({ st: 'C', sttus: '1' })], g, times).state, 'arrived');
  assert.equal(subwayTrip('4123', '하행', 'C', [], g, times).state, 'lost');
  assert.equal(subwayTrip('4123', '하행', 'C', null, g, times).state, 'lost');
});

test('plateTail: last four digits only', () => {
  assert.equal(plateTail('서울74사1234'), '1234');
  assert.equal(plateTail(null), null);
});

test('parseShareInput: bus needs route, number, plate and a stop; subway needs nothing else', () => {
  const ok = { kind: 'bus', routeId: '100100118', routeName: '11-5', plate: '서울74사1234', destSeq: 20 };
  assert.deepEqual(parseShareInput(ok), { ok: true, value: ok });
  assert.deepEqual(parseShareInput({ kind: 'subway' }), { ok: true, value: { kind: 'subway' } });
  for (const bad of [null, { kind: 'tram' }, { ...ok, routeId: 'x' }, { ...ok, routeName: '<b>' }, { ...ok, plate: '' }, { ...ok, destSeq: 0 }, { ...ok, destSeq: 1.5 }]) {
    assert.equal(parseShareInput(bad).ok, false, JSON.stringify(bad));
  }
});
