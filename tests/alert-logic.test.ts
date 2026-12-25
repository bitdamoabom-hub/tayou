import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kstNow, isDue, alertStatus, onceWindow, decide, markGgLast, nextIntervalMin, planStation, nextCheckAt, secondRoundDelay, fitSends, needsConfirm, tagoFallback, withoutMissed, planTagoFallback, decideAny, sameBus, type Arrival, type AlertRow } from '../lib/alert-logic.ts';

const alert: AlertRow = {
  id: 1, routeId: 200000120, routeName: '7770', stationName: '수원역.지하상가13번출구',
  threshold: 3, days: 31, startTime: '07:30:00', endTime: '08:30:00', active: true, lastNotifiedOn: null,
};
const arr = (o: Partial<Arrival>): Arrival => ({
  routeId: 200000120, routeName: '7770', routeDestName: '사당역', staOrder: 5,
  locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, ...o,
});

test('kstNow: UTC 15:30 is next day 00:30 KST, Monday bit', () => {
  assert.deepEqual(kstNow(new Date('2026-11-15T15:30:00Z')), { date: '2026-11-16', dayBit: 1, time: '00:30:00' });
});

test('kstNow: Sunday bit is 64', () => {
  assert.equal(kstNow(new Date('2026-11-15T03:00:00Z')).dayBit, 64);
});

test('isDue: inside window on weekday', () => {
  assert.equal(isDue(alert, { date: '2026-11-16', dayBit: 1, time: '07:45:00' }), true);
});

test('isDue: false when already notified today, outside window, wrong day, inactive', () => {
  const now = { date: '2026-11-16', dayBit: 1, time: '07:45:00' };
  assert.equal(isDue({ ...alert, lastNotifiedOn: '2026-11-16' }, now), false);
  assert.equal(isDue(alert, { ...now, time: '08:30:00' }), false);
  assert.equal(isDue(alert, { ...now, time: '07:29:59' }), false);
  assert.equal(isDue(alert, { ...now, dayBit: 64 }), false);
  assert.equal(isDue({ ...alert, active: false }, now), false);
});

test('isDue: accepts HH:MM times', () => {
  assert.equal(isDue({ ...alert, startTime: '07:30', endTime: '08:30' }, { date: 'x', dayBit: 1, time: '07:30:00' }), true);
});

test('decide: bus that jumped past threshold still notifies (<=)', () => {
  const r = decide(alert, arr({ locationNo1: 2, predictTimeSec1: 190, remainSeatCnt1: 12 }));
  assert.equal(r.notify, true);
  assert.equal(r.notify && r.message, '🚌 7770번이 2정거장 전이에요 (약 3분 후 · 남은좌석 12)\n수원역.지하상가13번출구');
});

test('decide: far bus does not notify and reports stops left past the threshold', () => {
  assert.deepEqual(decide(alert, arr({ locationNo1: 6, predictTimeSec1: 600 })), { notify: false, diff: 3 });
});

test('decide: any threshold 3~10 works (8 stops)', () => {
  const eight = { ...alert, threshold: 8 };
  assert.deepEqual(decide(eight, arr({ locationNo1: 12, predictTimeSec1: 1200 })), { notify: false, diff: 4 });
  const r = decide(eight, arr({ locationNo1: 8, predictTimeSec1: 800 }));
  assert.equal(r.notify && r.message, '🚌 7770번이 8정거장 전이에요 (약 13분 후)\n수원역.지하상가13번출구');
});

test('decide: bus about to arrive is skipped, second bus is judged', () => {
  assert.deepEqual(
    decide(alert, arr({ locationNo1: 1, predictTimeSec1: 50, locationNo2: 9, predictTimeSec2: 900 })),
    { notify: false, diff: 6 },
  );
  const r = decide(alert, arr({ locationNo1: 1, predictTimeSec1: 30, locationNo2: 3, predictTimeSec2: 300, remainSeatCnt2: -1 }));
  assert.equal(r.notify && r.message, '🚌 7770번이 3정거장 전이에요 (약 5분 후)\n수원역.지하상가13번출구');
});

// The cron looks once a minute. A bus that will pass the threshold before the next look must be announced now,
// or it shows up as "2정거장 전" (seen live: 540번 at 찬우물, threshold 3).
test('decide: fast bus one stop above threshold notifies now', () => {
  const r = decide(alert, arr({ locationNo1: 4, predictTimeSec1: 200 })); // ~50s per stop → reaches 3 within the next look
  assert.equal(r.notify && r.message, '🚌 7770번이 곧 3정거장 전이에요 (지금 4정거장 전 · 약 3분 후)\n수원역.지하상가13번출구');
});

test('decide: very fast bus two stops above threshold notifies now', () => {
  assert.equal(decide(alert, arr({ locationNo1: 5, predictTimeSec1: 200 })).notify, true); // 40s per stop → 80s to reach 3
});

test('decide: slow bus one stop above threshold waits for the next look', () => {
  assert.deepEqual(decide(alert, arr({ locationNo1: 4, predictTimeSec1: 600 })), { notify: false, diff: 1 }); // 150s per stop
});

test('decide: no arrival time above threshold waits (cannot predict)', () => {
  assert.deepEqual(decide(alert, arr({ locationNo1: 4 })), { notify: false, diff: 1 });
});

test('decide: no bus or route missing gives diff null', () => {
  assert.deepEqual(decide(alert, arr({})), { notify: false, diff: null });
  assert.deepEqual(decide(alert, undefined), { notify: false, diff: null });
});

test('nextIntervalMin table', () => {
  assert.deepEqual([1, 3, 4, 8, 9, 30].map(nextIntervalMin), [0.5, 0.5, 1, 1, 1, 1]); // within 3 stops of the alert point: every 30s
  assert.equal(nextIntervalMin(null), 1); // a bus can show up and pass within minutes
});

test('planStation: one alert sends, the other sets the interval', () => {
  const far: AlertRow = { ...alert, id: 2, routeId: 999, routeName: '1007', threshold: 5 };
  const p = planStation([alert, far], [
    arr({ locationNo1: 3, predictTimeSec1: 240 }),
    arr({ routeId: 999, routeName: '1007', locationNo1: 12, predictTimeSec1: 1200 }),
  ]);
  assert.deepEqual(p.sends.map(s => s.alertId), [1]);
  assert.equal(p.nextMin, 1); // 7 stops to go
});

test('planStation: API failure retries in 1 minute, all sent → null', () => {
  assert.deepEqual(planStation([alert], null), { sends: [], nextMin: 1 });
  assert.equal(planStation([alert], [arr({ locationNo1: 2, predictTimeSec1: 120 })]).nextMin, null);
});

test('nextCheckAt: "1분 뒤" is picked up by the very next cron tick even when the run took a few seconds', () => {
  const runStart = Date.parse('2026-11-14T07:30:28+09:00');
  const nextTick = runStart + 60_000;
  const at = nextCheckAt(runStart, 1);
  assert.ok(at <= nextTick - 5_000, 'must be due by the next tick, with slack for cron jitter');
  assert.ok(at > runStart, 'must not be due in the same run');
  assert.ok(nextCheckAt(runStart, 2) <= runStart + 2 * 60_000 - 5_000);
});

test('nextCheckAt: "30초 뒤" is picked up by the second round of the same minute, "1분 뒤" is not', () => {
  const runStart = Date.parse('2026-11-14T07:30:28+09:00');
  const second = runStart + 30_000;
  assert.ok(nextCheckAt(runStart, 0.5) <= second - 5_000 && nextCheckAt(runStart, 0.5) > runStart);
  assert.ok(nextCheckAt(runStart, 1) > second, 'a 1-minute station waits for the next cron tick');
});

test('secondRoundDelay: waits out the half minute; skipped when the first round ran long', () => {
  assert.equal(secondRoundDelay(0, 2_000), 28_000);
  assert.equal(secondRoundDelay(0, 35_000), 0);
  assert.equal(secondRoundDelay(0, 41_000), null);
});

test('alertStatus: off, sent today, watching inside window, waiting otherwise', () => {
  const mon = (time: string) => ({ date: '2026-11-16', dayBit: 1, time });
  assert.equal(alertStatus({ ...alert, active: false }, mon('07:45:00')), 'off');
  assert.equal(alertStatus({ ...alert, lastNotifiedOn: '2026-11-16' }, mon('07:45:00')), 'sent');
  assert.equal(alertStatus(alert, mon('07:45:00')), 'watching');
  assert.equal(alertStatus(alert, mon('09:00:00')), 'waiting');
  assert.equal(alertStatus(alert, { date: '2026-11-15', dayBit: 64, time: '07:45:00' }), 'waiting'); // Sunday, weekday alert
});

test('isDue: a one-off alert only runs on its own date', () => {
  const once = { ...alert, days: 1, onceOn: '2026-11-16' };
  assert.equal(isDue(once, { date: '2026-11-16', dayBit: 1, time: '07:45:00' }), true);
  assert.equal(isDue(once, { date: '2026-11-23', dayBit: 1, time: '07:45:00' }), false); // next Monday
});

test('onceWindow: now for 30 minutes today, cut at 23:59, none at 23:59', () => {
  assert.deepEqual(onceWindow({ date: '2026-11-16', dayBit: 1, time: '07:42:31' }), { days: 1, startTime: '07:42', endTime: '08:12' });
  assert.deepEqual(onceWindow({ date: '2026-11-16', dayBit: 1, time: '23:40:00' }), { days: 1, startTime: '23:40', endTime: '23:59' });
  assert.equal(onceWindow({ date: '2026-11-16', dayBit: 1, time: '23:59:10' }), null);
});

test('alertStatus: one-off alert is sent, watching, waiting, or ended', () => {
  const once = { ...alert, onceOn: '2026-11-16' };
  const mon = (time: string) => ({ date: '2026-11-16', dayBit: 1, time });
  assert.equal(alertStatus({ ...once, active: false, lastNotifiedOn: '2026-11-16' }, mon('07:50:00')), 'sent');
  assert.equal(alertStatus(once, mon('07:45:00')), 'watching');
  assert.equal(alertStatus(once, mon('07:00:00')), 'waiting');
  assert.equal(alertStatus(once, mon('09:00:00')), 'ended');
  assert.equal(alertStatus(once, { date: '2026-11-17', dayBit: 2, time: '07:45:00' }), 'ended');
});

// v2 (spec 2026-11-14-v2-features-design.md)
test('decide lead: "걸어서 7분" announces a bus 7–9 min away, skips one too close to catch, waits for a far one', () => {
  const walk = { ...alert, leadMin: 7 };
  const d = decide(walk, arr({ locationNo1: 5, predictTimeSec1: 500, plateNo1: '경기70바1234' }));
  assert.equal(d.notify, true);
  assert.ok(d.notify && d.message.startsWith('🚶 지금 나가세요 · 7770번 약 8분 후 도착'));
  assert.ok(d.notify && d.plate === '경기70바1234');
  // first bus 4 min away can't be caught on a 7 min walk; the second (20 min) is 13 min early
  assert.deepEqual(decide(walk, arr({ locationNo1: 2, predictTimeSec1: 240, locationNo2: 9, predictTimeSec2: 1200 })), { notify: false, diff: 13 });
  assert.deepEqual(decide(walk, arr({ locationNo1: 2, predictTimeSec1: 240 })), { notify: false, diff: null });
});

test('decide seats: skips a bus with too few seats, never filters unknown seats', () => {
  const seats = { ...alert, minSeats: 5 };
  assert.deepEqual(decide(seats, arr({ locationNo1: 2, predictTimeSec1: 200, remainSeatCnt1: 2, locationNo2: 9, predictTimeSec2: 900, remainSeatCnt2: 30 })),
    { notify: false, diff: 6 });
  assert.equal(decide(seats, arr({ locationNo1: 2, predictTimeSec1: 200, remainSeatCnt1: -1 })).notify, true);
});

test('decide skipPlate: the missed bus is ignored, the next one is judged', () => {
  const again = { ...alert, skipPlate: 'A' };
  assert.deepEqual(decide(again, arr({ locationNo1: 1, predictTimeSec1: 90, plateNo1: 'A', locationNo2: 7, predictTimeSec2: 1000, plateNo2: 'B' })),
    { notify: false, diff: 4 });
});

test('decide last: announces the flagged last bus about 20 min out, otherwise waits', () => {
  const last = { ...alert, kind: 'last' as const };
  const d = decide(last, arr({ locationNo1: 8, predictTimeSec1: 1250, last1: true }));
  assert.ok(d.notify && d.message.startsWith('🌙 7770번 막차가 약 21분 후 와요'));
  assert.deepEqual(decide(last, arr({ locationNo1: 15, predictTimeSec1: 1800, last1: true })), { notify: false, diff: 10 });
  assert.deepEqual(decide(last, arr({ locationNo1: 3, predictTimeSec1: 300 })), { notify: false, diff: null }); // not the last bus
});

test('markGgLast: after the route\'s last departure, a lone bus is the last one; direction from turnSeq', () => {
  const dep = new Map([[200000120, { up: '22:30', down: '23:10' }]]);
  const one = arr({ locationNo1: 9, predictTimeSec1: 1500, staOrder: 5, turnSeq: 40 });
  assert.equal(markGgLast([one], dep, '22:40:00')[0].last1, true);
  assert.equal(markGgLast([one], dep, '22:20:00')[0].last1, undefined); // still before the last departure
  assert.equal(markGgLast([{ ...one, locationNo2: 20 }], dep, '22:40:00')[0].last1, undefined); // two buses: not the last yet
  assert.equal(markGgLast([{ ...one, staOrder: 50 }], dep, '22:40:00')[0].last1, undefined); // down direction, leaves 23:10
  const late = new Map([[200000120, { up: '00:20', down: null }]]);
  assert.equal(markGgLast([one], late, '22:40:00')[0].last1, undefined); // leaves after midnight: not yet
  assert.equal(markGgLast([one], late, '00:10:00')[0].last1, undefined);
  assert.equal(markGgLast([one], late, '00:25:00')[0].last1, true);
  assert.equal(markGgLast([one], dep, '00:25:00')[0].last1, true); // left at 22:30, still on its way after midnight
});

test('막차 알림: a window to 23:59 goes on past midnight and belongs to the evening it started', () => {
  const last: AlertRow = { ...alert, kind: 'last', days: 16, startTime: '21:00:00', endTime: '23:59:00', lastNotifiedOn: '2026-12-03' }; // Fridays
  const at = (date: string, dayBit: number, time: string) => ({ date, dayBit, time });
  assert.equal(isDue(last, at('2026-12-04', 16, '20:59:00')), false);
  assert.equal(isDue(last, at('2026-12-04', 16, '23:59:30')), true);
  const sat = at('2026-12-05', 32, '00:41:00');
  assert.equal(isDue(last, sat), true); // Friday night's last bus
  assert.equal(alertStatus(last, sat), 'watching');
  assert.equal(isDue({ ...last, lastNotifiedOn: '2026-12-04' }, sat), false); // already told on Friday evening
  assert.equal(alertStatus({ ...last, lastNotifiedOn: '2026-12-04' }, sat), 'sent');
  assert.equal(isDue(last, at('2026-12-04', 16, '00:41:00')), false); // Thursday night
  assert.equal(isDue(last, at('2026-12-05', 32, '04:00:00')), false);
  assert.equal(isDue({ ...last, endTime: '23:00:00' }, sat), false); // a window the user ended earlier stays ended
  assert.equal(isDue({ ...last, kind: 'arrival' }, sat), false);
});

test('decide: the missed bus is known by its vehicle id when the stop feed has no plates', () => {
  const stop = arr({ locationNo1: 2, predictTimeSec1: 150, veh1: '121000123', locationNo2: 9, predictTimeSec2: 900, veh2: '121000124' });
  const first = decide(alert, stop);
  assert.ok(first.notify && first.plate === null && first.veh === '121000123');
  assert.deepEqual(decide({ ...alert, skipPlate: '121000123' }, stop), { notify: false, diff: 6 });
});

test('holidays: recurring alerts with skipHolidays rest (status rest), one-offs still run; vacation shows rest', () => {
  const chuseok = { date: '2026-09-25', dayBit: 16, time: '07:45:00' };
  const rest = { ...alert, skipHolidays: true };
  assert.equal(isDue(rest, chuseok), false);
  assert.equal(alertStatus(rest, chuseok), 'rest');
  assert.equal(isDue({ ...rest, skipHolidays: false }, chuseok), true);
  assert.equal(isDue({ ...rest, onceOn: '2026-09-25' }, chuseok), true);
  const monday = { date: '2026-11-16', dayBit: 1, time: '07:00:00' };
  assert.equal(alertStatus(alert, monday, '2026-11-20'), 'rest');
  assert.equal(alertStatus(alert, monday, '2026-11-15'), 'waiting');
});

test('fitSends keeps order and stops at the budget', () => {
  assert.deepEqual(fitSends([2, 3, 4], 6), [true, true, false]);
  assert.deepEqual(fitSends([], 5), []);
});

test('needsConfirm: up to 6 stops (or minutes) before the alert point, or when TAGO shows no bus of the route', () => {
  const a5 = { ...alert, threshold: 5 };
  assert.equal(needsConfirm([a5], [arr({ locationNo1: 11, predictTimeSec1: 1200 })]), true);
  assert.equal(needsConfirm([a5], [arr({ locationNo1: 12, predictTimeSec1: 1400 })]), false);
  assert.equal(needsConfirm([a5], [arr({ locationNo1: 1, predictTimeSec1: 30, locationNo2: 20, predictTimeSec2: 2000 })]), true); // TAGO lags: the first may have gone by
  assert.equal(needsConfirm([{ ...alert, leadMin: 4 }], [arr({ locationNo1: 12, predictTimeSec1: 720 })]), true);
  assert.equal(needsConfirm([{ ...alert, leadMin: 4 }], [arr({ locationNo1: 3, predictTimeSec1: 721 })]), false);
  assert.equal(needsConfirm([a5], [arr({ routeId: 999, locationNo1: 1, predictTimeSec1: 60 })]), true);
  assert.equal(needsConfirm([a5], [arr({})]), true);
});

test('needsConfirm for a 막차 alert once its route has a bus within 25 minutes', () => {
  const last = { ...alert, kind: 'last' as const };
  assert.equal(needsConfirm([last], [arr({ locationNo1: 9, predictTimeSec1: 1400 })]), true);
  assert.equal(needsConfirm([last], [arr({ locationNo1: 20, predictTimeSec1: 1600 })]), false);
});

test('falls back to TAGO with threshold + 1', () => {
  const [f] = tagoFallback([{ ...alert, threshold: 5, leadMin: 4 }]);
  assert.equal(f.threshold, 6);
  assert.equal(f.leadMin, 5);
  assert.equal(tagoFallback([alert])[0].leadMin ?? null, null);
});

test('missed bus skipped by order without a plate', () => {
  const w = withoutMissed(arr({ locationNo1: 1, predictTimeSec1: 30, locationNo2: 7, predictTimeSec2: 700 }));
  assert.deepEqual([w.locationNo1, w.predictTimeSec1, w.locationNo2, w.predictTimeSec2], [7, 700, null, null]);
  const far = arr({ locationNo1: 3, predictTimeSec1: 300 });
  assert.equal(withoutMissed(far), far);
});

test('seat alert in fallback says the seat count is unknown', () => {
  const [f] = tagoFallback([{ ...alert, minSeats: 10 }]);
  assert.equal(f.minSeats, null);
  const d = decide(f, arr({ locationNo1: 2, predictTimeSec1: 200 }));
  assert.ok(d.notify && d.message.includes('빈자리 정보 없음'));
});

test('planTagoFallback judges one stop early and skips the missed bus for 놓쳤어요 alerts', () => {
  const tago = [arr({ locationNo1: 1, predictTimeSec1: 90, locationNo2: 6, predictTimeSec2: 900 })];
  const plain = { ...alert, id: 1, threshold: 3 }, again = { ...alert, id: 2, threshold: 3, skipPlate: '경기70사1' };
  const p = planTagoFallback([plain, again], tago);
  assert.deepEqual(p.sends.map(s => s.alertId), [1]); // id 2 skips the bus at the stop; the next is 6 stops away (2 past 3 + 1)
  assert.equal(p.nextMin, 0.5);
});

const multi: AlertRow = { ...alert, alsoRoutes: [{ routeId: 200000300, routeName: '6512', staOrder: 9 }] };
const extra = (o: Partial<Arrival>) => arr({ routeId: 200000300, routeName: '6512', ...o });

test('decideAny: 추가 노선만 조건 맞으면 그 노선 이름으로 알림', () => {
  const d = decideAny(multi, [arr({ locationNo1: 8, predictTimeSec1: 1200 }), extra({ locationNo1: 2, predictTimeSec1: 300 })]);
  assert.ok(d.notify && d.message.includes('6512번') && !d.message.includes('7770'));
});

test('decideAny: 둘 다 맞으면 본 노선', () => {
  const d = decideAny(multi, [extra({ locationNo1: 2, predictTimeSec1: 300 }), arr({ locationNo1: 3, predictTimeSec1: 400 })]);
  assert.ok(d.notify && d.message.includes('7770번'));
});

test('decideAny: 아무것도 안 맞으면 diff는 가장 가까운 값', () => {
  const d = decideAny(multi, [arr({ locationNo1: 12, predictTimeSec1: 1800 }), extra({ locationNo1: 7, predictTimeSec1: 1000 })]);
  assert.deepEqual(d, { notify: false, diff: 4 });
});

test('decideAny: skipPlate는 어느 노선이든 그 번호판만 뺀다', () => {
  const d = decideAny({ ...multi, skipPlate: '경기70아1234' },
    [arr({ locationNo1: 2, predictTimeSec1: 200, plateNo1: '경기70아1234' }), extra({ locationNo1: 1, predictTimeSec1: 120, plateNo1: '서울74사5678' })]);
  assert.ok(d.notify && d.message.includes('6512번') && d.plate === '서울74사5678');
});

test('planStation: alsoRoutes 없는 옛 알림은 그대로', () => {
  const arrivals = [arr({ locationNo1: 2, predictTimeSec1: 300 }), extra({ locationNo1: 1, predictTimeSec1: 120 })];
  assert.deepEqual(planStation([{ ...alert, alsoRoutes: null }], arrivals), planStation([alert], arrivals));
  assert.ok(planStation([alert], [extra({ locationNo1: 1, predictTimeSec1: 120 })]).sends.length === 0);
});

test('needsConfirm: 추가 노선이 TAGO에서 울릴 조건이면 true', () => {
  assert.equal(needsConfirm([multi], [arr({ locationNo1: 20, predictTimeSec1: 2000 }), extra({ locationNo1: 4, predictTimeSec1: 600 })]), true);
  assert.equal(needsConfirm([alert], [arr({ locationNo1: 20, predictTimeSec1: 2000 }), extra({ locationNo1: 4, predictTimeSec1: 600 })]), false);
});

test('planStation: 추가 노선으로 울리면 Send에 그 노선(링크·기록용)', () => {
  const p = planStation([multi], [arr({ locationNo1: 8, predictTimeSec1: 1200 }), extra({ locationNo1: 2, predictTimeSec1: 300 })]);
  assert.deepEqual(p.sends[0].route, { routeId: 200000300, routeName: '6512', staOrder: 9 });
  const own = planStation([multi], [arr({ locationNo1: 2, predictTimeSec1: 300 })]);
  assert.deepEqual(own.sends[0].route, { routeId: 200000120, routeName: '7770', staOrder: null });
});

test('planTagoFallback: 놓쳤어요 뒤 다른 노선의 정류장 앞 버스는 그대로 본다', () => {
  const again = { ...multi, skipPlate: '경기70사1' };
  const tago = [arr({ locationNo1: 0, predictTimeSec1: 20 }), extra({ locationNo1: 1, predictTimeSec1: 120 })];
  const p = planTagoFallback([again], tago); // missed the 7770 at the stop; the 6512 a stop away is catchable
  assert.ok(p.sends[0]?.message.includes('6512번'));
});

test('planTagoFallback: 놓친 차는 노선들 중 정류장에 가장 가까운 한 대', () => {
  const again = { ...multi, skipPlate: '경기70사1' };
  const tago = [arr({ locationNo1: 1, predictTimeSec1: 100, locationNo2: 9, predictTimeSec2: 1500 }), extra({ locationNo1: 0, predictTimeSec1: 10, locationNo2: 9, predictTimeSec2: 1400 })];
  const p = planTagoFallback([again], tago); // the 6512 at the stop is the one missed; the 7770 a stop away still counts
  assert.ok(p.sends[0]?.message.includes('7770번'));
});

// 기점 근처 (recorded 2026-12-25): a bus shows up only when it leaves the first stop, already closer than the walk. `waiting` buses haven't left:
// one named by the feed stands there now, one without a plate is only due by the headway (lib/unseen.ts).
const standing = { loc: 4, sec: 300, seat: null, plate: null, veh: '107012251', waiting: true };
const due = (sec: number, loc = 4) => ({ loc, sec, seat: null, plate: null, waiting: true });
const walk = (leadMin: number, o: Partial<AlertRow> = {}): AlertRow => ({ ...alert, leadMin, ...o });

test('decide: a bus standing at the first stop rings the walk that is longer than its ride, and waits for a shorter one', () => {
  const d = decide(walk(6), arr({ more: [standing] }));
  assert.deepEqual(d, { notify: true, message: '🚶 지금 나가세요 · 7770번이 첫 정류장에서 출발을 기다려요 (떠나면 약 5분 후 도착)\n수원역.지하상가13번출구', plate: null, veh: '107012251' });
  assert.deepEqual(decide(walk(5), arr({ more: [standing] })), { notify: false, diff: 0 }); // it'll be on the road in time: look again in 30 s
  assert.deepEqual(decide(walk(6, { skipPlate: '107012251' }), arr({ more: [standing] })), { notify: false, diff: null }); // 놓쳤어요
});

test('decide: a bus that will be gone before I can walk there is passed over for the next one due', () => {
  assert.deepEqual(decide(walk(10), arr({ more: [standing] })), { notify: false, diff: null });
  assert.deepEqual(decide(walk(10), arr({ more: [standing, due(900)] })), { notify: false, diff: 5 });
});

test('decide: the next bus due by the headway rings when it is a walk away, or when it should be leaving', () => {
  const d = decide(walk(10), arr({ more: [due(600)] }));
  assert.equal(d.notify && d.message, '🚶 지금 나가세요 · 7770번이 약 10분 후 올 것 같아요 (배차 간격 기준)\n수원역.지하상가13번출구');
  assert.deepEqual(decide(walk(10), arr({ more: [due(840)] })), { notify: false, diff: 4 });
  assert.equal(decide(walk(3), arr({ more: [due(300)] })).notify, true); // 4 stops at 75 s: leaving now, and seen on the road it may be too late
  assert.deepEqual(decide(walk(3), arr({ more: [due(420)] })), { notify: false, diff: 2 });
  assert.deepEqual(decide(walk(3), arr({ more: [due(1500, 20)] })), { notify: false, diff: null }); // far from the first stop it is seen in time
  // 마을버스 stops 33 s apart: at the 10th stop a bus shows up 4 min away, so a 6 min walk must ring before (강북10, recorded 2026-12-25)
  assert.deepEqual(decide(walk(6), arr({ more: [due(350, 9)] })), { notify: false, diff: null });
  assert.equal(decide(walk(6), arr({ hop: 33, more: [due(350, 9)] })).notify, true);
  // Overdue and nearer than the walk: it may come any moment, and a number under the walk would read as "too late".
  const over = decide(walk(6), arr({ more: [due(150, 2)] }));
  assert.equal(over.notify && over.message, '🚶 지금 나가세요 · 7770번이 곧 올 때가 됐어요 (배차 간격 기준)\n수원역.지하상가13번출구');
});

test('decide stops: a waiting bus counts its stops like any other, one only due rings when it should be leaving', () => {
  const near = decide(alert, arr({ more: [{ ...standing, loc: 2, sec: 131 }] }));
  assert.equal(near.notify && near.message, '🚌 7770번이 첫 정류장에서 출발을 기다려요 (떠나면 약 2분 후 도착)\n수원역.지하상가13번출구');
  assert.deepEqual(decide(alert, arr({ more: [standing] })), { notify: false, diff: 0 }); // 4 stops, 3 asked
  const d = decide({ ...alert, threshold: 1 }, arr({ more: [due(150, 2)] }));
  assert.equal(d.notify && d.message, '🚌 7770번이 약 3분 후 올 것 같아요 (배차 간격 기준)\n수원역.지하상가13번출구');
});

test('decide: a catchable bus on the road goes before a waiting one, wherever the row has it', () => {
  const road = decide(walk(6), arr({ locationNo1: 4, predictTimeSec1: 400, plateNo1: 'A', more: [standing] }));
  assert.equal(road.notify && road.plate, 'A');
  const third = decide(walk(6), arr({ locationNo1: 1, predictTimeSec1: 30, plateNo1: 'A', more: [{ loc: 6, sec: 405, seat: 12, plate: 'C' }] }));
  assert.equal(third.notify && third.message, '🚶 지금 나가세요 · 7770번 약 7분 후 도착 (남은좌석 12)\n수원역.지하상가13번출구');
  assert.equal(third.notify && third.plate, 'C');
});

test('decide: "1정거장 전" still rings for a bus 30 to 60 s away (there is no earlier moment), the others pass it over', () => {
  const close = arr({ locationNo1: 1, predictTimeSec1: 40 });
  assert.equal(decide({ ...alert, threshold: 1 }, close).notify, true);
  assert.deepEqual(decide(alert, close), { notify: false, diff: null });
  assert.deepEqual(decide({ ...alert, threshold: 1 }, arr({ locationNo1: 1, predictTimeSec1: 25 })), { notify: false, diff: null });
});

test('decide last: near the first stop the timetable stands in until the flagged bus shows up', () => {
  const last: AlertRow = { ...alert, kind: 'last' };
  assert.deepEqual(decide(last, arr({ lastSec: 1800 })), { notify: false, diff: 10 });
  const d = decide(last, arr({ lastSec: 1260 }));
  assert.deepEqual(d, { notify: true, message: '🌙 7770번 막차가 약 21분 후 올 예정이에요 (시간표 기준)\n수원역.지하상가13번출구', plate: null });
  const seen = decide(last, arr({ locationNo1: 3, predictTimeSec1: 240, last1: true, lastSec: 600 }));
  assert.equal(seen.notify && seen.message, '🌙 7770번 막차가 약 4분 후 와요\n수원역.지하상가13번출구');
  assert.equal(decide(last, arr({ more: [{ ...standing, last: true }] })).notify, true);
});

test('a route that passes my stop twice: the alert reads the row of its own pass', () => { // 201 at 구리여중고: its 16th and 113th stop
  const near = { locationNo1: 2, predictTimeSec1: 200 }, far = { locationNo1: 30, predictTimeSec1: 3000 };
  const rows = (out: Partial<Arrival>, back: Partial<Arrival>) => [arr({ staOrder: 16, ...out }), arr({ staOrder: 113, ...back })];
  const mine = { ...alert, staOrder: 113 };
  assert.equal(decideAny(mine, rows(near, far)).notify, false); // that bus goes the other way
  assert.equal(decideAny(mine, rows(far, near)).notify, true);
  assert.equal(decideAny({ ...alert, staOrder: 114 }, rows(far, near)).notify, true); // GBIS numbers a few routes differently
  assert.equal(decideAny(mine, [arr({ staOrder: 2, ...near })]).notify, true); // one row: that one, whatever its number
  assert.equal(decideAny({ ...alert, routeId: 1, alsoRoutes: [{ routeId: alert.routeId, routeName: '7770', staOrder: 113 }] }, rows(near, far)).notify, false); // a routine's extra route
  assert.equal(needsConfirm([mine], rows(near, far)), false);
  assert.equal(needsConfirm([mine], rows(far, near)), true);
  assert.equal(needsConfirm([{ ...mine, kind: 'last' }], rows(near, far)), false);
});

test('sameBus: a picked bus is its route, and the same way where the route passes the stop twice', () => {
  const row = (staOrder: number, twice?: [number, number]) => arr({ routeId: 116, staOrder, twice }), both: [number, number] = [12, 70];
  assert.equal(sameBus(row(12, both), { routeId: 116, staOrder: 12 }), true);
  assert.equal(sameBus(row(70, both), { routeId: 116, staOrder: 12 }), false); // the way back
  assert.equal(sameBus(row(71, both), { routeId: 116, staOrder: 70 }), true); // GBIS numbers a few routes differently (경기 58-1: 74 for our 73)
  assert.equal(sameBus(row(12, both), { routeId: '116', staOrder: null }), true); // a transfer keeps no order: either way
  assert.equal(sameBus(row(12, both), { routeId: 5, staOrder: 12 }), false);
  assert.equal(sameBus(row(21), { routeId: 116, staOrder: 23 }), true); // one pass
});
