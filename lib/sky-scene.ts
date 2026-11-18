// Home header sky: which scene (dawn, day, dusk, night) from today's sunrise and sunset in Seoul, and rain or snow from the
// 기상청 실황. No API: sun times come from the NOAA approximation (good to a few minutes). Pure.
import type { Weather } from './weather.ts';

export type Scene = 'dawn' | 'day' | 'dusk' | 'night';
export type SkyWeather = 'clear' | 'rain' | 'snow';

const LAT = 37.5665, LNG = 126.978; // Seoul City Hall; the whole metro area is within a couple of minutes
const D = Math.PI / 180;

/** Sunrise and sunset in KST minutes after midnight, for the KST date of `d`. */
export function sunTimes(d: Date): { rise: number; set: number } {
  const k = new Date(d.getTime() + 9 * 3600_000);
  const n = Math.floor((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - Date.UTC(k.getUTCFullYear(), 0, 1)) / 86400_000) + 1;
  const g = (2 * Math.PI / 365) * (n - 1 + 0.5);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * D) / (Math.cos(LAT * D) * Math.cos(decl)) - Math.tan(LAT * D) * Math.tan(decl)) / D;
  return { rise: 720 - 4 * (LNG + ha) - eq + 540, set: 720 - 4 * (LNG - ha) - eq + 540 };
}

/** dawn: sunrise ±1 h · day · dusk: 1 h before sunset to 30 min after · night. */
export function sceneAt(d: Date): Scene {
  const { rise, set } = sunTimes(d);
  const k = new Date(d.getTime() + 9 * 3600_000), m = k.getUTCHours() * 60 + k.getUTCMinutes();
  if (m >= rise - 60 && m < rise + 60) return 'dawn';
  if (m >= rise + 60 && m < set - 60) return 'day';
  if (m >= set - 60 && m < set + 30) return 'dusk';
  return 'night';
}

/** PTY 3·7 snow; 1·2·5·6 rain (sleet draws as rain). 실황 has no cloud cover, so dry means a clear sky. */
export function skyWeather(w: Weather | null): SkyWeather {
  if (!w) return 'clear';
  if (w.pty === 3 || w.pty === 7) return 'snow';
  return w.pty > 0 ? 'rain' : 'clear';
}

/** Two lines over the sky. lastSoon: a 막차 alert's train is tonight (the night card shows it too). */
export function greeting(scene: Scene, lastSoon: boolean): [string, string] {
  if (scene === 'dawn') return ['좋은 아침이에요', '오늘도 힘내세요'];
  if (scene === 'day') return ['오늘도 좋은 하루', '보내세요'];
  if (scene === 'dusk') return ['오늘도 수고했어요', '조심히 들어가세요'];
  return lastSoon ? ['늦은 시간이에요', '막차 놓치지 마세요'] : ['오늘도 수고했어요', '편안한 밤 되세요'];
}
