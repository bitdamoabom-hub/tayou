import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alive, carsOf, doorWords, joinRide, leftMin, nearestDoor, rideGoals, ridePhase, rideShare } from '../lib/subway-ride-page.ts';
import { rideLook } from '../lib/subway-ride.ts';
import type { LiveTrain } from '../lib/subway-live.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };
import segmentsJson from '../lib/subway-segments.json' with { type: 'json' };

const g = graphJson as unknown as Graph, times = segmentsJson as Times, MIN = 60_000, T = 1_800_000_000_000;
const id = (name: string, line = '1004') => Object.entries(g.stations).find(([, s]) => s.line === line && s.name.startsWith(name))![0];
const train = (st: string, sttus: LiveTrain['sttus']): LiveTrain => ({ line: '1004', no: '4658', updn: '상행', st: id(st), sttus, t: T, term: id('불암산'), dest: '불암산', express: false, last: false, miss: 0 });
const look = (st: string, sttus: LiveTrain['sttus']) => rideLook(id('총신대입구'), train(st, sttus), g, times);

test('how far my train is: stops and due time before my station, there from 도착 on', () => {
  const far = look('정부과천청사', '2'), near = look('사당', '2');
  assert.ok(far && !far.there && far.stops === 7 && !far.waiting && far.due > T + 8 * MIN);
  assert.ok(near && !near.there && near.stops === 1 && near.due < far.due);
  assert.deepEqual(look('총신대입구', '1'), { there: true });
  assert.deepEqual(look('동작', '1'), { there: true });
  assert.ok(look('남태령', '1')!.there === undefined && (look('남태령', '1') as { waiting: boolean }).waiting);
});

test('moving, about to arrive, got off', () => {
  const at = (stops: number, sec: number, waiting = false) => ({ stops, due: T + sec * 1000, waiting });
  assert.equal(ridePhase({}, at(3, 300), T), 'ride');
  assert.equal(ridePhase({}, at(1, 50), T), 'near');
  assert.equal(ridePhase({}, at(2, 50, true), T), 'ride'); // still at a platform, another stop first
  assert.equal(ridePhase({}, { there: true }, T), 'after');
  assert.equal(ridePhase({ done: T }, at(3, 300), T), 'after');
  assert.equal(ridePhase({ due: T + 5 * MIN }, null, T), 'ride'); // the feed lost it: the last due time counts on
  assert.equal(ridePhase({ due: T - 10_000 }, null, T), 'near');
  assert.equal(ridePhase({ due: T - 2 * MIN }, null, T), 'after');
  assert.equal(ridePhase({ due: T - 2 * MIN }, null, T, false), 'near'); // opened again: wait for the first answer
  assert.equal(ridePhase({ due: T - MIN }, at(42, 86 * 60), T), 'after'); // 2호선 went past while the screen was off
  assert.equal(ridePhase({ due: T + 5 * MIN }, at(3, 15 * 60), T), 'ride'); // only late
  assert.equal(leftMin({}, at(4, 30, true), T), 3);
  assert.equal(leftMin({}, null, T), null);
});

test('the ride kept on the phone', () => {
  const s = { lineId: '1004', updn: '상행', trainNo: '4658', destName: '사당', before: 0 as const };
  const kept = { ...s, at: T, due: T + MIN, car: 4 };
  assert.deepEqual(joinRide({ ...s, before: 1 }, kept), { ...kept, before: 1 });
  assert.deepEqual(joinRide({ ...s, trainNo: '1' }, kept, T + 5), { ...s, trainNo: '1', at: T + 5 });
  assert.equal(joinRide(s, { ...kept, done: T }).done, T); // got off, but the server didn't hear of it (no signal)
  assert.ok(alive(kept, T + 10 * MIN) && !alive(kept, T + 20 * MIN) && !alive({ ...kept, done: T }, T + 16 * MIN) && !alive({ ...s, at: T }, T + 181 * MIN));
});

test('the band: how far along by the clock, never past either end', () => {
  const r = { at: T, due: T + 10 * MIN };
  assert.deepEqual([T - MIN, T, T + 5 * MIN, T + 12 * MIN].map(n => rideShare(r, n)), [0, 0, 0.5, 1]);
  assert.equal(rideShare({ at: T }, T + MIN), 0); // no due time yet
});

test('doors for my direction, a blank 종착역 meaning the one the file did not name', () => {
  const ex = (toward: string, facility: '계단' | '엘리베이터', car: number, door: number) => ({ line: '4호선', toward, facility, car, door });
  const tr = (end: string, updn: string | undefined, toLine: string, toNext: string, car: number, door: number) => ({ line: '4호선', end, updn, toLine, toNext, car, door });
  const exits = [ex('동작', '엘리베이터', 7, 3), ex('동작', '계단', 9, 2), ex('사당', '계단', 2, 3), ex('사당', '계단', 7, 3)];
  const trs = [tr('불암산(당고개)', '상행', '7호선', '남성', 10, 4), tr('불암산(당고개)', '상행', '7호선', '내방', 10, 4), tr('', undefined, '7호선', '남성', 1, 1)];
  const up = rideGoals(exits, trs, { line: '4호선', updn: '상행', next: '동작(현충원)', prev: '사당' });
  assert.deepEqual(up.map(x => [x.facility ?? x.line, x.doors.map(d => `${d.car}-${d.door}`).join()]), [['계단', '9-2'], ['엘리베이터', '7-3'], ['7호선', '10-4']]);
  const down = rideGoals(exits, trs, { line: '4호선', updn: '하행', next: '사당', prev: '동작' });
  assert.deepEqual(down.map(x => x.doors.map(d => `${d.car}-${d.door}`).join()), ['2-3,7-3', '1-1']);
  assert.deepEqual(nearestDoor(down[0].doors, 6), { car: 7, door: 3 });
  assert.deepEqual(rideGoals(exits, [], { line: '4호선', updn: '상행', prev: '사당' }).length, 2); // a terminus: no next station
  const split = rideGoals([], [tr('a', '상행', '2호선', '방배', 10, 4), tr('a', '상행', '2호선', '낙성대', 4, 2)], { line: '4호선', updn: '상행' });
  assert.deepEqual(split.map(x => x.toward), [['방배'], ['낙성대']]);
});

test('doors in words; no front or back where the numbers may run either way', () => {
  const say = (car: number, door: number, cars: number | null) => doorWords({ car, door }, cars).replaceAll('\u00a0', ' ');
  assert.equal(say(9, 2, 10), '뒤에서 두 번째 칸, 두 번째 문');
  assert.equal(say(1, 1, 8), '맨 앞 칸, 맨 앞 문');
  assert.equal(say(4, 3, null), '4번 칸 3번 문');
  assert.equal(carsOf('4호선', '사당'), 10);
  assert.equal(carsOf('9호선', '여의도'), null);
  assert.equal(carsOf('2호선', '용답'), null);
  assert.equal(carsOf('8호선', '잠실', [{ car: 7, door: 1 }]), null);
});
