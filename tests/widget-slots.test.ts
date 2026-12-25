import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetSlots, widgetFavorites } from '../lib/widget-slots.ts';
import type { Routine } from '../lib/routine.ts';
import type { AlertItem, SubwayAlertItem } from '../lib/alerts-client.ts';
import type { Favorite } from '../lib/favorites.ts';
import type { SubwayFav } from '../lib/subway-favorites.ts';

// 2026-11-25 is a Wednesday (not a holiday); 07:30 KST = 22:30 UTC the day before.
const at = (hhmm: string) => new Date(`2026-11-25T${hhmm}:00+09:00`);
const fav: Favorite = { region: 'gg', id: '206000001', name: '찬우물', mobile_no: null, lng: 0, lat: 0, walkMin: 5 };
const sfav: SubwayFav = { name: '사당', lines: ['1004'], realtime: true, lng: 0, lat: 0 };
const routine = (o: Partial<Routine> = {}): Routine => ({ id: '1', label: '출근', days: 31, startTime: '07:50', endTime: '08:20', skipHolidays: false,
  kind: 'bus', target: 'gg:206000001', routeId: '200000012', ...o });
const alert = (o: Partial<AlertItem> = {}): AlertItem => ({ id: '1', region: 'gg', station_id: '206000001', station_name: '찬우물', route_id: '200000012', route_name: '11-5', sta_order: 5,
  threshold: 3, days: 31, start_time: '07:00:00', end_time: '09:00:00', active: true, last_notified_on: null, once_on: null,
  lead_min: null, min_seats: null, skip_holidays: false, kind: 'arrival', ...o });
const subAlert = (o: Partial<SubwayAlertItem> = {}): SubwayAlertItem => ({ id: '2', name: '사당', line_id: '1004', updn: '상행', heading: '서울역', kind: 'arrival', threshold: 2,
  lead_min: null, days: 31, start_time: '08:00', end_time: '09:00', active: true, last_notified_on: null, skip_holidays: false, express_only: false, ...o });

test('commute routine 07:50-08:20 becomes the first slot', () => {
  const { slots } = widgetSlots({ bus: [fav], subway: [] }, [], [], [routine()], at('07:30'));
  assert.deepEqual(slots, [{ from: '07:50', to: '08:20', places: [{ key: 'b:gg:206000001:200000012:5', b: 'gg:206000001:200000012:5', label: '찬우물' }] }]);
});

test('finished windows, other weekdays, paused and routine-owned alerts are left out; earlier start first', () => {
  const r = [routine({ startTime: '06:00', endTime: '07:00' }), routine({ id: '2', days: 64 }), routine({ id: '3', pausedOn: '2026-11-25' })];
  const { slots } = widgetSlots({ bus: [fav], subway: [] }, [alert({ routine: true }), alert({ start_time: '07:40:00', end_time: '08:00:00' })], [subAlert()], r, at('07:30'));
  assert.deepEqual(slots.map(s => [s.from, s.to]), [['07:40', '08:00'], ['08:00', '09:00']]);
});

test('same window lists two places, at most 2', () => {
  const { slots } = widgetSlots({ bus: [fav], subway: [sfav] }, [], [], [routine(), routine({ id: '2', kind: 'subway', target: '사당', lineId: '1004', updn: '상행', routeId: null }),
    routine({ id: '3', kind: 'subway', target: '강남', lineId: '2', updn: '내선', routeId: null })], at('07:30'));
  assert.equal(slots.length, 1);
  assert.deepEqual(slots[0].places.map(p => p.s ?? p.b), ['gg:206000001:200000012:5', '사당:1004:상행:']);
});

test('no alerts: no slots, fallback = first bus + first station favorite', () => {
  const r = widgetSlots({ bus: [{ ...fav, pinned: 200000012 }], subway: [] }, [], [subAlert({ kind: 'last' }), subAlert({ active: false })], [], at('07:30'));
  assert.deepEqual(r.slots, []);
  assert.deepEqual(r.fallback.map(p => p.b ?? p.s), ['gg:206000001::5:200000012']);
  assert.deepEqual(widgetSlots({ bus: [], subway: [sfav] }, [], [subAlert({ active: false })], [], at('07:30')).fallback.map(p => p.s), ['사당:1004:상행:']);
});

test('every favorite is listed; route / line / direction empty when not known', () => {
  assert.deepEqual(widgetFavorites({ bus: [fav, { ...fav, id: '206000002', name: '집', pinned: 9 }], subway: [sfav] }, [], []).map(p => p.b ?? p.s),
    ['gg:206000001::5', 'gg:206000002::5:9', '사당:::']);
  assert.deepEqual(widgetFavorites({ bus: [fav], subway: [sfav] }, [alert()], [subAlert()]).map(p => p.b ?? p.s), ['gg:206000001:200000012:5', '사당:1004:상행:']);
});

test('fallback = first bus + first station favorite even with no route or alert', () => {
  assert.deepEqual(widgetSlots({ bus: [fav], subway: [sfav] }, [], [], [], at('07:30')).fallback.map(p => p.b ?? p.s), ['gg:206000001::5', '사당:::']);
});
