import test from 'node:test';
import assert from 'node:assert/strict';
import { sunTimes, sceneAt, skyWeather, greeting } from '../lib/sky-scene.ts';
import { tFor } from '../lib/i18n/index.ts';

const ko = tFor('ko');

const kst = (s: string) => new Date(`${s}+09:00`);
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const near = (got: number, want: string, tol = 6) => {
  const [h, m] = want.split(':').map(Number);
  assert.ok(Math.abs(got - (h * 60 + m)) <= tol, `${hm(got)} vs ${want}`);
};

test('sunTimes: Seoul sunrise and sunset in KST minutes (KASI almanac, ±6 min)', () => {
  const nov = sunTimes(kst('2026-11-18T12:00:00'));
  near(nov.rise, '07:13'); near(nov.set, '17:17');
  const jun = sunTimes(kst('2026-06-21T12:00:00'));
  near(jun.rise, '05:11'); near(jun.set, '19:57');
});

test('sceneAt: dawn around sunrise, day, dusk around sunset, then night (KST, not UTC)', () => {
  assert.equal(sceneAt(kst('2026-11-18T06:52:00')), 'dawn');
  assert.equal(sceneAt(kst('2026-11-18T13:20:00')), 'day');
  assert.equal(sceneAt(kst('2026-11-18T17:05:00')), 'dusk');
  assert.equal(sceneAt(kst('2026-11-18T18:00:00')), 'night');
  assert.equal(sceneAt(kst('2026-11-18T02:00:00')), 'night');
  assert.equal(sceneAt(kst('2026-06-21T19:00:00')), 'dusk'); // summer: still light at 7 pm
  assert.equal(sceneAt(kst('2026-06-21T17:30:00')), 'day');
});

test('skyWeather: snow for snow, rain for rain or sleet, clear otherwise (실황 has no cloud cover)', () => {
  assert.equal(skyWeather(null), 'clear');
  assert.equal(skyWeather({ pty: 0, rn1: 0, t1h: 3 }), 'clear');
  assert.equal(skyWeather({ pty: 1, rn1: 2, t1h: 3 }), 'rain');
  assert.equal(skyWeather({ pty: 2, rn1: 1, t1h: 0 }), 'rain');
  assert.equal(skyWeather({ pty: 5, rn1: 0, t1h: 3 }), 'rain');
  assert.equal(skyWeather({ pty: 3, rn1: 0, t1h: -2 }), 'snow');
  assert.equal(skyWeather({ pty: 7, rn1: 0, t1h: -2 }), 'snow');
});

test('greeting: per scene, and a last-train nudge at night when a last train is near', () => {
  assert.deepEqual(greeting('dawn', false, ko), ['좋은 아침이에요', '오늘도 힘내세요']);
  assert.deepEqual(greeting('night', false, ko), ['오늘도 수고했어요', '편안한 밤 되세요']);
  assert.deepEqual(greeting('night', true, ko), ['늦은 시간이에요', '막차 놓치지 마세요']);
  assert.deepEqual(greeting('day', true, ko), greeting('day', false, ko)); // the nudge is for night only
});

test('skySvg: same scene draws the same city; tower light blinks only when lit; rain and snow fall only in that weather', async () => {
  const { skySvg } = await import('../lib/sky-svg.ts');
  assert.equal(skySvg('night', 'clear'), skySvg('night', 'clear'));
  assert.match(skySvg('night', 'clear'), /sky-blink/);
  assert.doesNotMatch(skySvg('day', 'clear'), /sky-blink/);
  assert.match(skySvg('day', 'rain'), /sky-rain/);
  assert.doesNotMatch(skySvg('day', 'clear'), /sky-rain|sky-snow/);
  assert.match(skySvg('dusk', 'snow'), /sky-snow/);
});
