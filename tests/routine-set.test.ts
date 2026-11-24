import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoutineSet, legTarget, leaveLine, nextLeg, activeLeg } from '../lib/routine-set.ts';

const bus = (o: Record<string, unknown> = {}) => ({ kind: 'bus', alert: {
  region: 'gg', stationId: 206000001, stationName: '찬우물', routeId: 200000002, routeName: '540', staOrder: 5, threshold: 3,
  days: 31, startTime: '07:30', endTime: '08:30', leadMin: 3, ...o } });
const sub = (o: Record<string, unknown> = {}) => ({ kind: 'subway', alert: {
  name: '정부과천청사', lineId: '1004', updn: '상행', heading: '과천', days: 31, startTime: '18:00', endTime: '19:00', leadMin: 5, ...o } });

test('parseRoutineSet: a bus 출근 and a subway 퇴근', () => {
  const r = parseRoutineSet({ go: bus(), back: sub() });
  assert.ok(r.ok);
  assert.equal(r.value.go.kind, 'bus');
  assert.equal(r.value.go.alert.kind, 'arrival');
  assert.equal(r.value.back?.kind, 'subway');
  assert.equal(legTarget(r.value.go), 'gg:206000001');
  assert.equal(legTarget(r.value.back!), '정부과천청사');
});

test('parseRoutineSet: 퇴근 is optional; walk time is required; go and back must not overlap', () => {
  assert.ok(parseRoutineSet({ go: bus() }).ok);
  const noWalk = parseRoutineSet({ go: bus({ leadMin: null }) });
  assert.ok(!noWalk.ok && /걸음/.test(noWalk.error));
  const clash = parseRoutineSet({ go: bus(), back: sub({ startTime: '08:00', endTime: '09:00' }) });
  assert.ok(!clash.ok && /겹쳐요/.test(clash.error));
  assert.ok(!parseRoutineSet({ go: { kind: 'tram', alert: {} } }).ok);
  assert.ok(!parseRoutineSet(null).ok);
});

test('leaveLine: later, now, missed → the next one, none catchable', () => {
  assert.deepEqual(leaveLine([480, 1020], 180), { big: '5분 뒤 나가세요', sub: '8분 뒤 도착 · 걸어서 3분', leaveIn: 300, arriveIn: 480 });
  assert.equal(leaveLine([200], 180).big, '지금 나가세요');
  assert.deepEqual(leaveLine([40, 600], 180), { big: '7분 뒤 나가세요', sub: '다음 차 10분 뒤 도착 · 걸어서 3분', leaveIn: 420, arriveIn: 600 });
  assert.deepEqual(leaveLine([40], 180), { big: '이번 건 어려워요', sub: '가장 빠른 차 곧 도착 · 걸어서 3분', leaveIn: null, arriveIn: null });
  assert.equal(leaveLine([], 180).big, '지금 오는 차 정보가 없어요');
});

const leg = (o: Record<string, unknown>) => ({ days: 31, startTime: '07:30', endTime: '08:30', skipHolidays: true, pausedOn: null as string | null, ...o });
// 2026-11-18 is a Wednesday; KST 22:00 = 13:00Z.
const WED_NIGHT = new Date('2026-11-18T13:00:00Z');

test('nextLeg: tomorrow morning; skips a holiday and a paused day', () => {
  const go = leg({}), back = leg({ startTime: '18:00', endTime: '19:00' });
  assert.deepEqual(nextLeg([back, go], WED_NIGHT, () => false), { leg: go, date: '2026-11-19', days: 1 });
  assert.equal(nextLeg([go], WED_NIGHT, d => d === '2026-11-19')?.date, '2026-11-20');
  assert.equal(nextLeg([leg({ pausedOn: '2026-11-19' })], new Date('2026-11-18T22:00:00Z'), () => false)?.date, '2026-11-20');
  assert.equal(nextLeg([leg({ startTime: '23:00', endTime: '23:30' })], WED_NIGHT, () => false)?.date, '2026-11-18');
});

test('activeLeg: inside the window, not when paused today or a holiday', () => {
  const now = { date: '2026-11-18', dayBit: 4, time: '07:44:00' };
  assert.ok(activeLeg([leg({})], now, false));
  assert.equal(activeLeg([leg({ pausedOn: '2026-11-18' })], now, false), null);
  assert.equal(activeLeg([leg({})], now, true), null);
});

test('parseRoutineSet: a straight leg keeps its destination; a changing leg ends at transfer.dest instead', () => {
  const r = parseRoutineSet({ go: { ...bus(), dest: { name: '과천청사', seq: 40 } } });
  assert.ok(r.ok && r.value.go.dest?.name === '과천청사' && r.value.go.dest.seq === 40);
  const t = { off: { name: '인덕원', seq: 9, lng: 126.98, lat: 37.4 }, walk: 3,
    next: { kind: 'subway', name: '인덕원', lineId: '1004', updn: '상행', heading: '과천' } };
  const x = parseRoutineSet({ go: { ...bus(), transfer: t, dest: { name: '과천청사', seq: 40 } } });
  assert.ok(x.ok && x.value.go.dest === null && x.value.go.transfer);
  assert.ok(!parseRoutineSet({ go: { ...bus(), dest: { name: '과천청사', seq: 2 } } }).ok);
  const plain = parseRoutineSet({ go: bus() });
  assert.ok(plain.ok && plain.value.go.dest === null);
});

test('parseLeg 버스 구간이 alsoRoutes를 넘김', () => {
  const r = parseRoutineSet({ go: bus({ alsoRoutes: [{ routeId: 200000003, routeName: '541', staOrder: 7 }] }) });
  assert.ok(r.ok);
  if (r.ok && r.value.go.kind === 'bus') assert.deepEqual(r.value.go.alert.alsoRoutes, [{ routeId: 200000003, routeName: '541', staOrder: 7 }]);
});
