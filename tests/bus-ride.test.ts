import test from 'node:test';
import assert from 'node:assert/strict';
import { pickBoardedBus, busRideDecision, busRideMessage, parseBusRideInput, alertStopName, stopMatches, planRideFeeds, wayStopSeq, type BusRideRow } from '../lib/bus-ride.ts';
import type { BusPos } from '../lib/bus-position.ts';

const bus = (plate: string, seq: number, at = false): BusPos => ({ plate, seq, at, seats: null, crowd: null, low: false });

test('pickBoardedBus: the bus at or just around my stop, nearest first', () => {
  const buses = [bus('A1', 3), bus('B2', 9), bus('C3', 11), bus('D4', 20)];
  assert.equal(pickBoardedBus(buses, 10)?.plate, 'B2'); // 9 and 11 tie: the one still coming wins
  assert.equal(pickBoardedBus([bus('X', 10), bus('Y', 9)], 10)?.plate, 'X');
  assert.equal(pickBoardedBus([bus('X', 11)], 10)?.plate, 'X'); // already left my stop with me on it
  assert.equal(pickBoardedBus([bus('X', 7), bus('Y', 13)], 10), null); // nothing near
});

test('pickBoardedBus: a given plate must be near my stop and before the destination', () => {
  const buses = [bus('A1', 6), bus('B2', 10)];
  assert.equal(pickBoardedBus(buses, 10, 'B2')?.plate, 'B2');
  assert.equal(pickBoardedBus(buses, 10, 'A1'), null); // 4 stops away: not on it yet
  assert.equal(pickBoardedBus(buses, 10, 'ZZ'), null);
});

test('pickBoardedBus: a known plate is found up to 3 stops past my stop (탔어요 tapped after it left); without one only ±1', () => {
  assert.equal(pickBoardedBus([bus('P', 13)], 10, 'P')?.plate, 'P');
  assert.equal(pickBoardedBus([bus('P', 14)], 10, 'P'), null); // 4 past: more likely a stale plate than my bus
  assert.equal(pickBoardedBus([bus('P', 12)], 10), null); // no plate: could be any bus that went by
});

const row = (o: Partial<BusRideRow> = {}): BusRideRow =>
  ({ routeName: '721', plate: 'B2', destSeq: 15, destName: '광화문', before: 1, seenAt: 0, expiresAt: 10_000_000, ...o });

test('busRideDecision: notify once the destination is `before` stops away or closer', () => {
  assert.equal(busRideDecision(row(), bus('B2', 12), 1000), 'wait'); // 3 to go
  assert.equal(busRideDecision(row(), bus('B2', 14), 1000), 'notify'); // next stop
  assert.equal(busRideDecision(row({ before: 2 }), bus('B2', 13), 1000), 'notify');
  assert.equal(busRideDecision(row({ before: 0 }), bus('B2', 15, true), 1000), 'notify');
  assert.equal(busRideDecision(row({ before: 2 }), bus('B2', 17), 1000), 'notify'); // went past between rounds: tell anyway
});

test('busRideDecision 도착할 때, Seoul: by the distance left, not once the bus is there (the feed is ~17 s behind)', () => {
  const destAt = { lng: 126.977, lat: 37.571 }, r = row({ before: 0, destAt });
  const from = (m: number, seq: number, at = false): BusPos => ({ ...bus('B2', seq, at), veh: '107012001', gps: { x: destAt.lng, y: destAt.lat - m / 111_200 } });
  assert.equal(busRideDecision(r, from(700, 14), 1000), 'wait'); // a long stretch
  assert.equal(busRideDecision(r, from(550, 14), 1000), 'notify');
  assert.equal(busRideDecision(r, from(550, 14, true), 1000), 'notify'); // short hop: "left the stop before" is read when it is nearly here
  assert.equal(busRideDecision(r, from(250, 13), 1000), 'notify'); // two very short hops
  assert.equal(busRideDecision(r, from(400, 13), 1000), 'wait');
  assert.equal(busRideDecision(r, from(0, 12), 1000), 'wait'); // the road comes back past my stop
  assert.equal(busRideDecision({ ...r, before: 1 }, from(250, 13), 1000), 'notify');
  assert.equal(busRideDecision({ ...r, before: 1 }, from(900, 14), 1000), 'notify'); // 한 정거장 전 stays: at the stop before
});

test('busRideDecision 도착할 때 elsewhere: at the stop before mine, the last news before the doors open (GPS moves only at stops)', () => {
  const destAt = { lng: 126.977, lat: 37.571 }, r = row({ before: 0, destAt });
  assert.equal(busRideDecision(r, bus('B2', 14, true), 1000), 'notify'); // GBIS: no GPS
  assert.equal(busRideDecision(r, { ...bus('B2', 14), gps: { x: destAt.lng, y: destAt.lat - 0.02 } }, 1000), 'notify'); // TAGO, Daejeon
  assert.equal(busRideDecision(r, bus('B2', 13), 1000), 'wait');
});

test('busRideDecision: lost after 10 minutes unseen, expired after 3 hours', () => {
  assert.equal(busRideDecision(row(), undefined, 9 * 60_000), 'wait');
  assert.equal(busRideDecision(row(), undefined, 11 * 60_000), 'lost');
  assert.equal(busRideDecision(row(), bus('B2', 12), 10_000_001), 'expire');
});

test('busRideMessage: stops left, arrived, passed, lost', () => {
  assert.equal(busRideMessage(row(), bus('B2', 14)), '🚌 다음 정류장 광화문에서 내리세요 · 721');
  assert.equal(busRideMessage(row(), bus('B2', 13)), '🚌 2정거장 뒤 광화문에서 내리세요 · 721');
  assert.equal(busRideMessage(row(), bus('B2', 15, true)), '🚌 지금 광화문에 도착했어요 · 내리세요');
  assert.equal(busRideMessage(row(), bus('B2', 16)), '🚌 광화문을 지났을 수 있어요 · 위치를 확인해 주세요');
  assert.equal(busRideMessage(row(), undefined), '🚌 버스 위치를 놓쳤어요 · 광화문에서 내리는 건 직접 확인해 주세요');
});

test('parseBusRideInput', () => {
  const ok = { routeId: '100100118', routeName: '721', boardSeq: 10, destSeq: 15, before: 1 };
  assert.deepEqual(parseBusRideInput(ok), { ok: true, value: { ...ok, plate: null } });
  assert.deepEqual(parseBusRideInput({ ...ok, plate: '서울74사1234' }), { ok: true, value: { ...ok, plate: '서울74사1234' } });
  for (const bad of [null, { ...ok, routeId: 'x' }, { ...ok, destSeq: 10 }, { ...ok, before: 3 }, { ...ok, boardSeq: 0 }, { ...ok, plate: 'a'.repeat(30) }, { ...ok, routeName: '' }])
    assert.equal(parseBusRideInput(bad).ok, false);
});

test('alertStopName: the stop where the push goes out, null when it would go out as soon as I get on', () => {
  const ahead = [{ name: '과천경찰서' }, { name: '정부과천청사역' }, { name: '과천시청' }];
  assert.equal(alertStopName(ahead, 2, 1), '정부과천청사역');
  assert.equal(alertStopName(ahead, 2, 2), '과천경찰서');
  assert.equal(alertStopName(ahead, 2, 0), '과천시청');
  assert.equal(alertStopName(ahead, 0, 1), null); // next stop, 1 before = where I got on
  assert.equal(alertStopName(ahead, 1, 2), null);
});

test('stopMatches: ignores spaces and case, empty query matches nothing', () => {
  assert.equal(stopMatches('정부과천청사역', '과천 청사'), true);
  assert.equal(stopMatches('KT과천지사', 'kt'), true);
  assert.equal(stopMatches('사당역', '강남'), false);
  assert.equal(stopMatches('사당역', '  '), false);
});

test('planRideFeeds: 서울 노선을 혼자 타고 차량 ID를 알면 그 버스만, 나머지는 노선 위치 공유', () => {
  const { routes, vehicles } = planRideFeeds([
    { routeId: '100100022', vehId: '107012107' },                                            // 서울, 혼자, ID 앎 → 차량
    { routeId: '100100049', vehId: '107012001' }, { routeId: '100100049', vehId: '107012002' }, // 서울, 둘 → 노선 1번
    { routeId: '100100075', vehId: null },                                                   // 서울, ID 아직 모름 → 노선
    { routeId: '233000031', vehId: null },                                                   // 경기 → 노선(TAGO)
  ]);
  assert.deepEqual([...vehicles], [['100100022', '107012107']]);
  assert.deepEqual(routes.sort(), ['100100049', '100100075', '233000031']);
});

test('wayStopSeq: the way stop on the route I picked — same name, else the nearest within 150 m (routes name one stop differently)', () => {
  const st = (seq: number, name: string, x: number, y: number) => ({ seq, id: String(seq), name, x, y });
  const ahead = [st(5, '남태령역(중)', 126.99, 37.465), st(9, '사당역(중)', 126.9817, 37.4768), st(10, '이수역(중)', 126.982, 37.486)];
  assert.equal(wayStopSeq(ahead, '이수역(중)', { lng: 0, lat: 0 }), 10);
  assert.equal(wayStopSeq(ahead, '사당역.사당역14번출구', { lng: 126.9816, lat: 37.4766 }), 9);
  assert.equal(wayStopSeq(ahead, '먼 곳', { lng: 127.1, lat: 37.6 }), undefined);
  assert.equal(wayStopSeq(ahead, undefined, undefined), undefined);
});
