// Shared by the map (client) and the /api/stations routes.
import { tFor, type Tr } from './i18n/index.ts';

export type LatLng = { lat: number; lng: number };

/** Local dev-only GPS override (NEXT_PUBLIC_DEV_LAT / NEXT_PUBLIC_DEV_LNG in .env.local). Always null in production. */
export function devPos(): LatLng | null {
  if (process.env.NODE_ENV !== 'development') return null;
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

/** A new fix is a real move, not GPS jitter: farther than 10 m and than the fix's own error (accuracy, metres). */
export const hasMoved = (from: LatLng, to: LatLng, accuracy: number): boolean => distM(from, to) > Math.max(10, accuracy);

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
