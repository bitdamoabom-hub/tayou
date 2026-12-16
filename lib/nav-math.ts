// Pure navigation math for 3D Live Navigation (bearing, angle interpolation, compass heading, journey segment progress).
// Zero DOM / I/O so both Nav3DMap, NavGuide and unit tests share the exact same logic.
import { distM, type LatLng } from './geo.ts';
import { walkSec } from './direct-route.ts';
import type { TripOption } from './trip-options.ts';
import type { GuideStep } from './trip-guide.ts';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Normalize any angle in degrees into [0, 360). */
export const normDeg = (d: number): number => ((d % 360) + 360) % 360;

/** Compass bearing from `a` to `b` in degrees [0, 360), 0 = North, 90 = East. */
export function navBearing(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * RAD, lat2 = b.lat * RAD, dLng = (b.lng - a.lng) * RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  if (x === 0 && y === 0) return 0;
  return normDeg(Math.atan2(y, x) * DEG);
}

/** Shortest signed angular difference from `fromDeg` to `toDeg`, in (-180, 180]. */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  const d = ((toDeg - fromDeg) % 360 + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** Exponentially smooth an angle without 359° ↔ 0° jumps. */
export function lerpAngle(current: number, target: number, alpha: number): number {
  return normDeg(current + shortestAngleDelta(current, target) * Math.max(0, Math.min(1, alpha)));
}

/** Arrow rotation in degrees for the HUD: signed (-180, 180] relative to phone heading when known (0 = ahead), else North-up [0, 360). */
export function relativeArrowDeg(from: LatLng, to: LatLng, headingDeg: number | null): number {
  const b = navBearing(from, to);
  return headingDeg === null ? b : shortestAngleDelta(headingDeg, b);
}

/** Extract compass heading [0, 360) from a DeviceOrientationEvent (iOS webkitCompassHeading or Android alpha). */
export function headingFromOrientation(ev: {
  webkitCompassHeading?: number;
  alpha?: number | null;
  absolute?: boolean;
}): number | null {
  if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading) && ev.webkitCompassHeading >= 0) {
    return normDeg(ev.webkitCompassHeading);
  }
  if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha) && ev.absolute !== false) {
    return normDeg(360 - ev.alpha);
  }
  return null;
}

export type JourneySegment = {
  stepIndex: number;
  kind: 'walk' | 'ride';
  rideIndex: number | null;
  isTransferWalk: boolean;
  sec: number;
  color: string | null;
  weight: number;
};

/** Build proportional progress bar segments for a guided journey (one segment per walk or ride). */
export function journeySegments(o: TripOption, steps: GuideStep[]): JourneySegment[] {
  const out: JourneySegment[] = [];
  steps.forEach((s, idx) => {
    if (s.kind === 'walk') {
      const isTransferWalk = s.next !== null && s.next > 0;
      out.push({ stepIndex: idx, kind: 'walk', rideIndex: null, isTransferWalk, sec: s.sec, color: null, weight: Math.max(60, s.sec) });
    } else if (s.kind === 'ride') {
      const r = o.rides[s.ride];
      out.push({ stepIndex: idx, kind: 'ride', rideIndex: s.ride, isTransferWalk: false, sec: r.ride, color: r.color ?? null, weight: Math.max(120, r.ride) });
    }
  });
  return out;
}

/** Estimate remaining seconds from `stepIndex` to destination, using live GPS walk distance on the active walk step when available. */
export function remainingNavSec(
  o: TripOption,
  steps: GuideStep[],
  stepIndex: number,
  livePos: LatLng | null = null,
): number {
  let total = 0;
  for (let k = stepIndex; k < steps.length; k++) {
    const s = steps[k];
    if (s.kind === 'walk') {
      total += k === stepIndex && livePos ? Math.max(30, walkSec(distM(livePos, s.to))) : s.sec;
    } else if (s.kind === 'ride') {
      total += o.rides[s.ride].ride;
    }
  }
  return Math.round(total);
}
