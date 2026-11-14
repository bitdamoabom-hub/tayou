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
