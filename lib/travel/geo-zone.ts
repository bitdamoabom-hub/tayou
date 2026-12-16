// GPS zone detection for Korea Travel Companion entry routing (DECISIONS 2026-12-14).
// Pure functions: no browser globals required for core classification.
import { distM, type LatLng } from '../geo.ts';

export type TerminalId = 'T1' | 'T2';
export type TravelZone = 'icn_t1' | 'icn_t2' | 'icn_area' | 'korea_other' | 'abroad' | 'unknown';
export type HomeViewMode = 'auto' | 'airport' | 'city';

// Reference centers balancing main passenger terminal + concourse/AREX station (verified geometry).
export const ICN_T1_REF: LatLng = { lat: 37.4495, lng: 126.4515 };
export const ICN_T2_REF: LatLng = { lat: 37.466, lng: 126.436 };
export const ICN_ISLAND_REF: LatLng = { lat: 37.458, lng: 126.443 };

export const TERMINAL_RADIUS_M = 2200;
export const ICN_AREA_RADIUS_M = 12_000; // Yeongjongdo / Incheon Airport island (excludes Songdo ~20.6 km away)

// South Korea mainland + Jeju + islands bounding box.
export const KOREA_BOX = { lat0: 33.0, lat1: 38.7, lng0: 124.5, lng1: 132.0 };

export function detectTravelZone(pos: LatLng | null | undefined): TravelZone {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return 'unknown';
  if (Math.abs(pos.lat) > 90 || Math.abs(pos.lng) > 180) return 'unknown';
  if (pos.lat === 0 && pos.lng === 0) return 'unknown';
  const d1 = distM(pos, ICN_T1_REF);
  const d2 = distM(pos, ICN_T2_REF);
  if (Math.min(d1, d2) <= TERMINAL_RADIUS_M) return d1 <= d2 ? 'icn_t1' : 'icn_t2';
  if (distM(pos, ICN_ISLAND_REF) <= ICN_AREA_RADIUS_M) return 'icn_area';
  if (pos.lat >= KOREA_BOX.lat0 && pos.lat <= KOREA_BOX.lat1 && pos.lng >= KOREA_BOX.lng0 && pos.lng <= KOREA_BOX.lng1) {
    return 'korea_other';
  }
  return 'abroad';
}

export const isAirportZone = (z: TravelZone): boolean => z === 'icn_t1' || z === 'icn_t2' || z === 'icn_area';

export function terminalFromZone(z: TravelZone, fallback: TerminalId = 'T2'): TerminalId {
  if (z === 'icn_t1') return 'T1';
  if (z === 'icn_t2') return 'T2';
  return fallback;
}

/** Resolve which home screen renders given GPS zone + user manual override. */
export function resolveHomeScreen(zone: TravelZone, override: HomeViewMode): 'airport' | 'city' | 'pre' {
  if (override === 'airport') return 'airport';
  if (override === 'city') return 'city';
  if (isAirportZone(zone)) return 'airport';
  if (zone === 'korea_other') return 'city';
  return 'pre';
}

/** KST hours & minutes (0..23, 0..59) independent of the user's phone timezone. */
export function kstClock(now: Date = new Date()): { hour: number; minute: number; hhmm: string; isWeekend: boolean } {
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const hour = kst.getUTCHours();
  const minute = kst.getUTCMinutes();
  const dow = kst.getUTCDay();
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { hour, minute, hhmm, isWeekend: dow === 0 || dow === 6 };
}

/** Late-night airport mode: 22:30–04:59 KST (AREX Express ended / trains stop around midnight). */
export function isAirportLateNight(now: Date = new Date()): boolean {
  const { hour, minute } = kstClock(now);
  const mins = hour * 60 + minute;
  return mins >= 22 * 60 + 30 || mins < 5 * 60;
}

/** Optional query-string simulation preset (?sim=icn_t2_day|icn_t1_night|seoul|abroad|unknown) for QA & demos. */
export type SimPreset = 'icn_t2_day' | 'icn_t1_night' | 'seoul' | 'abroad' | 'unknown';
export function parseSimPreset(search: string): SimPreset | null {
  const v = new URLSearchParams(search).get('sim');
  if (v === 'icn_t2_day' || v === 'icn_t1_night' || v === 'seoul' || v === 'abroad' || v === 'unknown') return v;
  return null;
}

export function simCoords(preset: SimPreset): LatLng | null {
  if (preset === 'icn_t2_day') return { lat: 37.4683, lng: 126.4342 };
  if (preset === 'icn_t1_night') return { lat: 37.4488, lng: 126.4516 };
  if (preset === 'seoul') return { lat: 37.56084, lng: 126.98574 }; // Myeongdong
  if (preset === 'abroad') return { lat: 35.6762, lng: 139.6503 }; // Tokyo
  return null;
}
