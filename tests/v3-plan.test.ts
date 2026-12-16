import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AIRPORT_AREAS,
  AIRPORT_AREA_IDS,
  FOOD_PICKS,
  LOCAL_COLLECTIONS,
  TAX_REFUND_SINGLE_CAP_KRW,
  calculateEsimPick,
  calculateTransitPick,
  clampStayDays,
  computeLastTrainCountdown,
  estimateTaxRefund,
  evaluateOpenStatus,
  filterAndSortFoodPicks,
  isAirportArea,
  paginateItems,
  picksForCollection,
} from '../lib/travel/v3-plan.ts';
import {
  TRIP_PROFILE_KEY,
  _resetTripMemory,
  patchTripProfile,
  readHotel,
  readTripProfile,
  saveHotel,
} from '../lib/travel/trip-profile.ts';
import { HOME_KEY } from '../lib/prefs.ts';
import { LANGS, t } from '../lib/i18n/index.ts';
import v3Dict from '../lib/i18n/dict/v3.ts';

function makeMockStorage() {
  const store = new Map<string, string>();
  let failSet = false;
  return {
    setFailSet(v: boolean) { failSet = v; },
    getItem(k: string) { return store.has(k) ? store.get(k)! : null; },
    setItem(k: string, v: string) {
      if (failSet) throw new Error('QuotaExceededError');
      store.set(k, String(v));
    },
    removeItem(k: string) { store.delete(k); },
    clear() { store.clear(); },
  };
}

test('AIRPORT_AREAS recommends AREX All-Stop direct for Hongdae and limousine for Gangnam', () => {
  assert.equal(AIRPORT_AREA_IDS.length, 5);
  assert.equal(AIRPORT_AREAS.hongdae.recommendedTab, 'allstop');
  assert.equal(AIRPORT_AREAS.hongdae.arexAllStopDirect, true);
  assert.equal(AIRPORT_AREAS.gangnam.recommendedTab, 'bus');
  assert.equal(AIRPORT_AREAS.myeongdong.recommendedTab, 'bus');
  assert.equal(AIRPORT_AREAS.seoul.recommendedTab, 'express');
  assert.equal(isAirportArea('__proto__'), false);
  assert.equal(isAirportArea('constructor'), false);
  assert.equal(isAirportArea(null), false);
});

test('calculateTransitPick recommends B1 T-money + Climate Card 3-day for 4-day Seoul-focused trip', () => {
  const res = calculateTransitPick({ days: 4, intensity: 'seoul', os: 'ios', visaOnly: true, terminal: 'T2' });
  assert.equal(res.kind, 'tmoney_climate');
  assert.equal(res.climateDays, 3);
  assert.equal(res.totalKrw, 25000);
  assert.equal(res.perDayKrw, 6250);
  assert.equal(res.freeReturnArex, true);
  assert.equal(res.visaWarning, true);
  assert.ok(res.savedKrw > 0);
});

test('calculateTransitPick switches to nationwide T-money when traveling outside Seoul', () => {
  const res = calculateTransitPick({ days: 5, intensity: 'nationwide', os: 'android', visaOnly: false, terminal: 'T1' });
  assert.equal(res.kind, 'tmoney_nationwide');
  assert.equal(res.climateDays, null);
  assert.equal(res.freeReturnArex, false);
});

test('calculateTransitPick handles iPhone Apple Pay for light 2-day non-Visa trip and clamps extreme day inputs', () => {
  const res = calculateTransitPick({ days: 2, intensity: 'light', os: 'ios', visaOnly: false });
  assert.equal(res.kind, 'apple_pay_tmoney');
  assert.equal(clampStayDays(0), 1);
  assert.equal(clampStayDays(-99), 1);
  assert.equal(clampStayDays(999), 30);
  assert.equal(clampStayDays(Number.NaN), 4);
});

test('calculateEsimPick computes realistic data needs and per-day USD pricing', () => {
  const normal4 = calculateEsimPick(4, 'normal');
  assert.equal(normal4.neededGb, 4);
  assert.equal(normal4.planDays, 5);
  assert.ok(normal4.priceUsd > 0 && normal4.perDayUsd > 0);

  const heavy7 = calculateEsimPick(7, 'heavy');
  assert.equal(heavy7.planGb, 'unlimited');
  assert.equal(heavy7.neededGb, 14);
});

test('estimateTaxRefund enforces ₩15,000 threshold, handles bad inputs, and caps per-receipt TRS refund at ₩1,000,000', () => {
  const low = estimateTaxRefund(10000);
  assert.equal(low.eligible, false);
  assert.equal(low.refundKrw, 0);
  assert.equal(low.shortfallKrw, 5000);
  assert.equal(low.capped, false);

  const ok = estimateTaxRefund(50000);
  assert.equal(ok.eligible, true);
  assert.equal(ok.refundKrw, 3000);
  assert.equal(ok.netKrw, 47000);
  assert.equal(ok.capped, false);

  const badNeg = estimateTaxRefund(-50000);
  assert.equal(badNeg.eligible, false);
  assert.equal(badNeg.grossKrw, 0);

  const badNaN = estimateTaxRefund(Number.NaN);
  assert.equal(badNaN.eligible, false);
  assert.equal(badNaN.grossKrw, 0);

  const huge = estimateTaxRefund(10_000_000);
  assert.equal(huge.eligible, true);
  assert.equal(huge.capped, true);
  assert.equal(huge.refundKrw, TAX_REFUND_SINGLE_CAP_KRW * 0.07);
  assert.equal(huge.netKrw, 10_000_000 - huge.refundKrw);
});

test('LOCAL_COLLECTIONS splits all 75 Supabase DB food picks (Hannam 55+10, Itaewon/Sinsa 10) with real photos', () => {
  const hd = picksForCollection('hannam-dining');
  const hc = picksForCollection('hannam-cafe');
  const is = picksForCollection('itaewon-sinsa');
  assert.equal(hd.length, 55);
  assert.equal(hc.length, 10);
  assert.equal(is.length, 10);
  assert.equal(LOCAL_COLLECTIONS.length, 3);
  const all = [...hd, ...hc, ...is];
  const allIds = new Set(all.map(p => p.id));
  assert.equal(allIds.size, 75);
  for (const p of all) {
    assert.ok(p.lat > 37.4 && p.lat < 37.65 && p.lng > 126.9 && p.lng < 127.15, p.id);
    assert.ok(Array.isArray(p.images) && p.images.length === 5, `expected 5 photos for ${p.id}`);
    assert.ok(Array.isArray(p.menuItems) && p.menuItems.length > 0, `expected structured menus for ${p.id}`);
    assert.ok(Array.isArray(p.hoursSchedule) && p.hoursSchedule.length > 0, `expected hoursSchedule for ${p.id}`);
  }
  for (const col of LOCAL_COLLECTIONS) {
    assert.ok(col.coverImages[0].startsWith('https://'), `missing cover image for ${col.id}`);
  }
});

test('evaluateOpenStatus detects open, break time, closed day, and overnight spillover in KST', () => {
  const sched = [
    { dow: 4, start: '11:30', end: '22:00', breaks: [['15:00', '17:00']] as [string, string][], lastOrder: '21:00', closed: false },
    { dow: 5, start: '17:00', end: '02:00', breaks: [] as [string, string][], lastOrder: '01:00', closed: false },
    { dow: 0, start: null, end: null, breaks: [] as [string, string][], lastOrder: null, closed: true },
  ];
  // Thu 2026-12-17 13:00 KST (= 04:00 UTC) -> open
  assert.equal(evaluateOpenStatus(sched, new Date('2026-12-17T04:00:00Z')).state, 'open');
  // Thu 2026-12-17 15:30 KST (= 06:30 UTC) -> break
  const brk = evaluateOpenStatus(sched, new Date('2026-12-17T06:30:00Z'));
  assert.equal(brk.state, 'break');
  assert.equal(brk.nextOpen, '17:00');
  // Sat 2026-12-19 01:15 KST (= Fri 16:15 UTC) -> still open from Fri 17:00-02:00 overnight shift!
  assert.equal(evaluateOpenStatus(sched, new Date('2026-12-18T16:15:00Z')).state, 'open');
  // Sun 2026-12-20 14:00 KST (= 05:00 UTC) -> closed today
  const sun = evaluateOpenStatus(sched, new Date('2026-12-20T05:00:00Z'));
  assert.equal(sun.state, 'closed');
  assert.equal(sun.closedToday, true);
});

test('filterAndSortFoodPicks and paginateItems slice Hannam-dong cleanly with sort & search', () => {
  const hannam = filterAndSortFoodPicks(FOOD_PICKS, { area: 'hannam', sort: 'rating' });
  assert.equal(hannam.length, 65);
  assert.ok(hannam[0].rating >= hannam[1].rating);

  const byWalk = filterAndSortFoodPicks(FOOD_PICKS, { area: 'hannam', sort: 'walk' });
  assert.ok((byWalk[0].walkMin ?? 99) <= (byWalk[1].walkMin ?? 99));

  const cafes = filterAndSortFoodPicks(FOOD_PICKS, { area: 'hannam', cuisine: 'cafe' });
  assert.equal(cafes.length, 10);

  const search = filterAndSortFoodPicks(FOOD_PICKS, { query: 'Passion 5' });
  assert.equal(search.length, 1);

  const p1 = paginateItems(hannam, 1, 8);
  assert.equal(p1.items.length, 8);
  assert.equal(p1.totalPages, 9);
  assert.equal(p1.startIdx, 0);
  assert.equal(p1.endIdx, 8);

  const pLast = paginateItems(hannam, 999, 8);
  assert.equal(pLast.page, 9);
  assert.equal(pLast.items.length, 1);
});

test('computeLastTrainCountdown handles KST evening, daytime, post-01:00 cutoffs, and malformed inputs', () => {
  // 22:24 KST = 13:24 UTC -> 74 min left until 23:38 KST (urgent)
  const eve = computeLastTrainCountdown(new Date('2026-12-17T13:24:00Z'), '23:38');
  assert.equal(eve.state, 'urgent');
  assert.equal(eve.minsLeft, 74);

  // 14:00 KST = 05:00 UTC -> ok
  const day = computeLastTrainCountdown(new Date('2026-12-17T05:00:00Z'), '23:38');
  assert.equal(day.state, 'ok');
  assert.ok(day.minsLeft > 500);

  // 02:15 KST = 17:15 UTC prev day -> ended
  const late = computeLastTrainCountdown(new Date('2026-12-16T17:15:00Z'), '23:38');
  assert.equal(late.state, 'ended');

  // 01:05 KST = 16:05 UTC prev day with 01:15 cutoff -> 10 min left (urgent, not prematurely ended!)
  const postMidnight = computeLastTrainCountdown(new Date('2026-12-16T16:05:00Z'), '01:15');
  assert.equal(postMidnight.state, 'urgent');
  assert.equal(postMidnight.minsLeft, 10);

  // 04:30 KST = 19:30 UTC prev day -> ended (between last & first train)
  const preFirst = computeLastTrainCountdown(new Date('2026-12-16T19:30:00Z'), '23:38');
  assert.equal(preFirst.state, 'ended');

  // Malformed cutoff & NaN Date must never return NaN minsLeft
  const badCut = computeLastTrainCountdown(new Date('2026-12-17T13:24:00Z'), '99:99');
  assert.equal(badCut.cutoffHHMM, '23:38');
  assert.equal(badCut.minsLeft, 74);

  const badDate = computeLastTrainCountdown(new Date(Number.NaN), '23:38');
  assert.equal(Number.isFinite(badDate.minsLeft), true);
});

test('trip-profile sanitizes malformed storage, honors deleted hotel, and avoids QuotaExceededError rollback', () => {
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mock = makeMockStorage();
  (globalThis as { localStorage?: unknown }).localStorage = mock;

  try {
    _resetTripMemory();
    mock.setItem(
      TRIP_PROFILE_KEY,
      '{"checklist":{"__proto__":{"p":1},"wifi":"false","sim":true,"extra":true},"tripDay":2.7,"stayDays":-5,"targetArea":"__proto__"}',
    );
    const prof = readTripProfile();
    assert.equal(prof.tripDay, 3);
    assert.equal(prof.stayDays, 1);
    assert.equal(prof.targetArea, 'hongdae');
    assert.equal(prof.checklist.wifi, true); // non-boolean "false" rejected -> keeps default true
    assert.equal(prof.checklist.sim, true);
    assert.equal(Object.hasOwn(prof.checklist, '__proto__'), false);
    assert.equal(Object.hasOwn(prof.checklist, 'extra'), false);

    // H4.2: QuotaExceededError must NOT roll back newer in-memory patch to stale storage
    mock.setItem(TRIP_PROFILE_KEY, JSON.stringify({ stayDays: 4, targetArea: 'hongdae' }));
    _resetTripMemory();
    assert.equal(readTripProfile().stayDays, 4);
    mock.setFailSet(true);
    patchTripProfile({ stayDays: 9, targetArea: 'myeongdong' });
    const afterQuota = readTripProfile();
    assert.equal(afterQuota.stayDays, 9);
    assert.equal(afterQuota.targetArea, 'myeongdong');
    mock.setFailSet(false);

    // H4.1: Deleted hotel in localStorage must NOT resurrect from in-memory mirror
    _resetTripMemory();
    saveHotel({ name: 'Hotel A', lng: 126.98, lat: 37.56, addr: 'Seoul' });
    assert.equal(readHotel()?.name, 'Hotel A');
    mock.removeItem(HOME_KEY);
    assert.equal(readHotel(), null);
  } finally {
    _resetTripMemory();
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('v3 dictionary provides complete 5-language translations with identical placeholders', () => {
  const koKeys = Object.keys(v3Dict.ko) as (keyof typeof v3Dict.ko)[];
  assert.ok(koKeys.length > 80);
  const placeholdersOf = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
  for (const key of koKeys) {
    const expectedPh = placeholdersOf(v3Dict.ko[key]);
    for (const lang of LANGS) {
      const val = t(lang, key);
      assert.ok(val && val !== key, `Missing ${lang} translation for ${key}`);
      assert.deepEqual(placeholdersOf(val), expectedPh, `Placeholder mismatch in ${lang} for ${key}`);
    }
  }
});
