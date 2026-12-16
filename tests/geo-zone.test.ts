import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTravelZone,
  isAirportLateNight,
  isAirportZone,
  resolveHomeScreen,
  terminalFromZone,
} from '../lib/travel/geo-zone.ts';
import { convertFromKrw, formatKrw, matchAirline } from '../lib/travel/icn-data.ts';
import { _resetTripMemory, patchTripProfile, readHotel, saveHotel } from '../lib/travel/trip-profile.ts';
import { classifyGeoError, devPos, isValidLatLng } from '../lib/geo.ts';

test('detectTravelZone classifies ICN T1, T1 Concourse, T2, T2 AREX, Yeongjongdo, Songdo, Seoul, Abroad, and null', () => {
  assert.equal(detectTravelZone({ lat: 37.4488, lng: 126.4516 }), 'icn_t1'); // T1 Main
  assert.equal(detectTravelZone({ lat: 37.4545, lng: 126.4493 }), 'icn_t1'); // T1 Concourse
  assert.equal(detectTravelZone({ lat: 37.4475, lng: 126.4525 }), 'icn_t1'); // T1 AREX
  assert.equal(detectTravelZone({ lat: 37.4683, lng: 126.4342 }), 'icn_t2'); // T2 Main
  assert.equal(detectTravelZone({ lat: 37.4607, lng: 126.4414 }), 'icn_t2'); // T2 AREX
  assert.equal(detectTravelZone({ lat: 37.493, lng: 126.493 }), 'icn_area'); // Unseo / Yeongjongdo
  assert.equal(detectTravelZone({ lat: 37.382, lng: 126.656 }), 'korea_other'); // Songdo (outside 12 km ICN island radius)
  assert.equal(detectTravelZone({ lat: 37.5608, lng: 126.9857 }), 'korea_other'); // Myeongdong, Seoul
  assert.equal(detectTravelZone({ lat: 35.6762, lng: 139.6503 }), 'abroad'); // Tokyo
  assert.equal(detectTravelZone(null), 'unknown');
  assert.equal(detectTravelZone({ lat: Number.NaN, lng: 126.45 }), 'unknown');
  assert.equal(detectTravelZone({ lat: 999, lng: 999 }), 'unknown');
  assert.equal(detectTravelZone({ lat: -91, lng: 126.45 }), 'unknown');
});

test('resolveHomeScreen respects manual override and falls back to GPS zone', () => {
  assert.equal(resolveHomeScreen('icn_t2', 'auto'), 'airport');
  assert.equal(resolveHomeScreen('icn_t2', 'city'), 'city');
  assert.equal(resolveHomeScreen('korea_other', 'auto'), 'city');
  assert.equal(resolveHomeScreen('korea_other', 'airport'), 'airport');
  assert.equal(resolveHomeScreen('abroad', 'auto'), 'pre');
  assert.equal(resolveHomeScreen('unknown', 'auto'), 'pre');
  assert.equal(isAirportZone('icn_area'), true);
  assert.equal(terminalFromZone('icn_t1'), 'T1');
  assert.equal(terminalFromZone('icn_area', 'T2'), 'T2');
});

test('isAirportLateNight uses KST 22:30 to 04:59 window', () => {
  assert.equal(isAirportLateNight(new Date('2026-12-14T13:29:00Z')), false); // 22:29 KST
  assert.equal(isAirportLateNight(new Date('2026-12-14T13:30:00Z')), true);  // 22:30 KST
  assert.equal(isAirportLateNight(new Date('2026-12-14T15:40:00Z')), true);  // 00:40 KST
  assert.equal(isAirportLateNight(new Date('2026-12-14T19:59:00Z')), true);  // 04:59 KST
  assert.equal(isAirportLateNight(new Date('2026-12-14T20:00:00Z')), false); // 05:00 KST
});

test('matchAirline reflects 2026 Asiana Airlines (OZ) relocation to T2 and avoids false positives', () => {
  const oz = matchAirline('OZ201');
  assert.ok(oz);
  assert.equal(oz.terminal, 'T2');
  assert.equal(oz.note2026, true);
  assert.equal(matchAirline('KE082')?.terminal, 'T2');
  assert.equal(matchAirline('7C1102')?.terminal, 'T1');
  assert.equal(matchAirline('asiana')?.terminal, 'T2');
  assert.equal(matchAirline('British Airways'), null);
  assert.equal(matchAirline('Kenya Airways'), null);
  assert.equal(matchAirline('Air'), null);
  assert.equal(matchAirline('a'), null);
  assert.equal(matchAirline('unknown-xyz'), null);
});

test('formatKrw and convertFromKrw safely clamp NaN, negative, and huge values', () => {
  assert.equal(formatKrw(Number.NaN), '₩0');
  assert.equal(formatKrw(Number.POSITIVE_INFINITY), '₩0');
  assert.equal(formatKrw(-500), '₩0');
  assert.equal(convertFromKrw(Number.NaN, 'USD'), '$0');
  assert.equal(convertFromKrw(1e30, 'USD'), '$724,637,681');
});

test('trip-profile in-memory mirror preserves viewMode, terminalOverride, currency, and hotel when localStorage is unavailable', () => {
  _resetTripMemory();
  const s1 = patchTripProfile({ viewMode: 'airport', currency: 'JPY' });
  assert.equal(s1.viewMode, 'airport');
  assert.equal(s1.currency, 'JPY');
  const s2 = patchTripProfile({ terminalOverride: 'T1' });
  assert.equal(s2.viewMode, 'airport');
  assert.equal(s2.currency, 'JPY');
  assert.equal(s2.terminalOverride, 'T1');
  saveHotel({ name: 'L7 Myeongdong', lat: 37.561, lng: 126.987 });
  assert.equal(readHotel()?.name, 'L7 Myeongdong');
  saveHotel(null);
  assert.equal(readHotel(), null);
  _resetTripMemory();
});

test('isValidLatLng, detectTravelZone(0,0), devPos opt-in, and classifyGeoError handle GPS edge cases safely', () => {
  assert.equal(isValidLatLng({ lat: 37.4683, lng: 126.4342 }), true);
  assert.equal(isValidLatLng({ lat: 0, lng: 0 }), false);
  assert.equal(isValidLatLng({ lat: Number.NaN, lng: 126.4 }), false);
  assert.equal(isValidLatLng({ lat: 95, lng: 126.4 }), false);
  assert.equal(detectTravelZone({ lat: 0, lng: 0 }), 'unknown');

  assert.deepEqual(classifyGeoError(1, true), { state: 'denied', error: 'denied' });
  assert.deepEqual(classifyGeoError(2, true), { state: 'prompt', error: 'unavailable' });
  assert.deepEqual(classifyGeoError(3, true), { state: 'prompt', error: 'timeout' });
  assert.deepEqual(classifyGeoError(1, false), { state: 'unsupported', error: 'insecure' });

  const prevEnv = process.env.NODE_ENV;
  const prevLat = process.env.NEXT_PUBLIC_DEV_LAT;
  const prevLng = process.env.NEXT_PUBLIC_DEV_LNG;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    process.env.NEXT_PUBLIC_DEV_LAT = '37.56098';
    process.env.NEXT_PUBLIC_DEV_LNG = '126.98632';
    // Must NOT hijack real GPS without explicit ?devpos=1
    assert.equal(devPos(''), null);
    assert.equal(devPos('?sim=icn_t2_day'), null);
    assert.deepEqual(devPos('?devpos=1'), { lat: 37.56098, lng: 126.98632 });
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    if (prevLat === undefined) delete process.env.NEXT_PUBLIC_DEV_LAT; else process.env.NEXT_PUBLIC_DEV_LAT = prevLat;
    if (prevLng === undefined) delete process.env.NEXT_PUBLIC_DEV_LNG; else process.env.NEXT_PUBLIC_DEV_LNG = prevLng;
  }
});
