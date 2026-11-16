// Which way buses leave each stop (for the map's direction arrow), from every route's ordered stop list.
import { distM, type LatLng } from './geo.ts';

export type RouteStop = LatLng & { id: string; name: string };
export type StopHeading = { heading: number; toward: string }; // degrees, 0 = north, clockwise; toward = next stop's name

const MIN_HOP_M = 5, MAX_HOP_M = 2000; // closer = same spot, farther = bad coordinates
const AGREE_DEG = 30;                   // votes this close count as the same way
const VIRTUAL = /미정차|\(가상\)/;       // garage legs (Gyeonggi) and route-shape points (Seoul): nobody boards there

/** Compass bearing a → b in whole degrees (flat-earth: hops are short). */
export function bearing(a: LatLng, b: LatLng): number {
  const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180), dy = b.lat - a.lat;
  return (Math.round((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360;
}

const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** Every route votes "from this stop I go toward the next one"; the way most routes agree on wins. */
export function stopHeadings(routes: RouteStop[][]): Map<string, StopHeading> {
  const votes = new Map<string, { deg: number; toward: string }[]>();
  for (const route of routes) {
    const stops = route.filter(s => !VIRTUAL.test(s.name));
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i], b = stops[i + 1], d = distM(a, b);
      if (d < MIN_HOP_M || d > MAX_HOP_M) continue;
      const list = votes.get(a.id) ?? [];
      list.push({ deg: bearing(a, b), toward: b.name });
      votes.set(a.id, list);
    }
  }
  const out = new Map<string, StopHeading>();
  for (const [id, list] of votes) {
    const agree = list.map(v => list.filter(w => gap(v.deg, w.deg) <= AGREE_DEG))
      .reduce((best, g) => (g.length > best.length ? g : best));
    const x = agree.reduce((s, v) => s + Math.sin((v.deg * Math.PI) / 180), 0);
    const y = agree.reduce((s, v) => s + Math.cos((v.deg * Math.PI) / 180), 0);
    const heading = (Math.round((Math.atan2(x, y) * 180) / Math.PI) + 360) % 360;
    const names = new Map<string, number>();
    agree.forEach(v => names.set(v.toward, (names.get(v.toward) ?? 0) + 1));
    const toward = [...names].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    out.set(id, { heading, toward });
  }
  return out;
}
