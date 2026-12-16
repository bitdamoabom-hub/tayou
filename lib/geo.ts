// Shared by the map (client) and the /api/stations routes.
import { tFor, type Tr } from './i18n/index.ts';
import type { GeoState } from './nearby.ts';

export type LatLng = { lat: number; lng: number };
export type GeoError = 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported';

/** Map a GeolocationPositionError code + secure-context flag into a clear GeoError & GeoState. */
export function classifyGeoError(code: number | undefined, isSecureContext = true): { state: GeoState; error: GeoError } {
  if (!isSecureContext) return { state: 'unsupported', error: 'insecure' };
  if (code === 1) return { state: 'denied', error: 'denied' };
  if (code === 3) return { state: 'prompt', error: 'timeout' };
  return { state: 'prompt', error: 'unavailable' };
}

/** True if lat/lng are finite in-range coordinates (rejects NaN, Infinity, and (0,0) null-island GPS glitches). */
export function isValidLatLng(pos: LatLng | null | undefined): pos is LatLng {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return false;
  if (Math.abs(pos.lat) > 90 || Math.abs(pos.lng) > 180) return false;
  if (pos.lat === 0 && pos.lng === 0) return false;
  return true;
}

/** Local dev-only GPS override (NEXT_PUBLIC_DEV_LAT / NEXT_PUBLIC_DEV_LNG in .env.local).
 *  Opt-in via ?devpos=1 so localhost uses real browser GPS by default instead of silently spoofing Seoul. */
export function devPos(search?: string): LatLng | null {
  if (process.env.NODE_ENV !== 'development') return null;
  const qs = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (new URLSearchParams(qs).get('devpos') !== '1') return null;
  const lat = Number(process.env.NEXT_PUBLIC_DEV_LAT);
  const lng = Number(process.env.NEXT_PUBLIC_DEV_LNG);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 ? { lat, lng } : null;
}

/** Stop radius around the user's location: chips on the map, remembered per device. */
export const RADIUS_OPTIONS = [1000, 2000, 3000, 5000] as const;
export const DEFAULT_RADIUS_M = 1000;

/** Stored/queried radius → one of RADIUS_OPTIONS (anything else → default). */
export function pickRadius(v: string | null): number {
  const n = Number(v);
  return (RADIUS_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_RADIUS_M;
}

/** "lng,lat" (query string form) → point, or null if malformed / out of range. */
export function parseLngLat(v: string | null): LatLng | null {
  const parts = (v ?? '').split(',');
  if (parts.length !== 2 || parts.some(p => p.trim() === '')) return null;
  const [lng, lat] = parts.map(Number);
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? { lng, lat } : null;
}

/** 350m, 1.2km, 12km */
export function formatDist(m: number): string {
  if (m < 1000) return `${Math.round(m)}m`;
  return m < 10_000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 1000)}km`;
}

/** Metres between two points; equirectangular, accurate enough at city scale. */
export function distM(a: LatLng, b: LatLng): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.hypot(x, b.lat - a.lat) * 111_320;
}

/** Moving less than this (GPS jitter) keeps the stops already loaded. Below the snap grid (~88m), so two snapped points
 *  are either the same place or a fresh load: a ring query from a different centre would leave gaps. */
const SAME_PLACE_M = 50;

/** Location rounded to 0.001° (~100m) for near= queries: people close by hit the same CDN-cached URL. */
export const snapNear = (p: LatLng): LatLng => ({ lat: Math.round(p.lat * 1000) / 1000, lng: Math.round(p.lng * 1000) / 1000 });

/** A snapped near= result put back in order of the real position, with each item's distance from it. */
export const byDistance = <T extends LatLng>(p: LatLng, list: T[]): (T & { dist: number })[] =>
  list.map(s => ({ ...s, dist: distM(p, s) })).sort((a, b) => a.dist - b.dist);

/** What the map must query for stops within r of `at`, given what it already holds. min = only the ring beyond it. */
export function planLoad(loaded: { at: LatLng; r: number } | null, at: LatLng, r: number): { fetch: false } | { fetch: true; min: number | null } {
  if (!loaded || distM(loaded.at, at) > SAME_PLACE_M) return { fetch: true, min: null };
  return r <= loaded.r ? { fetch: false } : { fetch: true, min: loaded.r };
}

/** Which side of its same-name group a stop is on (e.g. the two stops facing each other across a road). null if alone. */
export function sideOf(p: LatLng, group: LatLng[], t: Tr = tFor('ko')): string | null {
  if (group.length < 2) return null;
  const lat = group.reduce((s, g) => s + g.lat, 0) / group.length;
  const lng = group.reduce((s, g) => s + g.lng, 0) / group.length;
  const dy = p.lat - lat, dx = (p.lng - lng) * Math.cos((lat * Math.PI) / 180);
  if (Math.abs(dy) >= Math.abs(dx)) return t(dy >= 0 ? 'bus.side.n' : 'bus.side.s');
  return t(dx >= 0 ? 'bus.side.e' : 'bus.side.w');
}
