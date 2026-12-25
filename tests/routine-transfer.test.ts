import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rideTransfer, canNext, parseLegDest, nearestAhead, rideDests, nextSecs, xferNext, xferNo, xferPrev, xferStart, type XferStep, offMatches, offMinutes, parseTransfer, pickTripTransfer, transferPicks, readySec, transferText, type OffItem, type Transfer } from '../lib/routine-transfer.ts';

const sub = { kind: 'subway', name: '당산', lineId: '1002', updn: '외선', heading: '영등포구청' };
const bus = { kind: 'bus', region: 'seoul', stationId: '100', stationName: '염창역', routeId: '200', routeName: '6716' };
const off = { name: '당산역', seq: 12, lng: 126.9, lat: 37.53 };

test('parseTransfer: none, bus → subway, subway → bus', () => {
  assert.deepEqual(parseTransfer(null, { kind: 'bus', staOrder: 3 }), { ok: true, value: null });
  const a = parseTransfer({ off, walk: 4, next: sub, extra: 'x' }, { kind: 'bus', staOrder: 3 });
  assert.deepEqual(a, { ok: true, value: { off, walk: 4, next: sub } });
  const b = parseTransfer({ off: { ...off, name: '당산', seq: null }, walk: 3, next: bus }, { kind: 'subway', name: '홍대입구' });
  assert.equal(b.ok && b.value?.next.kind, 'bus');
});

test('parseTransfer: refuses a get-off before my stop, the boarding station, a long walk, a bad next', () => {
  assert.equal(parseTransfer({ off: { ...off, seq: 3 }, walk: 4, next: sub }, { kind: 'bus', staOrder: 3 }).ok, false);
  assert.equal(parseTransfer({ off: { ...off, name: '당산', seq: null }, walk: 4, next: bus }, { kind: 'subway', name: '당산' }).ok, false);
  assert.equal(parseTransfer({ off, walk: 31, next: sub }, { kind: 'bus', staOrder: 3 }).ok, false);
  assert.equal(parseTransfer({ off, walk: 4, next: { ...sub, lineId: 'x' } }, { kind: 'bus', staOrder: 3 }).ok, false);
  assert.equal(parseTransfer({ off: { ...off, lng: 0 }, walk: 4, next: sub }, { kind: 'bus', staOrder: 3 }).ok, false);
});

test('nextSecs: that route at the stop, that direction at the station', () => {
  const a = (routeId: number, s1: number | null, s2: number | null) => ({ routeId, predictTimeSec1: s1, predictTimeSec2: s2 }) as any;
  assert.deepEqual(nextSecs(bus as any, { arrivals: [a(200, 600, 120), a(9, 30, null), a(200, null, null)] }, 0), [120, 600]);
  const now = 1_000_000;
  const tr = (rawSec: number) => ({ rawSec, at: now, arriving: false, stops: null }) as any;
  const lines = [{ id: '1002', directions: [{ updn: '외선', trains: [tr(300), tr(60)] }, { updn: '내선', trains: [tr(10)] }] }] as any;
  assert.deepEqual(nextSecs(sub as any, { lines }, now), [60, 300]);
  assert.deepEqual(nextSecs(sub as any, null, now), []);
});

test('transferText: first catchable ride with the one after, or say it is tight', () => {
  const t = { off, walk: 4, next: sub } as Transfer;
  const now = Date.parse('2026-11-24T08:00:00+09:00');
  const ready = readySec('bus', 2, 4); // 2 stops × 90 s + 4 min = 420 s
  assert.equal(ready, 420);
  assert.equal(transferText(t, [120, 480, 900], ready, now), '🔁 갈아타기: 당산역 2호선 영등포구청 방면 · 걸어서 4분\n08:08 차 타면 돼요 (8분 뒤) · 놓치면 08:15');
  assert.match(transferText(t, [120], ready, now), /빠듯해요/);
  assert.match(transferText(t, [], ready, now), /못 찾았어요/);
});

test('transferPicks: subway lines first, then busy bus stops, shown in ride order; offMatches; offMinutes', () => {
  const o = (name: string, n: number, lines: string[] = [], routes: number | null = null): OffItem => ({ name, seq: n + 10, lng: 127, lat: 37.5, n, lines, routes });
  const items = [o('quiet', 1, [], 3), o('busy', 2, [], 20), o('one', 3, ['1004'], 5), o('two', 4, ['1004', '1006'], 2), o('bit busy', 5, [], 8)];
  assert.deepEqual(transferPicks(items).map(x => x.name), ['busy', 'one', 'two', 'bit busy']);
  assert.deepEqual(transferPicks(items, 2).map(x => x.name), ['one', 'two']); // the two with subway lines win, then ride order
  assert.ok(offMatches(items[3], '6호선') && offMatches(items[3], 'tw') && offMatches(items[3], ''));
  assert.ok(!offMatches(items[0], '2호선'));
  assert.equal(offMinutes('bus', 4), 6); // 90 s a stop
  assert.equal(offMinutes('subway', 3), 6); // 120 s a station
  assert.equal(offMinutes('bus', 0), 1);
});

test('parseTransfer keeps the next ride destination', () => {
  const b = parseTransfer({ off, walk: 4, next: bus, dest: { name: '목동역', seq: 31 } }, { kind: 'bus', staOrder: 3 });
  assert.deepEqual(b.ok && b.value?.dest, { name: '목동역', seq: 31 });
  const s = parseTransfer({ off: { ...off, seq: null }, walk: 4, next: sub, dest: { name: '시청', seq: null } }, { kind: 'subway', name: '신도림' });
  assert.deepEqual(s.ok && s.value?.dest, { name: '시청', seq: null });
});
test('parseTransfer without dest stays valid (older routines, skipped)', () => {
  const r = parseTransfer({ off, walk: 4, next: bus }, { kind: 'bus', staOrder: 3 });
  assert.equal(r.ok && r.value?.dest, undefined);
  assert.ok(parseTransfer({ off, walk: 4, next: bus, dest: null }, { kind: 'bus', staOrder: 3 }).ok);
});
test('parseTransfer rejects a bad destination', () => {
  const first = { kind: 'bus', staOrder: 3 } as const;
  for (const dest of [{ name: '', seq: 3 }, { name: '목동역', seq: 0 }, { name: '목동역', seq: 1000 }, { name: '목동역', seq: 2.5 }, { name: '목동역', seq: null }])
    assert.equal(parseTransfer({ off, walk: 4, next: bus, dest }, first).ok, false, JSON.stringify(dest));
  const subFirst = { kind: 'subway', name: '신도림' } as const, so = { ...off, seq: null };
  assert.equal(parseTransfer({ off: so, walk: 4, next: sub, dest: { name: '당산', seq: null } }, subFirst).ok, false); // = where I board it
  assert.equal(parseTransfer({ off: so, walk: 4, next: sub, dest: { name: '시청', seq: 5 } }, subFirst).ok, false);
});

test('transfer sub-steps go forward in order and end after walk', () => {
  assert.equal(xferNext('ask', true), 'off');
  assert.equal(xferNext('ask', false), 'dest');
  assert.equal(xferNext('dest', false), null);
  assert.equal(xferNext('dest', true), 'walk');
  assert.deepEqual(['off', 'place', 'what', 'dest'].map(s => xferNext(s as XferStep, true)), ['place', 'what', 'dest', 'walk']);
  assert.equal(xferNext('walk', true), null);
});
test('transfer sub-steps go back one at a time, ask leaves to step 3', () => {
  assert.equal(xferPrev('walk', true), 'dest');
  assert.equal(xferPrev('off', true), 'ask');
  assert.equal(xferPrev('ask', true), null);
  assert.equal(xferPrev('ask', false), null);
  assert.equal(xferPrev('dest', false), 'ask');
  assert.equal(xferPrev('dest', true), 'what');
});
test('coming back from the return leg lands on the last sub-step', () => {
  assert.equal(xferStart(true, true), 'walk');
  assert.equal(xferStart(false, true), 'dest');
  assert.equal(xferStart(true, false), 'ask');
});
test('next is on only once the sub-step has its pick; dest can be skipped', () => {
  const none = { on: true, off: false, place: false, what: false };
  assert.equal(canNext('off', none), false);
  assert.equal(canNext('off', { ...none, off: true }), true);
  assert.equal(canNext('what', { ...none, off: true, place: true }), false);
  assert.equal(canNext('dest', none), true);
  assert.equal(canNext('ask', { ...none, on: false }), true);
  assert.deepEqual(['ask', 'off', 'walk'].map(s => xferNo(s as XferStep)), [0, 1, 5]);
});

test('rideDests: the changed-to ride gets its destination, the first ride its get-off', () => {
  const t: Transfer = { off, walk: 4, next: bus as any, dest: { name: '목동역', seq: 31 } };
  const rs = [{ transfer: t, routeId: '500', lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '200' }), [{ name: '목동역', seq: 31 }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '500' }), [{ name: '당산역', seq: 12 }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '999' }), []);
});
test('rideDests: subway matches line and direction, no dest gives nothing for the second ride', () => {
  const t: Transfer = { off: { ...off, seq: null }, walk: 4, next: sub as any };
  const rs = [{ transfer: t, routeId: null, lineId: '1001', updn: '상행' }];
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1002', updn: '외선' }), []);
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1001', updn: '하행' }), []);
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1001', updn: '상행' }), [{ name: '당산역', seq: null }]);
});
test('rideDests: the same bus route both ways gives both candidates', () => {
  const go: Transfer = { off: { ...off, seq: 12 }, walk: 4, next: bus as any };
  const back: Transfer = { off: { ...off, name: '집앞', seq: 40 }, walk: 4, next: bus as any };
  const rs = [{ transfer: go, routeId: '500', lineId: null, updn: null }, { transfer: back, routeId: '500', lineId: null, updn: null }, { transfer: null, routeId: '500', lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '500' }).map(d => d.seq), [12, 40]);
});

test('nearestAhead: the routine stop closest ahead wins, not the first routine listed', () => {
  const ahead = [4, 5, 12, 30, 55, 60]; // a round route: seqs keep counting past the turnaround
  assert.equal(nearestAhead(ahead, [55, 12]), 12);
  assert.equal(nearestAhead(ahead, [2, 99]), undefined);
  assert.equal(nearestAhead(['문래', '신도림', '대림'], ['대림', '신도림']), '신도림');
});

test('parseLegDest keeps a straight leg destination', () => {
  assert.deepEqual(parseLegDest({ name: '목동역', seq: 31 }, { kind: 'bus', staOrder: 3 }), { ok: true, value: { name: '목동역', seq: 31 } });
  assert.deepEqual(parseLegDest({ name: '시청', seq: null }, { kind: 'subway', name: '신도림' }), { ok: true, value: { name: '시청', seq: null } });
  assert.deepEqual(parseLegDest(null, { kind: 'bus', staOrder: 3 }), { ok: true, value: null });
  assert.deepEqual(parseLegDest(undefined, { kind: 'subway', name: '신도림' }), { ok: true, value: null });
});
test('parseLegDest rejects a bad destination', () => {
  const first = { kind: 'bus', staOrder: 3 } as const;
  for (const v of [{ name: '목동역', seq: 3 }, { name: '목동역', seq: 2 }, { name: '목동역', seq: 1000 }, { name: '목동역', seq: null }, { name: '', seq: 9 }])
    assert.equal(parseLegDest(v, first).ok, false, JSON.stringify(v));
  assert.equal(parseLegDest({ name: '신도림', seq: null }, { kind: 'subway', name: '신도림' }).ok, false);
  assert.equal(parseLegDest({ name: '시청', seq: 5 }, { kind: 'subway', name: '신도림' }).ok, false);
});

test('rideDests: a straight routine gives its own destination', () => {
  const rs = [{ transfer: null, dest: { name: '목동역', seq: 31 }, routeId: '500', lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '500' }), [{ name: '목동역', seq: 31 }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '200' }), []);
  const ss = [{ transfer: null, dest: { name: '시청', seq: null }, routeId: null, lineId: '1002', updn: '내선' }];
  assert.deepEqual(rideDests(ss, { kind: 'subway', lineId: '1002', updn: '내선' }), [{ name: '시청', seq: null }]);
  assert.deepEqual(rideDests(ss, { kind: 'subway', lineId: '1002', updn: '외선' }), []);
});

test('rideDests: 추가 노선으로 타면 본 노선 하차 정류장(near)으로, seq null', () => {
  const t: Transfer = { off, walk: 4, next: bus as any };
  const rs = [{ transfer: t, routeId: '500', alsoRoutes: [{ routeId: 501 }], lineId: null, updn: null },
    { transfer: null, dest: { name: '회사앞', seq: 20 }, routeId: '600', alsoRoutes: [{ routeId: 601 }], lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '501' }), [{ name: '당산역', seq: null, near: { routeId: '500', seq: 12 } }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '601' }), [{ name: '회사앞', seq: null, near: { routeId: '600', seq: 20 } }]);
});

test('rideDests: 본 노선은 seq 그대로', () => {
  const rs = [{ transfer: null, dest: { name: '회사앞', seq: 20 }, routeId: '600', alsoRoutes: [{ routeId: 601 }], lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '600' }), [{ name: '회사앞', seq: 20 }]);
});

test('rideTransfer: 본 노선은 하차 순번, 추가 노선은 갈아탈 곳 300m 안이면 그 환승', () => {
  const t: Transfer = { off, walk: 4, next: bus as any }; // off: 당산역 seq 12 at 126.9, 37.53
  const rs = [{ transfer: t, routeId: '500', alsoRoutes: [{ routeId: 501 }] }];
  assert.equal(rideTransfer(rs, '500', { seq: 12, x: 0, y: 0 }), t);
  assert.equal(rideTransfer(rs, '500', { seq: 13, x: 126.9, y: 37.53 }), null);
  assert.equal(rideTransfer(rs, '501', { seq: 40, x: 126.9005, y: 37.5302 }), t); // another exit, ~50 m
  assert.equal(rideTransfer(rs, '501', { seq: 40, x: 126.95, y: 37.53 }), null);
  assert.equal(rideTransfer(rs, '777', { seq: 12, x: 126.9, y: 37.53 }), null);
});

test('pickTripTransfer: subscribers only, and only for where this ride gets off', () => {
  const raw = { off: { name: '합정', seq: null, lng: 126.91, lat: 37.55 }, walk: 2, next: { kind: 'subway', name: '합정', lineId: '1006', updn: '하행', heading: '상수' } };
  const first = { kind: 'subway' as const, name: '홍대입구', destName: '합정' };
  assert.equal(pickTripTransfer(raw, 'free', first), null);
  assert.equal(pickTripTransfer(raw, 'paid', first)!.next.kind, 'subway');
  assert.equal(pickTripTransfer(raw, 'paid', { ...first, destName: '당산' }), null);
  assert.equal(pickTripTransfer({ ...raw, walk: 99 }, 'paid', first), null);
  const bus = { off: { name: '정류장', seq: 12, lng: 126.9, lat: 37.5 }, walk: 1, next: raw.next };
  assert.ok(pickTripTransfer(bus, 'paid', { kind: 'bus', staOrder: 5, destSeq: 12 }));
  assert.equal(pickTripTransfer(bus, 'paid', { kind: 'bus', staOrder: 5, destSeq: 13 }), null);
});

test('a next bus keeps its order at the stop: where its route passes twice, only that way counts', () => {
  const p = parseTransfer({ off, walk: 4, next: { ...bus, staOrder: 70 } }, { kind: 'bus', staOrder: 3 });
  assert.deepEqual(p.ok && p.value?.next, { ...bus, staOrder: 70 });
  const q = parseTransfer({ off, walk: 4, next: { ...bus, staOrder: 'x' } }, { kind: 'bus', staOrder: 3 });
  assert.deepEqual(q.ok && q.value?.next, bus); // not a stop's order: either way, as saved before
  const row = (staOrder: number, sec: number) => ({ routeId: 200, staOrder, twice: [12, 70], predictTimeSec1: sec, predictTimeSec2: null });
  const arrivals = [row(12, 60), row(70, 300)] as any;
  assert.deepEqual(nextSecs({ ...bus, routeId: '200', staOrder: 70 } as any, { arrivals }, 0), [300]);
  assert.deepEqual(nextSecs({ ...bus, routeId: '200' } as any, { arrivals }, 0), [60, 300]);
});
