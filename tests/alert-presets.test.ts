import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAlertSummary, canQuickOnceBus, DAY_PRESETS, dayPresetOf, onceEndTime, smartWindow, timePresetOf } from '../lib/alert-presets.ts';
import { tFor } from '../lib/i18n/index.ts';

test('smartWindow picks morning commute, evening leave, or current +1h window by KST time', () => {
  // 2026-12-02 (Wed) 08:10 KST = 2026-12-01T23:10:00Z
  const morning = smartWindow(new Date('2026-12-01T23:10:00Z'));
  assert.equal(morning.preset, 'commute');
  assert.equal(morning.startTime, '07:30');
  assert.equal(morning.endTime, '09:00');
  assert.equal(morning.days, DAY_PRESETS.weekdays);

  // 2026-12-02 (Wed) 17:40 KST = 2026-12-02T08:40:00Z
  const evening = smartWindow(new Date('2026-12-02T08:40:00Z'));
  assert.equal(evening.preset, 'leave');
  assert.equal(evening.startTime, '18:00');
  assert.equal(evening.endTime, '19:30');
  assert.equal(evening.days, DAY_PRESETS.weekdays);

  // 2026-12-02 (Wed) 13:23 KST = 2026-12-02T04:23:00Z → 13:20 ~ 14:20
  const midday = smartWindow(new Date('2026-12-02T04:23:00Z'));
  assert.equal(midday.preset, 'custom');
  assert.equal(midday.startTime, '13:20');
  assert.equal(midday.endTime, '14:20');

  // Last bus always defaults to daily 21:00 ~ 23:59
  const last = smartWindow(new Date('2026-12-02T04:23:00Z'), 'last');
  assert.equal(last.days, DAY_PRESETS.daily);
  assert.equal(last.startTime, '21:00');
  assert.equal(last.endTime, '23:59');
});

test('smartWindow defaults to daily on weekends so saving works today', () => {
  // 2026-12-05 (Sat) 08:00 KST = 2026-12-04T23:00:00Z
  const sat = smartWindow(new Date('2026-12-04T23:00:00Z'));
  assert.equal(sat.days, DAY_PRESETS.daily);
});

test('dayPresetOf and timePresetOf detect active presets', () => {
  assert.equal(dayPresetOf(31), 'weekdays');
  assert.equal(dayPresetOf(127), 'daily');
  assert.equal(dayPresetOf(96), 'weekends');
  assert.equal(dayPresetOf(1), null);

  assert.equal(timePresetOf('07:30', '09:00', true), 'once');
  assert.equal(timePresetOf('07:30', '09:00', false), 'commute');
  assert.equal(timePresetOf('18:00', '19:30', false), 'leave');
  assert.equal(timePresetOf('10:00', '11:00', false), 'custom');
});

test('onceEndTime returns null right before midnight KST and +30m otherwise', () => {
  assert.equal(onceEndTime(new Date('2026-12-02T04:00:00Z')), '13:30');
  assert.equal(onceEndTime(new Date('2026-12-02T14:59:30Z')), null);
});

test('buildAlertSummary produces clear plain-language Korean & English previews', () => {
  const tKo = tFor('ko');
  const onceStr = buildAlertSummary({
    mode: 'bus', kind: 'arrival', name: '143번', once: true, onceUntil: '14:30',
    days: 31, startTime: '07:30', endTime: '09:00', threshold: 3, leadMin: null,
  }, tKo);
  assert.match(onceStr, /14:30/);
  assert.match(onceStr, /143번/);
  assert.match(onceStr, /3정거장 전/);

  const regStr = buildAlertSummary({
    mode: 'bus', kind: 'arrival', name: '143번', once: false,
    days: 31, skipHolidays: true, startTime: '07:30', endTime: '09:00', threshold: 3, leadMin: 5,
  }, tKo);
  assert.match(regStr, /평일/);
  assert.match(regStr, /공휴일 제외/);
  assert.match(regStr, /07:30~09:00/);
  assert.match(regStr, /걸어서 5분/);

  const tEn = tFor('en');
  const enStr = buildAlertSummary({
    mode: 'subway', kind: 'last', name: 'Gangnam Line 2',
    days: 127, startTime: '21:00', endTime: '23:59',
  }, tEn);
  assert.match(enStr, /Every day/);
  assert.match(enStr, /Gangnam Line 2/);
});

test('canQuickOnceBus hides 3-stop quick alert when bus is already within 3 stops or <2 min away', () => {
  assert.equal(canQuickOnceBus(1, 30), false);
  assert.equal(canQuickOnceBus(2, 180), false);
  assert.equal(canQuickOnceBus(3, 240), false);
  assert.equal(canQuickOnceBus(4, 90), false);
  assert.equal(canQuickOnceBus(4, 240), true);
  assert.equal(canQuickOnceBus(null, null), true);
});
