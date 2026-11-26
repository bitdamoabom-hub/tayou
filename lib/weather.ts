// 날씨 보정: 기상청 초단기실황 (data.go.kr 15084084, 공공누리 제1유형 — show "날씨: 기상청").
// Plan: docs/superpowers/plans/2026-11-18-weather-walk.md
import { tFor, type Tr } from './i18n/index.ts';
export type Weather = { pty: number; rn1: number; t1h: number }; // 강수형태 0 없음 1 비 2 비/눈 3 눈 5 빗방울 6 빗방울눈날림 7 눈날림, mm, °C

/** WGS84 → KMA 5 km grid (Lambert conformal conic, the KMA's published constants). */
export function toGrid(lat: number, lng: number): { nx: number; ny: number } {
  const D = Math.PI / 180, re = 6371.00877 / 5, s1 = 30 * D, s2 = 60 * D, olon = 126 * D, olat = 38 * D;
  const t = (a: number) => Math.tan(Math.PI * 0.25 + a * 0.5);
  const sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(t(s2) / t(s1));
  const sf = (Math.pow(t(s1), sn) * Math.cos(s1)) / sn;
  const ro = (re * sf) / Math.pow(t(olat), sn);
  const ra = (re * sf) / Math.pow(t(lat * D), sn);
  let th = lng * D - olon;
  if (th > Math.PI) th -= 2 * Math.PI;
  if (th < -Math.PI) th += 2 * Math.PI;
  th *= sn;
  return { nx: Math.floor(ra * Math.sin(th) + 43 + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + 136 + 0.5) };
}

/** base_date/base_time of the newest 초단기실황: made on the hour, out at about :40, so before :45 use the hour before. */
export function kmaBase(d: Date): { date: string; time: string } {
  const k = new Date(d.getTime() + 9 * 3600_000 - 45 * 60_000);
  const iso = k.toISOString();
  return { date: iso.slice(0, 10).replaceAll('-', ''), time: `${iso.slice(11, 13)}00` };
}

/** getUltraSrtNcst JSON → Weather; null on an error code or a missing value. */
export function parseNcst(j: any): Weather | null {
  if (j?.response?.header?.resultCode !== '00') return null;
  const items: { category: string; obsrValue: string }[] = j.response.body?.items?.item ?? [];
  const v = (c: string) => { const x = parseFloat(items.find(i => i.category === c)?.obsrValue ?? ''); return Number.isFinite(x) ? x : null; };
  const pty = v('PTY'), rn1 = v('RN1'), t1h = v('T1H');
  return pty === null || t1h === null ? null : { pty, rn1: rn1 ?? 0, t1h };
}

const RAIN = new Set([1, 5]), MIX = new Set([2, 6]), SNOW = new Set([3, 7]);

/** Walking takes longer in rain or snow; the reason is always shown next to the verdict. */
export function walkWithWeather(walkMin: number | null, w: Weather | null, t: Tr = tFor('ko')): { min: number | null; reason: string | null } {
  if (walkMin === null || !w) return { min: walkMin, reason: null };
  const slow = (k: number, add: number, reason: string) => ({ min: Math.max(Math.ceil(walkMin * k), walkMin + add), reason });
  if (SNOW.has(w.pty)) return slow(1.4, 2, t('home.wx.snow'));
  if ((RAIN.has(w.pty) || MIX.has(w.pty)) && w.rn1 >= 15) return slow(1.4, 2, t('home.wx.heavyRain'));
  if (MIX.has(w.pty)) return slow(1.2, 1, t('home.wx.sleet'));
  if (RAIN.has(w.pty)) return slow(1.2, 1, t('home.wx.rain'));
  return { min: walkMin, reason: null };
}

/** Header text: precipitation or an extreme, then the temperature. */
export function weatherText(w: Weather, t: Tr = tFor('ko')): string {
  const deg = `${Math.round(w.t1h) || 0}°`;
  const p = weatherWord(w, t);
  return p ? `${p} · ${deg}` : deg;
}

/** Precipitation or an extreme ("☔ 비", "🥶 한파"); null on a dry, mild hour (실황 says nothing about clouds). */
export const weatherWord = (w: Weather, t: Tr = tFor('ko')): string | null =>
  walkWithWeather(1, w, t).reason ?? (w.t1h <= -10 ? t('home.wx.cold') : w.t1h >= 33 ? t('home.wx.heat') : null);

/** Each allowed cell (lib/weather-cells.json) is fetched from 기상청 at most once per this many minutes (weather_cache, db/025). */
export const WEATHER_REFRESH_MIN = 30;
export const WEATHER_REFRESHES_PER_DAY = (24 * 60) / WEATHER_REFRESH_MIN;
