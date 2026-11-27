import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlertInput, restTodayRequest } from '../lib/alert-input.ts';

const good = { region: 'gg', stationId: '202000088', stationName: '수원역.지하상가13번출구', routeId: 200000120, routeName: '7770',
  staOrder: 5, threshold: 3, days: 31, startTime: '07:30', endTime: '08:30' };

test('parseAlertInput accepts a valid alert', () => {
  assert.deepEqual(parseAlertInput(good), { ok: true, value: { ...good, stationId: 202000088, leadMin: null, minSeats: null, skipHolidays: true, kind: 'arrival', alsoRoutes: [] } });
});

test('parseAlertInput rejects bad values with a Korean message', () => {
  const bad = (o: object) => parseAlertInput({ ...good, ...o });
  assert.equal(bad({ region: 'busan' }).ok, false);
  assert.equal(bad({ region: 'seoul' }).ok, true);
  assert.equal(bad({ threshold: 0 }).ok, false);
  assert.equal(bad({ threshold: 1 }).ok, true); // 1정거장 전까지 (11-27, user)
  assert.equal(bad({ threshold: 2 }).ok, true);
  assert.equal(bad({ threshold: 7 }).ok, true);
  assert.equal(bad({ threshold: 10 }).ok, true);
  assert.equal(bad({ threshold: 11 }).ok, false);
  assert.equal(bad({ threshold: 4.5 }).ok, false);
  assert.equal(bad({ threshold: '5' }).ok, false);
  assert.equal(bad({ days: 0 }).ok, false);
  assert.equal(bad({ days: 128 }).ok, false);
  assert.equal(bad({ startTime: '08:30', endTime: '07:30' }).ok, false);
  assert.equal(bad({ startTime: '25:00' }).ok, false);
  assert.equal(bad({ stationId: 'abc' }).ok, false);
  assert.equal(bad({ routeName: 'x'.repeat(50) }).ok, false);
  assert.equal(bad({ leadMin: 0 }).ok, false);
  assert.equal(bad({ leadMin: 31 }).ok, false);
  assert.equal(bad({ minSeats: 1.5 }).ok, false);
  assert.equal(bad({ kind: 'x' }).ok, false);
  assert.equal(parseAlertInput(null).ok, false);
  const r = bad({ startTime: '09:00', endTime: '08:00' });
  assert.equal(!r.ok && r.error, '시작 시각이 끝 시각보다 빨라야 해요.');
});

test('parseAlertInput v2: walk minutes, seats, holidays off; 막차 drops walk/seat options', () => {
  const r = parseAlertInput({ ...good, leadMin: 7, minSeats: 5, skipHolidays: false });
  assert.ok(r.ok && r.value.leadMin === 7 && r.value.minSeats === 5 && r.value.skipHolidays === false && r.value.kind === 'arrival');
  const l = parseAlertInput({ ...good, kind: 'last', leadMin: 7, minSeats: 5 });
  assert.ok(l.ok && l.value.kind === 'last' && l.value.leadMin === null && l.value.minSeats === null);
});

const also = (n: number) => Array.from({ length: n }, (_, i) => ({ routeId: 200000200 + i, routeName: `${10 + i}`, staOrder: 3 + i }));

test('alsoRoutes 없으면 빈 배열', () => {
  const p = parseAlertInput(good);
  assert.ok(p.ok && p.value.alsoRoutes.length === 0);
});

test('alsoRoutes 3개까지 받음', () => {
  const p = parseAlertInput({ ...good, alsoRoutes: also(3).map(r => ({ ...r, routeId: String(r.routeId) })) });
  assert.ok(p.ok);
  if (p.ok) assert.deepEqual(p.value.alsoRoutes, also(3));
});

test('alsoRoutes 4개면 거절', () => {
  assert.equal(parseAlertInput({ ...good, alsoRoutes: also(4) }).ok, false);
});

test('alsoRoutes에 본 노선이나 중복 있으면 거절', () => {
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ routeId: good.routeId, routeName: '7770', staOrder: 5 }] }).ok, false);
  const [a] = also(1);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [a, a] }).ok, false);
});

test('alsoRoutes 모양 틀리면 거절', () => {
  const [a] = also(1);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ ...a, routeId: 'x1' }] }).ok, false);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ ...a, routeName: '' }] }).ok, false);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ routeId: a.routeId, routeName: a.routeName }] }).ok, false);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: 'x' }).ok, false);
});

test('막차 알림은 alsoRoutes를 버림', () => {
  const p = parseAlertInput({ ...good, kind: 'last', alsoRoutes: also(1) });
  assert.ok(p.ok && p.value.alsoRoutes.length === 0);
});

test('alsoRoutes 중복은 숫자로 본다(앞자리 0)', () => {
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ routeId: `0${good.routeId}`, routeName: '7770', staOrder: 5 }] }).ok, false);
  assert.equal(parseAlertInput({ ...good, alsoRoutes: [{ routeId: '0123', routeName: 'a', staOrder: 1 }, { routeId: 123, routeName: 'b', staOrder: 2 }] }).ok, false);
});

test('restTodayRequest: only { restToday: true } alone is a rest request', () => {
  assert.equal(restTodayRequest({ restToday: true }), 'rest');
  assert.equal(restTodayRequest({ active: true }), null);
  assert.equal(restTodayRequest({ threshold: 3 }), null);
  assert.equal(restTodayRequest({ restToday: false }), 'bad');
  assert.equal(restTodayRequest({ restToday: 'true' }), 'bad');
  assert.equal(restTodayRequest({ restToday: true, active: false }), 'bad');
  assert.equal(restTodayRequest({ restToday: true, threshold: 3 }), 'bad');
});
