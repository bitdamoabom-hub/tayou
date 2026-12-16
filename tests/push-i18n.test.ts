// 푸시·알림함·API 오류 문구가 사용자 언어로 나오는지 (Korean stays as the other tests pin it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, type AlertRow, type Arrival } from '../lib/alert-logic.ts';
import { decideSubwayLast, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';
import { busRideMessage, type BusRideRow } from '../lib/bus-ride.ts';
import { transferText, type Transfer } from '../lib/routine-transfer.ts';
import { titleOf } from '../lib/notifications.ts';
import { alertLimitError } from '../lib/plan.ts';
import { parseAlertInput } from '../lib/alert-input.ts';
import { errText, langOf } from '../lib/i18n/server.ts';

const alert: AlertRow = {
  id: 1, routeId: 200000120, routeName: '7770', stationName: '수원역.지하상가13번출구',
  threshold: 3, days: 31, startTime: '07:30:00', endTime: '08:30:00', active: true, lastNotifiedOn: null,
};
const arr = (o: Partial<Arrival>): Arrival => ({
  routeId: 200000120, routeName: '7770', routeDestName: '사당역', staOrder: 5,
  locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, ...o,
});
const msg = (d: { notify: boolean; message?: string }) => (d.notify ? d.message : null);
const STOP = '\n수원역.지하상가13번출구'; // stop names have no translations

test('bus alert push in the owner language, "1 stop" singular in English', () => {
  const en = { ...alert, lang: 'en' as const };
  assert.equal(msg(decide(en, arr({ locationNo1: 3, predictTimeSec1: 300 }))), '🚌 Bus 7770 is 3 stops away (in about 5 min)' + STOP);
  assert.equal(msg(decide(en, arr({ locationNo1: 1, predictTimeSec1: 120, remainSeatCnt1: 1 }))), '🚌 Bus 7770 is 1 stop away (in about 2 min · 1 seat left)' + STOP);
  assert.equal(msg(decide({ ...en, leadMin: 5 }, arr({ locationNo1: 4, predictTimeSec1: 320 }))), '🚶 Leave now · Bus 7770 arrives in about 5 min' + STOP);
  assert.equal(msg(decide({ ...en, kind: 'last' }, arr({ locationNo1: 9, predictTimeSec1: 900, last1: true }))), '🌙 The last Bus 7770 comes in about 15 min' + STOP);
  assert.equal(msg(decide({ ...alert, lang: 'zh' }, arr({ locationNo1: 3, predictTimeSec1: 300 }))), '🚌 7770路还有3站 (约5分钟后)' + STOP);
  assert.equal(msg(decide({ ...alert, lang: 'ja' }, arr({ locationNo1: 3, predictTimeSec1: 300 }))), '🚌 7770番があと3停留所です (約5分後)' + STOP);
});

const last = (o: Partial<SubwayAlertRow> = {}): SubwayAlertRow => ({
  id: 1, name: '강남', lineId: '1002', updn: '내선', heading: '역삼', kind: 'last', threshold: null, leadMin: null,
  days: 127, startTime: null, endTime: null, active: true, lastNotifiedOn: null, skipHolidays: true, expressOnly: false, ...o,
});
test('subway last train push names the line, stations and direction in the owner language', () => {
  assert.equal(msg(decideSubwayLast(last({ lang: 'en' }), { time: '23:52:00', dest: '성수' }, '23:31:00')),
    '🌙 The last Line 2 train leaves in 21 min · 23:52 to Seongsu\nGangnam · toward Yeoksam');
  assert.equal(msg(decideSubwayLast(last({ lang: 'zh' }), { time: '23:52:00', dest: '성수' }, '23:31:00')),
    '🌙 2号线末班车21分钟后发车 · 23:52 开往圣水\n江南 · 驿三方向');
});

test('get-off and transfer lines in English', () => {
  const row: BusRideRow = { routeName: '721', plate: 'B2', destSeq: 15, destName: '광화문', before: 1, seenAt: 0, expiresAt: 1e13 };
  const bus = (seq: number) => ({ plate: 'B2', seq, at: false, seats: null, crowd: null, low: false });
  assert.equal(busRideMessage(row, bus(14), 'en'), '🚌 Get off at the next stop, 광화문 · 721');
  assert.equal(busRideMessage(row, bus(13), 'en'), '🚌 Get off at 광화문 in 2 stops · 721');
  assert.equal(busRideMessage(row, bus(16), 'en'), '🚌 You may have passed 광화문 · Please check where you are');
  const t = { off: { name: '당산', seq: null, lng: 126.9, lat: 37.5 }, walk: 4,
    next: { kind: 'subway', name: '당산', lineId: '1002', updn: '외선', heading: '영등포구청' } } as Transfer;
  assert.equal(transferText(t, [120, 480, 900], 420, Date.parse('2026-11-24T08:00:00+09:00'), 'en'),
    '🔁 Transfer: Dangsan Line 2 toward Yeongdeungpo-gu Office · 4 min walk\nTake the 08:08 one (in 8 min) · if you miss it, 08:15');
});

test('inbox titles in the owner language', () => {
  assert.equal(titleOf('bus', 'arrival', false, '146번', 'en'), 'Bus 146 · Arrival');
  assert.equal(titleOf('subway', 'last', false, '4호선', 'en'), 'Line 4 · Last train');
  assert.equal(titleOf('bus', 'last', false, '146번', 'en'), 'Bus 146 · Last bus');
  assert.equal(titleOf('bus', 'arrival', true, '6716번', 'ja'), '通勤 · 6716番');
  assert.equal(titleOf('subway', 'ride', false, '2호선', 'zh'), '下车提醒 · 2号线');
  assert.equal(titleOf('subway', 'notice', false, '1호선·2호선', 'en'), 'Line 1·Line 2 service notice');
});

test('API errors in the request language (cookie first)', () => {
  assert.equal(alertLimitError('free', 'regular', 1, 'en'), 'You can turn on 1 regular alert (bus and subway together).');
  assert.equal(alertLimitError('free', 'last', 1, 'ja'), '終電・最終バスの通知は1件までオンにできます。');
  assert.deepEqual(parseAlertInput({}, 'en'), { ok: false, error: 'Invalid request.' });
  const req = (cookie: string | null) => new Request('https://x/api', { headers: cookie ? { cookie } : {} });
  assert.equal(langOf(req('a=1; lang=ja')), 'ja');
  assert.equal(langOf(req('lang=tw')), 'tw');
  assert.equal(langOf(req(null)), 'en');
  assert.equal(errText(req('lang=en'), 'err.favMax', { n: 4 }), 'You can have up to 4 favorites.');
  assert.equal(errText(req('lang=ko'), 'err.favMax', { n: 4 }), '즐겨찾기는 4개까지예요.');
  assert.equal(errText(req(null), 'err.favMax', { n: 4 }), 'You can have up to 4 favorites.');
});

test('screen labels: line badges, short station names, routine labels', async () => {
  const { lineMark, stationShort } = await import('../lib/station-names.ts');
  const { routineLabel } = await import('../lib/routine.ts');
  const { tFor } = await import('../lib/i18n/index.ts');
  assert.equal(lineMark('2호선', 'en'), '2');
  assert.equal(lineMark('공항철도', 'ko'), '공항철도');
  assert.equal(lineMark('공항철도', 'en'), 'AR');
  assert.equal(stationShort('공릉', 'en'), 'Gongneung');
  assert.equal(stationShort('공릉', 'ko'), '공릉');
  assert.equal(routineLabel('출근', tFor('en')), tFor('en')('alerts.routine.go'));
  assert.equal(routineLabel('내 루틴', tFor('en')), '내 루틴');
});

test('city area names: stations translated, other places kept', async () => {
  const { areaName } = await import('../lib/station-names.ts');
  assert.equal(areaName('강남역', 'en'), 'Gangnam');
  assert.equal(areaName('서울역', 'en'), 'Seoul Station');
  assert.equal(areaName('광화문광장', 'en'), '광화문광장');
  assert.equal(areaName('강남역', 'ko'), '강남역');
});
