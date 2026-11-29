// 길찾기 2단계: 계산 결과 → 화면용 Trip (lib/transit-trips.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNet, type TransitFile } from '../lib/transit-graph.ts';
import { toTrips } from '../lib/transit-trips.ts';
import type { Journey } from '../lib/transit-route.ts';
import type { Graph } from '../lib/subway-graph.ts';
import { LINES } from '../lib/subway.ts';

const g = { stations: { S1: { name: '시청', api: '시청', line: '1002' }, S2: { name: '을지로입구', api: '을지로입구', line: '1002' } },
  next: { 'S1|내선': ['S2'] }, express: [], posUpdn: {} } as unknown as Graph;
const file: TransitFile = {
  built: '', subway: { 시청: [12697700, 3756570], 을지로입구: [12698200, 3756600] },
  stops: [['111', 12697000, 3756000, 3], ['222', 12697600, 3756500, 2]],
  routes: [['9001', '101', '3', 1, 8, null, null, [0, 1], [0, 180]], ['9002', '102', '3', 1, 10, null, null, [0, 1], [0, 200]]],
};
const net = buildNet(file, g, { run: {}, dwell: {} });
const sub = net.routes.findIndex(r => r.kind === 'subway');
const p = (name: string) => net.stops.findIndex(s => s.sub?.name === name);
const journey: Journey = { rides: 2, walkIn: 100, arrive: 1500, walk: 280, legs: [
  { route: 0, board: 0, off: 1, boardPos: 0, offPos: 1, walkAfter: 120 },
  { route: sub, board: p('시청'), off: p('을지로입구'), boardPos: 0, offPos: 1, walkAfter: 60 },
] };
const names = new Map([['111', '정류장가'], ['222', '시청앞']]);

test('toTrips: bus leg with every route between its stops, subway leg with line, direction and colour', () => {
  const [t] = toTrips(net, [journey], names, 12 * 60);
  assert.equal(t.walkIn, 100);
  const [bus, train] = t.legs;
  assert.deepEqual(bus.board, { kind: 'bus', region: 'seoul', stationId: '111', stationName: '정류장가', routeId: '9001', routeName: '101' });
  assert.deepEqual(bus.routes, [{ routeId: '9001', routeName: '101' }, { routeId: '9002', routeName: '102' }]);
  assert.deepEqual([bus.off.name, bus.ride, bus.stops, bus.headway, bus.walkAfter], ['시청앞', 180, 1, 480, 120]);
  assert.deepEqual(train.board, { kind: 'subway', name: '시청', lineId: '1002', updn: '내선', heading: '을지로입구' });
  assert.equal(train.color, LINES['1002'].color);
  assert.deepEqual([train.off.name, train.stops, train.walkAfter], ['을지로입구', 1, 60]);
  assert.deepEqual(bus.path, [[126.97, 37.56], [126.976, 37.565]]); // for the map: every stop ridden, [lng, lat]
  assert.deepEqual(train.path, [[126.977, 37.5657], [126.982, 37.566]]);
  assert.ok(t.key.startsWith('trip:'));
});

test('toTrips: a trip through a stop the DB no longer names is dropped', () => {
  assert.deepEqual(toTrips(net, [journey], new Map([['111', '정류장가']]), 12 * 60), []);
});
