// Shared by the map (client) and the /api/stations routes.
export type LatLng = { lat: number; lng: number };

/** Stop radius around the user's location: chips on the map, remembered per device. */
export const RADIUS_OPTIONS = [1000, 2000, 3000, 5000] as const;
export const DEFAULT_RADIUS_M = 2000;
export const MAX_RADIUS_M = 5000;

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

/** true if the whole view lies within radiusM of center (so the stops loaded around center already cover it). */
export function viewInside(view: { sw: LatLng; ne: LatLng }, center: LatLng, radiusM: number): boolean {
  const { sw, ne } = view;
  return [sw, ne, { lat: sw.lat, lng: ne.lng }, { lat: ne.lat, lng: sw.lng }].every(p => distM(center, p) <= radiusM);
}
