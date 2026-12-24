import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstRun, parseHome, pickScene, readRideBefore, RIDE_BEFORE_KEY, saveRideBefore, sceneMark } from '../lib/prefs.ts';

const base = { picked: null, today: '2026-12-03', routineId: null, homeDist: null, clock: '14:00', weekend: false };

test('pickScene: picked today wins; routine next; 집으로 away from home at night or weekends; else 외출', () => {
  assert.equal(pickScene({ ...base, picked: sceneMark('home', '2026-12-03', 'r1'), routineId: 'r1' }), 'home');
  assert.equal(pickScene({ ...base, picked: sceneMark('out', '2026-12-03', 'r1'), routineId: 'r1' }), 'out');
  assert.equal(pickScene({ ...base, picked: sceneMark('out', '2026-12-02', 'r1'), routineId: 'r1' }), 'commute'); // yesterday's pick is gone
  assert.equal(pickScene({ ...base, picked: sceneMark('out', '2026-12-03', 'r1'), routineId: 'r2' }), 'commute'); // 퇴근 started: ask again
  assert.equal(pickScene({ ...base, picked: sceneMark('home', '2026-12-03', null) }), 'home');
  assert.equal(pickScene({ ...base, homeDist: 5000, clock: '23:10' }), 'home');
  assert.equal(pickScene({ ...base, homeDist: 5000, clock: '01:30' }), 'home');
  assert.equal(pickScene({ ...base, homeDist: 5000, weekend: true }), 'home');
  assert.equal(pickScene({ ...base, homeDist: 5000 }), 'out'); // weekday afternoon
  assert.equal(pickScene({ ...base, homeDist: 800, clock: '23:10' }), 'out'); // near home
  assert.equal(pickScene({ ...base, clock: '23:10' }), 'out'); // no home set
});

test('parseHome: name and coordinates or null', () => {
  assert.deepEqual(parseHome({ name: '우리집', lng: 127, lat: 37.5, x: 1 }), { name: '우리집', lng: 127, lat: 37.5 });
  assert.equal(parseHome({ name: '', lng: 127, lat: 37.5 }), null);
  assert.equal(parseHome({ name: 'a', lng: 'x', lat: 37.5 }), null);
  assert.equal(parseHome(null), null);
});

test('firstRun: 아이폰 홈 화면 앱을 처음 열 때만 알림을 묻는다', () => {
  assert.equal(firstRun(null, true), true);
  assert.equal(firstRun(null, false), false);
  assert.equal(firstRun('1', true), false);
});

test('지하철 탔어요: 당역 until another is picked, then the last pick', () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  assert.equal(readRideBefore(), 0);
  saveRideBefore(3);
  assert.equal(readRideBefore(), 3);
  for (const bad of ['9', '"1"', '{']) { store.set(RIDE_BEFORE_KEY, bad); assert.equal(readRideBefore(), 0); }
  delete (globalThis as any).localStorage;
});
