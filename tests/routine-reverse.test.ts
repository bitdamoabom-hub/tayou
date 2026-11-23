import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backLeg, backText, goRides, oppositeUpdn, reverseBusRide, reverseGoBus, reverseSubwayRide, type Turned } from '../lib/routine-reverse.ts';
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

test('reverseGoBus finds where I boarded on the route when the saved stop order is off, or not given', () => {
  const r = { kind: 'bus', region: 'seoul', routeId: '500', routeName: '500', from: { id: 'o1', seq: 2 }, to: { name: '가는4', seq: 4 } } as const;
  assert.deepEqual([reverseGoBus(route, r)?.board.seq, reverseGoBus(route, r)?.off.seq], [7, 10]); // o1 is seq 1, not 2
  assert.equal(reverseGoBus(route, { ...r, from: { id: 'o1', seq: null } })?.off.seq, 10);
  assert.equal(reverseGoBus(route, { ...r, from: { id: 'nowhere', seq: 1 } }), null);
  assert.equal(reverseGoBus(route, { ...r, to: { name: '가는4', seq: null } }), null);
});

const busBack: Turned = { kind: 'bus', region: 'seoul', routeId: '500', routeName: '500', board: back[1], off: back[4] };
const trainBack: Turned = { kind: 'subway', board: '가양', lineId: '1009', updn: '상행', heading: '당산', off: '당산' };

test('backLeg going straight: one ride, its end is where the way back ends', () => {
  const b = backLeg([busBack]);
  assert.deepEqual([b.first, b.change, b.dest], [busBack, null, { name: '오는10', seq: 10 }]);
  assert.equal(backText(b), '오는7에서 500번 → 오는10까지');
});

test("backLeg changing: the way out's last ride first, changing where it gets off", () => {
  const b = backLeg([busBack, trainBack]); // way out: bus then train
  assert.equal(b.first, trainBack);
  assert.deepEqual(b.change, { off: { name: '당산', seq: null, lng: 0, lat: 0 }, next: busBack }); // a station: placed later
  assert.deepEqual(b.dest, { name: '오는10', seq: 10 });
  assert.equal(backText(b), '가양에서 9호선 당산 방면 → 당산에서 갈아타기 → 500번 → 오는10까지');
  const bb = backLeg([trainBack, busBack]); // a bus first on the way back: its stop has a place
  assert.deepEqual(bb.change?.off, { name: '오는10', seq: 10, lng: back[4].x, lat: back[4].y });
  assert.deepEqual(bb.dest, { name: '당산', seq: null });
});
