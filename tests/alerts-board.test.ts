import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardOf } from '../lib/alerts-board.ts';
import type { AlertItem, SubwayAlertItem } from '../lib/alerts-client.ts';
import type { SetLeg } from '../lib/routine-set.ts';

const kst = (s: string) => new Date(`${s}+09:00`);
const bus = (over: Partial<AlertItem> = {}): AlertItem => ({ id: '1', region: 'seoul', station_id: '1', station_name: '명동역7번출구', route_id: '100', route_name: '104', sta_order: 5, threshold: 3, days: 31,
  start_time: '18:00', end_time: '19:30', active: true, last_notified_on: null, once_on: null, lead_min: 4, min_seats: null, skip_holidays: true, kind: 'arrival', ...over });
const sub = (over: Partial<SubwayAlertItem> = {}): SubwayAlertItem => ({ id: '1', name: '명동', line_id: '1004', updn: '상행', heading: '충무로', kind: 'last', threshold: null, lead_min: null, days: 127,
  start_time: null, end_time: null, active: true, last_notified_on: null, skip_holidays: false, express_only: false, once_on: null, ...over });
const leg = (over: Partial<SetLeg> = {}): SetLeg => ({ id: '1', setNo: 1, leg: 'go', label: '출근', skipHolidays: true, kind: 'bus', target: 'seoul:9', pausedOn: null, walkMin: 5, region: 'seoul', stationId: '9',
  stationName: '염창역', routeId: '7', routeName: '6716', staOrder: 12, lineId: null, updn: null, heading: null, transfer: null, days: 31, startTime: '07:30', endTime: '09:00', ...over });
const board = (now: string, x: { bus?: AlertItem[]; subway?: SubwayAlertItem[]; legs?: SetLeg[]; pausedUntil?: string; last?: string }) =>
  boardOf({ bus: x.bus ?? [], subway: x.subway ?? [], legs: x.legs ?? [], pausedUntil: x.pausedUntil ?? null, now: kst(now), lastTrain: () => x.last ?? null });
const say = (b: ReturnType<typeof board>) => b.rows.map(r => `${r.key} ${r.next!.live ? 'live' : r.next!.word ?? `${r.next!.date.slice(5)} ${r.next!.time}`} ${r.next!.min}`);

test('soonest first: watched now, later today, tomorrow; turned off ones apart', () => { // 2026-12-30 is a Wednesday, 2027-01-01 a holiday
  const x = { bus: [bus(), bus({ id: '2', active: false }), bus({ id: '3', once_on: '2026-12-30', start_time: '17:56', end_time: '18:26', days: 4 })], subway: [sub()], legs: [leg()], last: '23:48:00' };
  assert.deepEqual(say(board('2026-12-30T17:20:00', { ...x, bus: x.bus.slice(0, 2) })), ['bus1 12-30 18:00 40', 'sub1 12-30 23:28 368', 'leg1 12-31 07:30 850']);
  const live = board('2026-12-30T18:04:00', x);
  assert.deepEqual(say(live), ['bus3 live -8', 'bus1 live -4', 'sub1 12-30 23:28 324', 'leg1 12-31 07:30 806']);
  assert.deepEqual(live.off.map(r => r.key), ['bus2']);
});

test('already sent today, a holiday and a vacation: the next day it really rings', () => {
  assert.deepEqual(say(board('2026-12-30T18:20:00', { bus: [bus({ last_notified_on: '2026-12-30' })] })), ['bus1 12-31 18:00 1420']);
  assert.deepEqual(say(board('2026-12-31T20:00:00', { bus: [bus()] })), ['bus1 01-04 18:00 5640']); // Friday is New Year's Day, then the weekend
  assert.deepEqual(say(board('2026-12-30T17:20:00', { bus: [bus({ skip_holidays: false })], pausedUntil: '2026-12-31' })), ['bus1 01-01 18:00 2920']);
  assert.deepEqual(say(board('2026-12-30T17:20:00', { bus: [bus({ once_on: '2026-12-30', start_time: '17:10', end_time: '17:40' })], pausedUntil: '2027-01-31' })), ['bus1 live -10']); // one-offs ring on vacation
});

test('one-offs: a sent one is gone, one that ran out stays among the off ones', () => {
  const once = { once_on: '2026-12-30', start_time: '17:10', end_time: '17:40' };
  const sent = board('2026-12-30T17:20:00', { bus: [bus({ ...once, active: false, last_notified_on: '2026-12-30' })] });
  assert.equal(sent.rows.length + sent.off.length, 0);
  assert.deepEqual(board('2026-12-30T17:40:00', { bus: [bus(once)] }).off.map(r => r.key), ['bus1']);
});

test('last train: the minute it rings today, else the word; after midnight it is still tonight', () => {
  const at = (now: string, last?: string, over = {}) => say(board(now, { subway: [sub(over)], last }));
  assert.deepEqual(at('2026-12-30T23:30:00', '23:48:00'), ['sub1 live -2']);
  assert.deepEqual(at('2026-12-30T23:48:00', '23:48:00'), ['sub1 last 1451']); // it left: tomorrow's isn't known yet
  assert.deepEqual(at('2026-12-30T23:30:00', '24:30:00'), ['sub1 12-31 00:10 40']);
  assert.deepEqual(at('2026-12-31T00:15:00', '24:30:00'), ['sub1 live -5']);
  assert.deepEqual(at('2026-12-31T00:15:00', '24:30:00', { last_notified_on: '2026-12-30' }), ['sub1 last 1424']);
  assert.deepEqual(at('2026-12-30T17:20:00'), ['sub1 last 399']);
  assert.equal(board('2026-12-30T17:20:00', { subway: [sub()] }).rows[0].next!.date, '2026-12-30');
  assert.deepEqual(at('2026-12-31T01:00:00'), ['sub1 last 0']); // unknown: never says it is being watched
  assert.deepEqual(say(board('2026-12-31T00:30:00', { bus: [bus({ kind: 'last', days: 127, start_time: '21:00', end_time: '23:59' })] })), ['bus1 live -210']);
  assert.deepEqual(say(board('2026-12-30T06:00:00', { subway: [sub({ kind: 'first' })] })), ['sub1 first 0']);
  assert.deepEqual(say(board('2026-12-30T09:00:00', { subway: [sub({ kind: 'first' })] })), ['sub1 first 1200']);
});

test("출퇴근 legs follow their own alert: sent or rested today → the next day", () => {
  const own = bus({ id: '5', routine: true, station_id: '9', route_id: '7', start_time: '07:30', end_time: '09:00' });
  assert.deepEqual(say(board('2026-12-30T08:00:00', { bus: [own], legs: [leg()] })), ['leg1 live -30']); // once, not twice
  assert.deepEqual(say(board('2026-12-30T08:00:00', { bus: [{ ...own, last_notified_on: '2026-12-30' }], legs: [leg()] })), ['leg1 12-31 07:30 1410']);
  assert.deepEqual(say(board('2026-12-30T08:00:00', { legs: [leg({ pausedOn: '2026-12-30' })] })), ['leg1 12-31 07:30 1410']);
});
