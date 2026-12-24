// 내 집 (집으로 가기), on this device only (localStorage). docs/tayou-ux-redesign-plan.md §2, §1-C.
// shortcut: device only, not on the account — move to /api/me when a second device matters.
import type { Before } from './subway-ride.ts';

export const HOME_KEY = 'tayou.home';
export const RIDE_BEFORE_KEY = 'tayou.rideBefore'; // 지하철 탔어요: stops before mine to be told, as last picked
export const SCENE_KEY = 'tayou.scene'; // sceneMark: the 외출 / 집으로 chip picked

export type HomePlace = { name: string; lng: number; lat: number; addr?: string };

const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export function parseHome(v: unknown): HomePlace | null {
  const p = v as Partial<HomePlace> | null;
  return p && typeof p.name === 'string' && p.name && Number.isFinite(p.lng) && Number.isFinite(p.lat) ? { name: p.name, lng: p.lng!, lat: p.lat!, ...(typeof p.addr === 'string' && p.addr ? { addr: p.addr } : {}) } : null;
}
export const readHome = () => parseHome(read(HOME_KEY));
export const saveHome = (p: HomePlace | null) => write(HOME_KEY, p);

/** 당역 (0) until another is picked. */
export const readRideBefore = (): Before => { const b = read(RIDE_BEFORE_KEY); return [1, 2, 3].includes(b) ? b : 0; };
export const saveRideBefore = (b: Before) => write(RIDE_BEFORE_KEY, b);

/** Whether to ask for notifications on opening: the first time an iPhone home-screen app opens (push works only there). */
export const firstRun = (saved: string | null, iosApp: boolean) => saved === null && iosApp;

export type Scene = 'commute' | 'out' | 'home';
export const NEAR_HOME_M = 1500;
/** A 외출 / 집으로 pick holds for today while the same routine (or none) is in effect: 퇴근 starting later asks again. */
export const sceneMark = (s: Scene, today: string, routineId: string | null) => `${s}:${today}:${routineId ?? ''}`;
/** The scene on the home card: the chip picked (see sceneMark), else the routine in effect, else 집으로 at night / weekends away from home. */
export function pickScene(o: { picked: string | null; today: string; routineId: string | null; homeDist: number | null; clock: string; weekend: boolean }): Scene {
  for (const s of ['out', 'home'] as const) if (o.picked === sceneMark(s, o.today, o.routineId)) return s;
  if (o.routineId) return 'commute';
  const away = o.homeDist !== null && o.homeDist > NEAR_HOME_M;
  return away && (o.weekend || o.clock >= '21:00' || o.clock < '02:00') ? 'home' : 'out';
}
