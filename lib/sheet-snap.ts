/**
 * Where a dragged bottom sheet settles. `heights` are the open snap heights in px (ascending);
 * 0 means closed. A fast flick (|v| > FLICK px/ms) moves one step in its direction, otherwise the nearest wins.
 */
export const FLICK = 0.5;

export function snapHeight(height: number, velocity: number, heights: number[]): number {
  const points = [0, ...heights];
  if (velocity > FLICK) return [...points].reverse().find(p => p < height - 1) ?? 0; // flicked down
  if (velocity < -FLICK) return points.find(p => p > height + 1) ?? points[points.length - 1]; // flicked up
  return points.reduce((best, p) => (Math.abs(p - height) < Math.abs(best - height) ? p : best));
}

/**
 * Where a sheet sits while the on-screen keyboard is up: `bottom` from the layout viewport's bottom, `max` its height, so it
 * fills the visible area above the keyboard. The keyboard is up when the visual viewport is much shorter than the window;
 * iOS also scrolls the page up by about the keyboard height (vvTop), so the part below the visible area shrinks to ~0.
 */
export function keyboardBox(innerH: number, vvH: number, vvTop: number): { bottom: number; max: number } | null {
  if (innerH - vvH <= 80) return null;
  return { bottom: Math.max(0, innerH - vvH - vvTop), max: vvH - 12 };
}

/** Where the 동네 tab's "동네 한 바퀴" sheet settles: peek or full, never closed (spec 2026-11-25-town-map-sheet-design.md). */
export function townSheetStop(height: number, velocity: number, peek: number, full: number): number {
  return snapHeight(height, velocity, [peek, full]) || peek;
}

/** The height shown for a wanted height `h`: past `top` it follows less and less and never gets `room` px beyond (a rubber band, not a wall). */
export const overTop = (h: number, top: number, room: number) => (h <= top ? h : top + (room * 0.55 * (h - top)) / (room + 0.55 * (h - top)));

/** Spring the sheet uses to settle after a drag (docs/ux-motion-benchmark.md §4): stiffness 380, damping 32, mass 1. */
export const SPRING = { k: 380, c: 32 };

/** One step of the spring toward `target`: position x (px), velocity v (px/s), dt (s). Semi-implicit Euler in ≤ 4 ms slices,
 *  so a dropped frame doesn't blow it up. `done` once it is within half a pixel and nearly still. */
export function springStep(x: number, v: number, target: number, dt: number): { x: number; v: number; done: boolean } {
  for (let left = Math.min(dt, 0.064); left > 0; left -= 0.004) {
    const h = Math.min(0.004, left);
    v += (-SPRING.k * (x - target) - SPRING.c * v) * h;
    x += v * h;
  }
  const done = Math.abs(x - target) < 0.5 && Math.abs(v) < 20;
  return { x: done ? target : x, v: done ? 0 : v, done };
}
