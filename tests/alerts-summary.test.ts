import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertCounts, busNames, countsText, legWhat, legWhere, routineCard } from '../lib/alerts-summary.ts';
import type { SetLeg } from '../lib/routine-set.ts';
import { tFor } from '../lib/i18n/index.ts';

const ko = tFor('ko');

const leg = (over: Partial<SetLeg> = {}): SetLeg => ({
  id: '1', setNo: 1, leg: 'go', label: '출근', skipHolidays: false, kind: 'bus', target: 'seoul:1', pausedOn: null, walkMin: 5,
  region: 'seoul', stationId: '1', stationName: '염창역.서울도시가스', routeId: '100', routeName: '6716', staOrder: 12, lineId: null, updn: null, heading: null, transfer: null,
  days: 127, startTime: '08:00', endTime: '09:00', ...over,
});
const go = leg(), back = leg({ id: '2', leg: 'back', label: '퇴근', startTime: '18:00', endTime: '19:30', routeName: '146' });
const kst = (s: string) => new Date(`${s}+09:00`);

test('counts: 출퇴근 alerts are not counted again as bus or subway', () => {
  const c = alertCounts([{ active: true }, { active: true, routine: true }, { active: false }], [{ active: true }], [go, back]);
  assert.deepEqual(c, { bus: 1, subway: 1, routine: 2 });
  assert.equal(countsText(c), '버스 1 · 지하철 1 · 출퇴근 2');
  assert.equal(countsText({ bus: 0, subway: 0, routine: 0 }), null);
});

test('legWhat / legWhere for bus and subway legs', () => {
  assert.equal(legWhat(go, ko), '버스 6716번');
  assert.equal(legWhere(go, ko), '염창역.서울도시가스');
  const sub = leg({ kind: 'subway', target: '사당', lineId: '1004', heading: '총신대입구', routeName: null });
  assert.equal(legWhat(sub, ko), '지하철 4호선');
  assert.equal(legWhere(sub, ko), '사당역 · 총신대입구 방면');
});

test('routineCard: the leg running now, else the next one (today, tomorrow), with its set in 출근·퇴근 order', () => {
  const now = routineCard([back, go], kst('2026-11-20T08:30:00'), ko)!;
  assert.deepEqual([now.state, now.leg.id, now.when, now.legs.map(l => l.leg)], ['now', '1', '09:00까지', ['go', 'back']]);
  const evening = routineCard([go, back], kst('2026-11-20T12:00:00'), ko)!;
  assert.deepEqual([evening.state, evening.leg.id, evening.when], ['next', '2', '오늘 18:00']);
  const night = routineCard([go, back], kst('2026-11-20T22:00:00'), ko)!;
  assert.deepEqual([night.leg.id, night.when], ['1', '내일 08:00']);
  assert.equal(routineCard([], new Date(), ko), null);
});

test('todayTimeline: alert windows grouped by start, legs, today\'s received alerts, in time order', async () => {
  const { todayTimeline } = await import('../lib/alerts-summary.ts');
  const now = kst('2026-11-20T08:00:00'); // Friday
  const bus = [
    { active: true, days: 127, start_time: '07:30', skip_holidays: false, route_name: '6716', station_name: '염창역' },
    { active: true, days: 127, start_time: '09:30', skip_holidays: false, route_name: '146', station_name: '강남역' },
    { active: false, days: 127, start_time: '07:30', skip_holidays: false, route_name: 'off', station_name: '' },
    { active: true, routine: true, days: 127, start_time: '07:30', skip_holidays: false, route_name: 'routine', station_name: '' },
    { active: true, days: 96, start_time: '07:30', skip_holidays: false, route_name: 'weekend', station_name: '' },
  ];
  const subway = [{ active: true, days: 31, start_time: '07:30:00', skip_holidays: true, name: '염창', line_id: '1009' }];
  const got = [
    { sentAt: '2026-11-19T22:56:00Z', title: '버스 6716번 도착 안내', body: '곧 3정거장 전', cat: 'bus' as const },
    { sentAt: '2026-11-18T22:56:00Z', title: '어제', body: '', cat: 'bus' as const },
  ];
  const tl = todayTimeline({ bus, subway, legs: [back], got, now, holiday: false }, ko);
  assert.deepEqual(tl.map(i => [i.time, i.state, i.title, i.sub]), [
    ['07:30', 'past', '6716번 · 9호선 염창', '알림 시작'],
    ['07:56', 'got', '버스 6716번 도착 안내', '곧 3정거장 전'],
    ['09:30', 'later', '146번', '알림 시작'],
    ['18:00', 'later', '퇴근 루틴', '버스 146번 · 나갈 때 알려 드려요'],
  ]);
  // a leg that changes on the way says where and to what
  const xfer = { off: { name: '당산', seq: null, lng: 126.9, lat: 37.5 }, walk: 4, next: { kind: 'subway' as const, name: '당산', lineId: '1002', updn: '외선', heading: '합정' } };
  assert.equal(todayTimeline({ bus: [], subway: [], legs: [{ ...back, transfer: xfer }], got: [], now, holiday: false }, ko)[0].sub, '버스 146번 → 당산 환승 2호선 · 나갈 때 알려 드려요');
  // a holiday: skip_holidays windows rest
  assert.deepEqual(todayTimeline({ bus: [], subway, legs: [], got: [], now, holiday: true }, ko), []);
});

test('legWhat: 추가 노선 있으면 "버스 143번 외 2"', () => {
  const also = [{ routeId: 1, routeName: '6512', staOrder: 3 }, { routeId: 2, routeName: '6515', staOrder: 4 }];
  assert.equal(legWhat({ ...go, routeName: '143', alsoRoutes: also }, ko), '버스 143번 외 2');
  assert.equal(busNames('143', [], ko), '143번');
  assert.equal(busNames('143', null, ko), '143번');
});

test('headline: watched now, else next today, else the next leg', async () => {
  const { headline } = await import('../lib/alerts-summary.ts');
  const later = { time: '18:00', state: 'later' as const, cat: 'bus' as const, title: '146번', sub: '알림 시작' };
  const past = { ...later, time: '07:30', state: 'past' as const };
  const card = routineCard([go, back], kst('2026-11-20T22:00:00'), ko);
  assert.equal(headline({ watching: ['777번'], today: [later], card }, ko)?.title, '777번');
  assert.equal(headline({ watching: [], today: [past, later], card }, ko)?.when, '18:00');
  assert.equal(headline({ watching: [], today: [past], card }, ko)?.when, card!.when);
  assert.equal(headline({ watching: [], today: [past], card: null }, ko), null);
});
