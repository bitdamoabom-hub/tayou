// Shared by the map (client) and /api/stations.
export type LatLng = { lat: number; lng: number };

/** Stops within this radius of the map center are always loaded. */
export const NEAR_M = 5000;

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
