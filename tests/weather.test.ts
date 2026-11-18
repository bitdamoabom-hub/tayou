import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toGrid, kmaBase, parseNcst, walkWithWeather, weatherText, WEATHER_REFRESHES_PER_DAY } from '../lib/weather.ts';

test('toGrid: known KMA grid points', () => {
  assert.deepEqual(toGrid(37.5665, 126.978), { nx: 60, ny: 127 }); // 서울시청
  assert.deepEqual(toGrid(35.1796, 129.0756), { nx: 98, ny: 76 }); // 부산시청
});

test('kmaBase: the last hour already published (about :40), in KST', () => {
  assert.deepEqual(kmaBase(new Date('2026-11-18T00:50:00Z')), { date: '20261118', time: '0900' }); // 09:50 KST
  assert.deepEqual(kmaBase(new Date('2026-11-18T00:20:00Z')), { date: '20261118', time: '0800' }); // 09:20 KST
  assert.deepEqual(kmaBase(new Date('2026-11-17T15:10:00Z')), { date: '20261117', time: '2300' }); // 00:10 KST → yesterday 23:00
});

test('parseNcst: PTY, RN1, T1H from the items', () => {
  const items = [{ category: 'PTY', obsrValue: '1' }, { category: 'RN1', obsrValue: '2.5' }, { category: 'T1H', obsrValue: '5.5' }, { category: 'REH', obsrValue: '68' }];
  assert.deepEqual(parseNcst({ response: { header: { resultCode: '00' }, body: { items: { item: items } } } }), { pty: 1, rn1: 2.5, t1h: 5.5 });
  assert.equal(parseNcst({ response: { header: { resultCode: '03' } } }), null);
  assert.equal(parseNcst(null), null);
});

const w = (pty: number, rn1 = 0, t1h = 6) => ({ pty, rn1, t1h });

test('walkWithWeather: rain ×1.2 at least +1, snow ×1.4 at least +2, heavy rain like snow', () => {
  assert.deepEqual(walkWithWeather(3, w(0)), { min: 3, reason: null });
  assert.deepEqual(walkWithWeather(3, w(1)), { min: 4, reason: '☔ 비' });
  assert.deepEqual(walkWithWeather(10, w(5)), { min: 12, reason: '☔ 비' });
  assert.deepEqual(walkWithWeather(3, w(2)), { min: 4, reason: '🌨 비·눈' });
  assert.deepEqual(walkWithWeather(3, w(3)), { min: 5, reason: '❄️ 눈' });
  assert.deepEqual(walkWithWeather(5, w(1, 20)), { min: 7, reason: '☔ 강한 비' });
  assert.deepEqual(walkWithWeather(null, w(1)), { min: null, reason: null });
  assert.deepEqual(walkWithWeather(3, null), { min: 3, reason: null });
});

test('weatherText: precipitation or extremes, with the temperature', () => {
  assert.equal(weatherText(w(1, 0, 5.5)), '☔ 비 · 6°');
  assert.equal(weatherText(w(0, 0, -12)), '🥶 한파 · -12°');
  assert.equal(weatherText(w(0, 0, 34)), '🥵 폭염 · 34°');
  assert.equal(weatherText(w(0, 0, 12)), '12°');
});

test('weather cells: only cells with our stops, few enough that a refresh every 30 min can never reach the daily limit', async () => {
  const cells: string[] = JSON.parse(readFileSync(new URL('../lib/weather-cells.json', import.meta.url), 'utf8'));
  const { KMA_LIMIT } = await import('../lib/db.ts');
  assert.ok(cells.includes('60,127'), '서울시청');
  assert.ok(!cells.includes('98,76'), '부산시청 has no stop of ours');
  assert.ok(cells.length * WEATHER_REFRESHES_PER_DAY < KMA_LIMIT, `${cells.length} cells`);
});
