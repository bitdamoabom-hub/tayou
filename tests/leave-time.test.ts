import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessLeave, isLeave, leaveExample, leaveWindow, shiftWindow, stepTime, suggestLeave, wayKey, type Board } from '../lib/leave-time.ts';
import { decideSubwayArrival, isSubwayDue, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';
import { kstNow } from '../lib/alert-logic.ts';
import { subwayStatusOf, type SubwayAlertItem } from '../lib/alerts-client.ts';
import { parseSubwayAlertInput } from '../lib/subway-alert-input.ts';
import type { SubwayLine, SubwayTrain } from '../lib/subway.ts';

const train = (sec: number, at: number, more: Partial<SubwayTrain> = {}) => ({ no: `${sec}`, dest: '사당', stops: 3, arriving: false, rawSec: sec, at, kind: null, status: '', ...more }) as unknown as SubwayTrain;

test('leaveWindow: an hour from the leaving time, cut at the end of the day, and always a window the API takes', () => {
  assert.deepEqual(leaveWindow('18:40'), { startTime: '18:40', endTime: '19:40' });
  assert.deepEqual(leaveWindow('23:30'), { startTime: '23:30', endTime: '23:59' });
  for (let t = '00:00', i = 0; i < 288; i++, t = stepTime(t, 5))
    assert.ok(parseSubwayAlertInput({ name: '명동', lineId: '1004', updn: '하행', heading: '회현', kind: 'arrival', days: 31, leadMin: 5, ...leaveWindow(t) }).ok, t);
});

test('isLeave: only walk alerts of that shape; older windows and 정거장 전 stay as they were', () => {
  assert.ok(isLeave({ lead_min: 5, start_time: '18:40', end_time: '19:40' }));
  assert.ok(isLeave({ lead_min: 5, start_time: '23:30', end_time: '23:59' }));
  assert.equal(isLeave({ lead_min: 5, start_time: '18:00', end_time: '19:30' }), false);
  assert.equal(isLeave({ lead_min: null, start_time: '18:40', end_time: '19:40' }), false);
});

test('shiftWindow: 5 minutes either way, never out of the day', () => {
  assert.deepEqual(shiftWindow({ lead_min: 5, start_time: '18:40:00', end_time: '19:40:00' }, -5), { startTime: '18:35', endTime: '19:35' });
  assert.deepEqual(shiftWindow({ lead_min: 5, start_time: '22:57', end_time: '23:57' }, 5), { startTime: '23:02', endTime: '23:59' });
  assert.deepEqual(shiftWindow({ lead_min: null, start_time: '18:00', end_time: '19:30' }, 5), { startTime: '18:05', endTime: '19:35' });
  assert.equal(shiftWindow({ lead_min: 5, start_time: '00:02', end_time: '01:02' }, -5), null);
  assert.equal(shiftWindow({ lead_min: null, start_time: '22:00', end_time: '23:58' }, 5), null);
});

test('guessLeave: now in commuting hours, else the next commute', () => {
  const at = (iso: string) => guessLeave(kstNow(new Date(iso)));
  assert.equal(at('2026-12-22T23:13:00Z'), '08:10');
  assert.equal(at('2026-12-23T04:00:00Z'), '18:00');
  assert.equal(at('2026-12-23T09:42:00Z'), '18:40');
  assert.equal(at('2026-12-23T13:30:00Z'), '08:00');
});

test('leaveExample says what the Worker does: same train, rings now exactly when it notifies', () => {
  const now = Date.parse('2026-12-23T09:40:00Z');
  const row = { id: 1, name: '명동', lineId: '1004', updn: '하행', heading: '회현', kind: 'arrival', threshold: null, leadMin: 5, days: 31, startTime: '18:40', endTime: '19:40', active: true, lastNotifiedOn: null, skipHolidays: true, expressOnly: false } as SubwayAlertRow;
  for (const secs of [[120, 420], [120, 800], [300, 900], [20, 270], [100], [], [440, 441], [451, 900]]) {
    const trains = secs.map(s => train(s, now)), eg = leaveExample(trains, 5, now);
    const d = decideSubwayArrival(row, [{ id: '1004', name: '4호선', color: '', directions: [{ updn: '하행', heading: '회현', trains }] } as unknown as SubwayLine], now);
    assert.equal(eg?.ring === 0, d.notify, `${secs}`);
  }
  assert.deepEqual(leaveExample([train(120, now), train(800, now)], 5, now), { miss: 2, train: 13, ring: 6 });
  assert.equal(leaveExample([train(100, now)], 5, now), null);
});

test('suggestLeave: the same way on 3 weekdays within 20 minutes, minus the walk', () => {
  const b = (date: string, min: number, more: Partial<Board> = {}): Board => ({ name: '명동', lineId: '1004', updn: '하행', heading: '회현', date, min, weekday: true, ...more });
  const log = [b('2026-12-21', 1127), b('2026-12-22', 1131), b('2026-12-23', 1140)], today = '2026-12-24', walk = () => 5;
  assert.equal(suggestLeave(log, today, [], walk)?.time, '18:45');
  assert.equal(suggestLeave(log.slice(1), today, [], walk), null);
  assert.equal(suggestLeave([b('2026-12-22', 1127), b('2026-12-22', 1130), b('2026-12-23', 1131)], today, [], walk), null); // two days only
  assert.equal(suggestLeave(log.map(x => ({ ...x, weekday: false })), today, [], walk), null);
  assert.equal(suggestLeave(log, today, [wayKey(log[0])], walk), null);
  assert.equal(suggestLeave(log, '2027-01-20', [], walk), null);
});

test('한 번만: due only on its own service day, also on a holiday', () => {
  const row = { id: 1, name: '명동', lineId: '1004', updn: '하행', heading: '회현', kind: 'arrival', threshold: null, leadMin: 5, days: 16, startTime: '18:40', endTime: '19:10', active: true, lastNotifiedOn: null, skipHolidays: true, expressOnly: false, onceOn: '2026-12-25' } as SubwayAlertRow;
  assert.ok(isSubwayDue(row, { date: '2026-12-25', dayBit: 16 }, '18:50:00'));
  assert.equal(isSubwayDue(row, { date: '2027-01-01', dayBit: 16 }, '18:50:00'), false);
  assert.equal(isSubwayDue({ ...row, onceOn: null }, { date: '2026-12-25', dayBit: 16 }, '18:50:00'), false);
});

test('한 번만 status: watching, then over; one set before midnight is over after it', t => {
  const a = { id: '1', name: '명동', line_id: '1004', updn: '하행', heading: '회현', kind: 'arrival', threshold: null, lead_min: 5, days: 4, start_time: '23:40', end_time: '23:59', active: true, last_notified_on: null, skip_holidays: false, express_only: false, once_on: '2026-12-23' } as SubwayAlertItem;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T14:45:00Z') });
  assert.equal(subwayStatusOf(a, '2027-01-01'), 'watching'); // 휴가 모드 leaves one-offs on
  assert.equal(subwayStatusOf({ ...a, active: false, last_notified_on: '2026-12-23' }), 'sent');
  t.mock.timers.setTime(Date.parse('2026-12-23T15:10:00Z'));
  assert.equal(subwayStatusOf(a), 'ended');
  assert.equal(subwayStatusOf({ ...a, start_time: '00:05', end_time: '00:35' }), 'watching');
});
