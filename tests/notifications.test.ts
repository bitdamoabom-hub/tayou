import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoText, bodyOf, busKind, categoryOf, clockOf, isVisible, logOf, matchesFilter, titleOf } from '../lib/notifications.ts';
import { insertNotifications } from '../lib/notifications-server.ts';

const T = Date.parse('2026-11-20T12:20:00Z'); // 21:20 KST
const ago = (min: number) => new Date(T - min * 60_000).toISOString();

test('titles per kind: bus, subway, 막차·첫차, 출퇴근, 하차, 공지', () => {
  assert.equal(titleOf('bus', 'arrival', false, '146번'), '버스 146번 도착 안내');
  assert.equal(titleOf('bus', 'once', false, '146번'), '버스 146번 도착 안내');
  assert.equal(titleOf('subway', 'last', false, '4호선'), '지하철 4호선 막차 안내');
  assert.equal(titleOf('subway', 'first', false, '4호선'), '지하철 4호선 첫차 안내');
  assert.equal(titleOf('bus', 'missed', false, '146번'), '버스 146번 다음 차 안내');
  assert.equal(titleOf('bus', 'arrival', true, '6716번'), '출퇴근 · 버스 6716번');
  assert.equal(titleOf('subway', 'ride', false, '2호선'), '하차 알림 · 2호선');
  assert.equal(titleOf('subway', 'notice', false, '4호선'), '4호선 운행 공지');
});

test('bodyOf: the push first line without its emoji', () => {
  assert.equal(bodyOf('🚌 146번이 2정거장 전이에요\n강남역'), '146번이 2정거장 전이에요');
  assert.equal(bodyOf('⚠️ 4호선 지연\n21:00'), '4호선 지연');
  assert.equal(bodyOf('🚶 지금 나가세요 · 6716번 5분 도착'), '지금 나가세요 · 6716번 5분 도착');
});

test('logOf: ride and notice are never 출퇴근; text is capped to the table limits', () => {
  const l = logOf({ userId: 1, mode: 'subway', kind: 'ride', routine: true, label: '2호선', message: '🚇 곧 역삼에 도착해요', url: '/subway', place: '역삼' });
  assert.deepEqual([l.routine, l.title, l.body, l.place], [false, '하차 알림 · 2호선', '곧 역삼에 도착해요', '역삼']);
  assert.equal(logOf({ userId: 1, mode: 'bus', kind: 'arrival', label: '1', message: `🚌 ${'가'.repeat(400)}`, url: '/' }).body.length, 300);
  assert.equal(logOf({ userId: 1, mode: 'bus', kind: 'arrival', label: '1', message: 'x', url: '/' }).place, null);
});

test('busKind: 막차, 한 번만, 놓쳤어요, else 도착', () => {
  assert.equal(busKind({ kind: 'last', onceOn: '2026-11-20' }), 'last');
  assert.equal(busKind({ kind: 'arrival', onceOn: '2026-11-20' }), 'once');
  assert.equal(busKind({ kind: 'arrival', skipPlate: '서울70사1369' }), 'missed');
  assert.equal(busKind({ kind: 'arrival' }), 'arrival');
});

test('categories and filters: 출퇴근 only in 출퇴근, ride and notice keep their mode', () => {
  const routine = { mode: 'bus' as const, kind: 'arrival' as const, routine: true };
  const ride = { mode: 'subway' as const, kind: 'ride' as const, routine: false };
  assert.equal(categoryOf(routine), 'routine');
  assert.equal(categoryOf(ride), 'ride');
  assert.equal(categoryOf({ mode: 'bus', kind: 'last', routine: false }), 'bus');
  assert.deepEqual(['all', 'subway', 'bus', 'routine'].map(f => matchesFilter(routine, f as any)), [true, false, false, true]);
  assert.deepEqual(['all', 'subway', 'bus', 'routine'].map(f => matchesFilter(ride, f as any)), [true, true, false, false]);
});

test('isVisible: seen goes after 30 minutes, unseen after 24 hours', () => {
  assert.equal(isVisible({ sentAt: ago(60), readAt: ago(29) }, T), true);
  assert.equal(isVisible({ sentAt: ago(60), readAt: ago(31) }, T), false);
  assert.equal(isVisible({ sentAt: ago(23 * 60), readAt: null }, T), true);
  assert.equal(isVisible({ sentAt: ago(24 * 60 + 1), readAt: null }, T), false);
});

test('agoText and clockOf', () => {
  assert.equal(agoText(ago(0.5), T), '지금');
  assert.equal(agoText(ago(2), T), '2분 전');
  assert.equal(agoText(ago(125), T), '2시간 전');
  assert.equal(clockOf('2026-11-20T12:20:00Z'), '21:20');
});

test('insertNotifications: nothing to store = no query; otherwise one query for all', async () => {
  let calls = 0;
  const sql = (() => { calls++; return Promise.resolve([]); }) as any;
  await insertNotifications(sql, []);
  assert.equal(calls, 0);
  const l = logOf({ userId: 1, mode: 'bus', kind: 'arrival', label: '146번', message: '🚌 곧 와요', url: '/' });
  await insertNotifications(sql, [l, { ...l, userId: 2 }]);
  assert.equal(calls, 1);
});
