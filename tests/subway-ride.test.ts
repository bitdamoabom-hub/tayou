import test from 'node:test';
import assert from 'node:assert/strict';
import { stopsAhead, stationsAhead, linesByName, planRide, rideDecision, rideMessage, keepAll, keepPos, parseRideInput, ARRIVE_LEAD_SEC, type RideRow } from '../lib/subway-ride.ts';
import type { Graph } from '../lib/subway-graph.ts';
import { ENTER_SEC, LEFT_LATE_SEC, passRun, type LiveTrain } from '../lib/subway-live.ts';

// A ─120s─ B ─120s─ C ─60s─ D ─120s─ E (하행); express stops A, C, E.
const st = (n: string) => ({ name: n, api: n, line: '1004' });
const g: Graph = {
  stations: { A: st('A'), B: st('B'), C: st('C'), D: st('D'), E: st('E') },
  next: { 'A|하행': ['B'], 'B|하행': ['C'], 'C|하행': ['D'], 'D|하행': ['E'] },
  express: ['A', 'C', 'E'], posUpdn: {},
};
const times = { run: { 'A>B': 120, 'B>C': 120, 'C>D': 60, 'D>E': 120 }, dwell: {} };
const base = { lineId: '1004', updn: '하행', board: 'A', term: 'E', express: false };

test('stopsAhead: the stops this train makes after boarding, to its terminal', () => {
  const names = (w: Parameters<typeof stopsAhead>[1], sv?: any) => stopsAhead(g, w, sv)?.map(s => s.name);
  assert.deepEqual(names(base), ['B', 'C', 'D', 'E']);
  assert.deepEqual(names({ ...base, express: true }), ['C', 'E']);
  assert.deepEqual(names({ ...base, term: 'C' }), ['B', 'C']);
  assert.equal(stopsAhead(g, { ...base, board: 'Z' }), null);
});

test('stationsAhead: any train, every station that way; a circle stops at the repeat; branches after the trunk', () => {
  assert.deepEqual(stationsAhead(g, '1004', 'B', '하행'), ['C', 'D', 'E']);
  assert.equal(stationsAhead(g, '1004', 'Z', '하행'), null);
  const loop: Graph = { ...g, next: { 'A|내선': ['B'], 'B|내선': ['C'], 'C|내선': ['A'] } };
  assert.deepEqual(stationsAhead(loop, '1004', 'A', '내선'), ['B', 'C']);
  const fork: Graph = { ...g, next: { 'A|하행': ['B'], 'B|하행': ['C', 'D'], 'C|하행': ['E'] } };
  assert.deepEqual(stationsAhead(fork, '1004', 'A', '하행'), ['B', 'C', 'D', 'E']);
});

test('planRide: trigger is N stops before, one earlier when that last run is under 90 s', () => {
  assert.deepEqual(planRide(g, times, { ...base, dest: 'E', before: 1 }), { board: 'A', dest: 'E', trigger: 'D', destName: 'E', before: 1 });
  assert.equal((planRide(g, times, { ...base, dest: 'D', before: 1 }) as any).trigger, 'B'); // C→D is 60 s
  assert.equal((planRide(g, times, { ...base, dest: 'E', before: 2 }) as any).trigger, 'C');
  assert.equal((planRide(g, times, { ...base, dest: 'E', before: 0 }) as any).trigger, 'E');
  assert.equal((planRide(g, times, { ...base, express: true, dest: 'E', before: 1 }) as any).trigger, 'C');
  assert.equal((planRide(g, times, { ...base, dest: 'E', before: 3 }) as any).trigger, 'B');
});

test('planRide: more stops than the ride has comes down to the most it can do, never a push while boarding', () => {
  const plan = (dest: string, before: 0 | 1 | 2 | 3) => { const p = planRide(g, times, { ...base, dest, before }) as any; return [p.trigger, p.before]; };
  assert.deepEqual(plan('B', 3), ['B', 0]); // the very next stop: on arrival
  assert.deepEqual(plan('B', 1), ['B', 0]);
  assert.deepEqual(plan('C', 3), ['B', 1]);
  assert.deepEqual(plan('E', 3), ['B', 3]);
});

test('planRide: destinations the train never reaches', () => {
  assert.deepEqual(planRide(g, times, { ...base, term: 'C', dest: 'E', before: 1 }), { error: '이 열차는 C까지만 가요.' });
  assert.deepEqual(planRide(g, times, { ...base, express: true, dest: 'D', before: 1 }), { error: '이 급행은 D에 서지 않아요.' });
  assert.deepEqual(planRide(g, times, { ...base, dest: 'A', before: 1 }), { error: '타는 역 다음 역부터 고를 수 있어요.' });
});

const tr = (o: Partial<LiveTrain>): LiveTrain => ({ line: '1004', no: '4123', updn: '하행', st: 'B', sttus: '0', t: 0, term: 'E', dest: 'E', express: false, last: false, miss: 0, ...o });
const row: RideRow = { trainNo: '4123', updn: '하행', trigger: 'C', dest: 'E', destName: 'E', seenAt: 0, expiresAt: 3 * 3600_000, pos: null };

test('rideDecision: notify at or past the trigger stop, lost after 5 min unseen, expire after the cap', () => {
  const now = 60_000;
  assert.equal(rideDecision(row, tr({ st: 'B' }), g, now, times), 'wait');
  assert.equal(rideDecision(row, tr({ st: 'C', sttus: '3' }), g, now, times), 'wait'); // still between B and C
  assert.equal(rideDecision(row, tr({ st: 'C', sttus: '0' }), g, now, times), 'notify');
  assert.equal(rideDecision(row, tr({ st: 'D', sttus: '2' }), g, now, times), 'notify');
  assert.equal(rideDecision(row, undefined, g, 2 * 60_000, times), 'wait');
  assert.equal(rideDecision(row, undefined, g, 6 * 60_000, times), 'lost');
  assert.equal(rideDecision(row, tr({ st: 'B' }), g, 4 * 3600_000, times), 'expire');
});

const here: RideRow = { ...row, trigger: 'E' }, left = 1_000_000; // 당역 E; D → E is 120 s
/** The decision `sec` after the stamp of a train that has just been seen there. */
const seen = (o: Partial<LiveTrain>, sec: number, r = here, on: [Graph, typeof times, any?] = [g, times]) => {
  const t = tr({ t: left, ...o });
  return rideDecision({ ...r, pos: t }, t, on[0], left + sec * 1000, on[1], on[2]);
};
/** wait until 60 s before the arrival `due` seconds after the stamp, then notify. */
const ringsBefore = (due: number, o: Partial<LiveTrain>, ...rest: [RideRow?, [Graph, typeof times, any?]?]) => {
  assert.equal(seen(o, due - ARRIVE_LEAD_SEC - 1, ...rest), 'wait', JSON.stringify(o));
  assert.equal(seen(o, due - ARRIVE_LEAD_SEC, ...rest), 'notify', JSON.stringify(o));
};

test('rideDecision 당역: 60 s before the train is due, counted from what the stamp really means', () => {
  ringsBefore(120 - LEFT_LATE_SEC, { st: 'D', sttus: '2' }); // 출발 is stamped late
  ringsBefore(120 - LEFT_LATE_SEC, { st: 'E', sttus: '3' });
  ringsBefore(30 + 120, { st: 'D', sttus: '1' }); // + 30 s with the doors open at D
  ringsBefore(ENTER_SEC + 30 + 120, { st: 'D', sttus: '0' });
  assert.equal(seen({ st: 'E', sttus: '0' }, 0), 'notify');
  assert.equal(seen({ st: 'E', sttus: '2' }, 0), 'notify');
});

test('rideDecision 당역: rings by the clock when the feed lost the train or still shows an old row', () => {
  const pos = tr({ st: 'D', sttus: '1', t: left }), ring = left + (150 - ARRIVE_LEAD_SEC) * 1000;
  assert.equal(rideDecision({ ...here, seenAt: left, pos }, undefined, g, ring - 1000, times), 'wait');
  assert.equal(rideDecision({ ...here, seenAt: left, pos }, undefined, g, ring, times), 'notify');
  // stamped again 45 s later: still the same stop at D
  assert.equal(rideDecision({ ...here, pos }, tr({ st: 'D', sttus: '1', t: left + 45_000 }), g, ring, times), 'notify');
});

test('rideDecision: a train still standing two stops away (first station, held for an express) is not due, whatever the clock says', () => {
  const two = 30 + 60 + 30 + 120; // C → D → E
  assert.equal(seen({ st: 'C', sttus: '1' }, two + 300), 'wait');
  assert.equal(rideDecision({ ...here, pos: tr({ st: 'C', sttus: '1', t: left }) }, tr({ st: 'C', sttus: '2', t: left + 60_000 }), g, left + two * 1000, times), 'notify'); // it left
  assert.equal(seen({ st: 'D', sttus: '1' }, 300), 'notify'); // the next stop is mine: too close to wait for the feed
});

test('rideDecision 1~3정거장 전: waits for the stop itself, but never past the arrival', () => {
  const one: RideRow = { ...row, trigger: 'D' };
  assert.equal(seen({ st: 'C', sttus: '2' }, 100, one), 'wait'); // due at D by now, not shown there yet
  assert.equal(seen({ st: 'D', sttus: '0' }, 0, one), 'notify');
  ringsBefore(60 + 30 + 120 - LEFT_LATE_SEC, { st: 'C', sttus: '2' }, one); // the feed never showed D
});

test('rideDecision: an express is at my stop next even with stations between that it passes', () => {
  ringsBefore(30 + 60 + 120 * passRun('1009'), { st: 'C', sttus: '1', express: true }); // C, past D, E
  assert.equal(seen({ st: 'A', sttus: '1', express: true }, 3000), 'wait'); // C comes first
});

const at = (st: string, sttus: LiveTrain['sttus'], sec: number) => tr({ st, sttus, t: sec * 1000 });
test('keepAll: each train counts from its first stamp, remembered between looks; one over 10 minutes old is not today\'s', () => {
  const kept = new Map<string, LiveTrain>(), look = (sec: number, o: Partial<LiveTrain> = {}) => keepAll(kept, [at('D', '1', sec), { ...at('B', '2', sec), no: '9' }].map(t => ({ ...t, ...o })), times);
  assert.deepEqual(look(0).map(t => t.t), look(15).map(t => t.t)); // stamped again 15 s later
  assert.deepEqual(look(30, { miss: 1 }).map(t => t.miss), [1, 1]); // not in the last fetch: still said
  assert.equal(look(700)[0].t, at('D', '1', 700).t);
});

test('keepAll: 신분당선 stamps every row "now", so a train first seen has been there a while already; its next step is timed as seen', () => {
  const kept = new Map(), look = (st: string, sttus: LiveTrain['sttus'], sec: number) => keepAll(kept, [{ ...at(st, sttus, sec), line: '1077' }], times)[0].t / 1000;
  assert.deepEqual([look('B', '1', 1000), look('B', '1', 1015), look('C', '1', 1090), look('C', '1', 1105)], [952, 952, 1090, 1090]);
});

test('keepAll: a train the feed no longer lists is given as last seen, marked missing, for 10 minutes; left = its 출발 came, though it counts from the 도착', () => {
  const kept = new Map<string, LiveTrain>(), a = at('B', '1', 0), look = (now: number, ...rows: LiveTrain[]) => keepAll(kept, rows, times, now * 1000);
  look(10, a);
  assert.deepEqual(look(20), [{ ...a, miss: 1 }]);
  look(60, at('B', '2', 50));
  assert.deepEqual(look(360), [{ ...a, left: true, miss: 1 }]);
  assert.deepEqual(look(700), []);
  assert.equal(look(710, at('C', '1', 700))[0].left, undefined);
});

test('keepAll: a 5호선 도착 under 25 s old is a train left over in the feed (#5197 stood at 상일동 all 12-25, stamped every 13 s); a real one comes later', () => {
  const rows = (line: string, sttus: LiveTrain['sttus'], age: number) => keepAll(new Map(), [{ ...at('C', sttus, 100), line }], times, (100 + age) * 1000).length;
  assert.deepEqual([rows('1005', '1', 18), rows('1005', '1', 40), rows('1005', '2', 18), rows('1007', '1', 18)], [0, 1, 1, 1]);
});

test('keepPos: the first stamp of a step stays; the feed repeats it with later times, and 출발 comes late', () => {
  const arrived = at('D', '1', 0);
  assert.equal(keepPos(null, arrived, times), arrived);
  assert.equal(keepPos(arrived, undefined, times), arrived); // not in the feed this round
  assert.equal(keepPos(null, undefined, times), null);
  assert.equal(keepPos(arrived, at('D', '1', 45), times), arrived);
  assert.equal(keepPos(arrived, at('D', '0', 45), times), arrived);
  assert.equal(keepPos(arrived, at('D', '2', 70), times), arrived);
  const later = [at('D', '1', 15), at('E', '3', 60), at('E', '0', 110)];
  assert.equal(keepPos(at('D', '0', 0), later[0], times), later[0]); // 진입 → 도착
  assert.equal(keepPos(arrived, later[1], times), later[1]);
  assert.equal(keepPos(at('E', '3', 60), later[2], times), later[2]);
  const held = at('D', '2', 200);
  assert.equal(keepPos(arrived, held, times), held); // stood there for minutes: 출발 knows better
  const left2 = at('D', '2', 70);
  assert.equal(keepPos(left2, at('D', '2', 300), times), left2); // 출발 repeated all the way along a long run
});

test('keepPos: where a local usually waits for an express to pass, 출발 counts at once: it may go straight on', () => {
  const at = (st: string, sttus: LiveTrain['sttus'], sec: number) => tr({ st, sttus, t: sec * 1000 });
  const waits = { ...times, dwell: { 'D|하행': 155 } }, arrived = at('D', '1', 0), left = at('D', '2', 70);
  assert.equal(keepPos(arrived, left, waits), left);
  // it is at E 150 s after 도착 here: told once the feed shows it gone, not at the 215 s its usual wait would give
  const due = (pos: LiveTrain, sec: number) => rideDecision({ ...row, trigger: 'E', pos }, left, g, sec * 1000, waits);
  assert.equal(due(keepPos(arrived, left, waits)!, 95), 'notify');
  assert.equal(due(arrived, 95), 'wait');
});

test('rideMessage 당역: says this station once the train left the one before, soon when it may still stand there', () => {
  const here: RideRow = { ...row, trigger: 'E' };
  assert.equal(rideMessage(here, tr({ st: 'D', sttus: '2' }), g), '🚇 이번 역 E에서 내리세요');
  assert.equal(rideMessage(here, tr({ st: 'E', sttus: '3' }), g), '🚇 이번 역 E에서 내리세요');
  assert.equal(rideMessage(here, tr({ st: 'D', sttus: '1' }), g), '🚇 곧 E에 도착해요 · 내릴 준비를 하세요');
  assert.equal(rideMessage(here, tr({ st: 'E', sttus: '0' }), g), '🚇 지금 E에 도착해요 · 내리세요');
});

test('rideMessage: a train that left my stop, or is past it, never says "now"', () => {
  assert.equal(rideMessage(row, tr({ st: 'E', sttus: '2' }), g), '🚇 E를 지났을 수 있어요 · 위치를 확인해 주세요');
  assert.equal(rideMessage({ ...row, trigger: 'C', dest: 'C', destName: '강남' }, tr({ st: 'D', sttus: '0' }), g), '🚇 강남을 지났을 수 있어요 · 위치를 확인해 주세요');
});

test('rideMessage: how many stops are left when it fires', () => {
  assert.equal(rideMessage(row, tr({ st: 'D' }), g), '🚇 다음 역 E에서 내리세요');
  assert.equal(rideMessage(row, tr({ st: 'C' }), g), '🚇 2정거장 뒤 E에서 내리세요');
  assert.equal(rideMessage(row, tr({ st: 'E', sttus: '1' }), g), '🚇 지금 E에 도착해요 · 내리세요');
  assert.equal(rideMessage(row, undefined, g), '🚇 열차 위치를 놓쳤어요 · E에서 내리는 건 직접 확인해 주세요');
});

test('parseRideInput: validates the POST body', () => {
  const ok = { lineId: '1004', updn: '하행', trainNo: '4123', board: '사당', dest: '금정', term: '오이도', express: false, before: 1 };
  assert.deepEqual(parseRideInput(ok), { ok: true, value: { ...ok, special: null } }); // older clients don't send it: either kind
  assert.deepEqual(parseRideInput({ ...ok, special: true }), { ok: true, value: { ...ok, special: true } });
  assert.deepEqual(parseRideInput({ ...ok, before: 3 }), { ok: true, value: { ...ok, before: 3, special: null } });
  assert.deepEqual(parseRideInput({ ...ok, before: undefined }), { ok: true, value: { ...ok, before: 0, special: null } }); // not sent: 당역
  for (const bad of [null, { ...ok, lineId: '9999' }, { ...ok, updn: '위' }, { ...ok, trainNo: '41 23' }, { ...ok, trainNo: '' },
    { ...ok, dest: '' }, { ...ok, board: 'x'.repeat(31) }, { ...ok, before: 4 }, { ...ok, express: 'yes' }, { ...ok, special: 1 }]) {
    assert.equal(parseRideInput(bad).ok, false, JSON.stringify(bad));
  }
});

// 1호선-style line with several express services: X 급행 A·C·E, Y 급행 B·D·E, Z 특급 A·E. The graph's union marks them all.
const s1 = (n: string) => ({ name: n, api: n, line: '1001' });
const g1: Graph = {
  stations: { A: s1('A'), B: s1('B'), C: s1('C'), D: s1('D'), E: s1('E'), F: s1('F') },
  next: { 'A|하행': ['B'], 'B|하행': ['C'], 'C|하행': ['D'], 'D|하행': ['E'], 'E|하행': ['F'] },
  express: ['A', 'B', 'C', 'D', 'E', 'F'], posUpdn: {},
};
const times1 = { run: { 'A>B': 120, 'B>C': 120, 'C>D': 120, 'D>E': 120, 'E>F': 120 }, dwell: {} };
const svc = { '1001': [{ name: 'X', special: false, stops: ['A', 'C', 'E'] }, { name: 'Y', special: false, stops: ['B', 'D', 'E'] }, { name: 'Z', special: true, stops: ['A', 'E'] }] };
const ex1 = { lineId: '1001', updn: '하행', board: 'A', term: 'E', express: true, special: false };

test('services: the service is picked from the kind, the boarding stop and the destination', () => {
  assert.deepEqual(stopsAhead(g1, ex1, svc)?.map(s => s.name), ['C', 'E']);
  assert.deepEqual(stopsAhead(g1, { ...ex1, board: 'B' }, svc)?.map(s => s.name), ['D', 'E']);
  assert.equal((planRide(g1, times1, { ...ex1, dest: 'E', before: 1 }, svc) as any).trigger, 'C'); // the union would say D, which X skips
  assert.equal((planRide(g1, times1, { ...ex1, board: 'B', dest: 'E', before: 1 }, svc) as any).trigger, 'D');
  assert.deepEqual(planRide(g1, times1, { ...ex1, special: true, dest: 'C', before: 1 }, svc), { error: '이 급행은 C에 서지 않아요.' });
});

test('services: 당역 counts the time through the stations my own service passes, not the line\'s union', () => {
  const v = { '1001': [...svc['1001'], { name: 'V', special: false, stops: ['A', 'D', 'F'] }] }, toF: RideRow = { ...here, trigger: 'F', dest: 'F', destName: 'F' };
  ringsBefore(120 + 120 * passRun('1001') - LEFT_LATE_SEC, { line: '1001', express: true, term: 'F', st: 'D', sttus: '2' }, toF, [g1, times1, v]); // no stop at E
});

test('services: a boarding stop no service lists still finds the service by the destination', () => {
  assert.equal((planRide(g1, times1, { ...ex1, dest: 'D', before: 1 }, svc) as any).trigger, 'B'); // A isn't in Y; only Y stops at D
});

test('services: when two services fit, only stops both make count, so the push comes early rather than late', () => {
  const two = { '1001': [...svc['1001'], { name: 'W', special: false, stops: ['A', 'D', 'E'] }] };
  assert.equal((planRide(g1, times1, { ...ex1, dest: 'E', before: 1 }, two) as any).trigger, 'A'); // X says C, W says D
});

test('services: the terminal tells apart services that share the boarding stop and the destination', () => {
  const two = { '1001': [...svc['1001'], { name: 'V', special: false, stops: ['A', 'D', 'E', 'F'] }] };
  assert.equal((planRide(g1, times1, { ...ex1, term: 'F', dest: 'E', before: 1 }, two) as any).trigger, 'D'); // only V goes on to F
  assert.deepEqual(stopsAhead(g1, { ...ex1, term: 'F' }, two)?.map(s => s.name), ['D', 'E', 'F']);
  assert.equal(rideMessage(row, tr({ line: '1001', express: true, st: 'C', term: 'F' }), g1, two), '🚇 2정거장 뒤 E에서 내리세요'); // V: D, E
});

test('services: the push counts stops only when every fitting service agrees (the position feed cannot tell 특급)', () => {
  const t = tr({ line: '1001', express: true, st: 'B' });
  assert.equal(rideMessage({ ...row, dest: 'D', destName: 'D' }, t, g1, svc), '🚇 다음 역 D에서 내리세요'); // only Y stops at D
  assert.equal(rideMessage(row, tr({ line: '1001', express: true, st: 'C' }), g1, svc), '🚇 곧 E에 도착해요 · 내릴 준비를 하세요'); // X: 1, Y: 2
});

test('stopsAhead: stops only some fitting services make are marked unsure', () => {
  const two = { '1001': [...svc['1001'], { name: 'W', special: false, stops: ['A', 'D', 'E'] }] };
  assert.deepEqual(stopsAhead(g1, ex1, two), [{ name: 'C', sure: false }, { name: 'D', sure: false }, { name: 'E', sure: true }]);
  assert.ok(stopsAhead(g, base)!.every(s => s.sure)); // a local train stops everywhere
});

test('stopsAhead: a boarding stop no service lists falls back to every service of that kind', () => {
  const xw = { '1001': [svc['1001'][0], { name: 'W', special: false, stops: ['A', 'D', 'E'] }] };
  assert.deepEqual(stopsAhead(g1, { ...ex1, board: 'B' }, xw), [{ name: 'C', sure: false }, { name: 'D', sure: false }, { name: 'E', sure: true }]);
});

test('linesByName: every line the graph has at a station name, once each', () => {
  const two: Graph = { ...g, stations: { ...g.stations, X: { name: 'B', api: 'B', line: '1002' }, Y: { name: 'B', api: 'B', line: '1002' } } };
  const m = linesByName(two);
  assert.deepEqual(m.get('B'), ['1004', '1002']);
  assert.deepEqual(m.get('A'), ['1004']);
  assert.equal(m.get('Z'), undefined);
});
