import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertCounts, busNames, countsText, legWhat, legWhere } from '../lib/alerts-summary.ts';
import type { SetLeg } from '../lib/routine-set.ts';
import { tFor } from '../lib/i18n/index.ts';

const ko = tFor('ko');

const leg = (over: Partial<SetLeg> = {}): SetLeg => ({
  id: '1', setNo: 1, leg: 'go', label: '출근', skipHolidays: false, kind: 'bus', target: 'seoul:1', pausedOn: null, walkMin: 5,
  region: 'seoul', stationId: '1', stationName: '염창역.서울도시가스', routeId: '100', routeName: '6716', staOrder: 12, lineId: null, updn: null, heading: null, transfer: null,
  days: 127, startTime: '08:00', endTime: '09:00', ...over,
});
const go = leg(), back = leg({ id: '2', leg: 'back', label: '퇴근', startTime: '18:00', endTime: '19:30', routeName: '146' });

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

test('legWhat: 추가 노선 있으면 "버스 143번 외 2"', () => {
  const also = [{ routeId: 1, routeName: '6512', staOrder: 3 }, { routeId: 2, routeName: '6515', staOrder: 4 }];
  assert.equal(legWhat({ ...go, routeName: '143', alsoRoutes: also }, ko), '버스 143번 외 2');
  assert.equal(busNames('143', [], ko), '143번');
  assert.equal(busNames('143', null, ko), '143번');
});
