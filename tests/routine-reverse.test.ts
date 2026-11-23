import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goRides, oppositeUpdn, reverseBusRide, reverseSubwayRide } from '../lib/routine-reverse.ts';
import type { RouteStop } from '../lib/bus-position.ts';

// A straight two-way route: out along lat 37.5 (seq 1~5, east), back 30 m north of it (seq 6~10, west).
const out = [0, 1, 2, 3, 4].map(i => ({ seq: i + 1, id: `o${i + 1}`, name: `가는${i + 1}`, x: 127 + i * 0.01, y: 37.5 }));
const back = [4, 3, 2, 1, 0].map((i, k) => ({ seq: k + 6, id: `b${k + 6}`, name: `오는${k + 6}`, x: 127 + i * 0.01, y: 37.50027 }));
const route: RouteStop[] = [...out, ...back];

test('oppositeUpdn swaps the direction', () => {
  assert.deepEqual(['상행', '하행', '내선', '외선', 'x'].map(oppositeUpdn), ['하행', '상행', '외선', '내선', null]);
});

test('reverseBusRide boards across from where the way out ended and gets off across from where it began', () => {
  const r = reverseBusRide(route, 1, 4);
  assert.equal(r?.board.seq, 7); // across from 가는4
  assert.equal(r?.off.seq, 10); // across from 가는1
});

test('reverseBusRide gives null when the bus does not come back near those stops', () => {
  const far = [...out, ...back.map(s => ({ ...s, y: 37.505 }))]; // the way back runs 550 m away
  assert.equal(reverseBusRide(far, 1, 4), null);
  assert.equal(reverseBusRide(route, 1, 99), null); // unknown stop
});

const busPlace = { kind: 'bus', f: { region: 'seoul', id: 'o1', name: '가는1' } } as const;
const busWhat = { kind: 'bus', a: { routeId: 500, routeName: '500', staOrder: 1 } } as const;
const noX = { on: false, off: null, place: null, what: null, dest: null };

test('goRides: nothing without an end; one ride going straight', () => {
  assert.equal(goRides({ place: busPlace, what: busWhat, dest: null, xfer: noX }), null);
  assert.deepEqual(goRides({ place: busPlace, what: busWhat, dest: { name: '가는4', seq: 4 }, xfer: noX }), [
    { kind: 'bus', region: 'seoul', routeId: '500', routeName: '500', from: { id: 'o1', seq: 1 }, to: { name: '가는4', seq: 4 } }]);
});

test('goRides: a bus then a train when changing, null without the second ride end', () => {
  const xfer = { on: true, off: { name: '당산역', seq: 4 }, place: { kind: 'subway', f: { name: '당산' } } as const,
    what: { kind: 'subway', lineId: '1009', updn: '하행' } as const, dest: { name: '가양', seq: null } };
  const r = goRides({ place: busPlace, what: busWhat, dest: null, xfer });
  assert.equal(r?.length, 2);
  assert.deepEqual(r?.[0].kind === 'bus' && r[0].to, { name: '당산역', seq: 4 });
  assert.deepEqual(r?.[1], { kind: 'subway', lineId: '1009', updn: '하행', from: '당산', to: '가양' });
  assert.equal(goRides({ place: busPlace, what: busWhat, dest: null, xfer: { ...xfer, dest: null } }), null);
});

test('reverseSubwayRide boards where the way out ended, the other way', () => {
  assert.deepEqual(reverseSubwayRide({ kind: 'subway', lineId: '1002', updn: '외선', from: '신도림', to: '당산' }),
    { board: '당산', lineId: '1002', updn: '내선', heading: '신도림', off: '신도림' });
});

test('reverseBusRide never rides the way out again on a very short trip', () => {
  // 가는1 → 가는2 is ~90 m: outbound stops are within 300 m of both ends, but the way back must get closer to where I began
  const short = [...out.map(s => ({ ...s, x: 127 + (s.seq - 1) * 0.001 })), ...back.map(s => ({ ...s, x: 127 + (10 - s.seq) * 0.001, y: 37.5018 }))]; // way back on a road 200 m north
  const r = reverseBusRide(short, 1, 2);
  assert.deepEqual(r && [r.board.seq, r.off.seq], [9, 10]); // on the way back, not 가는1→2 or 가는2→3 again
});
