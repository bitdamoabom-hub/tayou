// Pan and zoom math for an image in a box (the route map sheet). View = translate(x, y) scale(k), origin top-left.
export type View = { x: number; y: number; k: number };
export type Box = { cw: number; ch: number; w: number; h: number }; // box size, image natural size

/** Smallest scale: the whole image fits the box. */
export const fitK = (b: Box) => Math.min(b.cw / b.w, b.ch / b.h);

/** Keep the image covering the box where it's larger than the box, centered where it's smaller; k within [fit, max]. */
export function clamp(v: View, b: Box, maxK: number): View {
  const k = Math.min(maxK, Math.max(fitK(b), v.k));
  const axis = (p: number, c: number, s: number) => (s <= c ? (c - s) / 2 : Math.min(0, Math.max(c - s, p)));
  return { k, x: axis(v.x, b.cw, b.w * k), y: axis(v.y, b.ch, b.h * k) };
}

/** Scale to k around the box point (px, py), which stays under the finger. */
export const zoomAt = (v: View, k: number, px: number, py: number): View =>
  ({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k });

/** A flicked map slowing down like a scroll: how far it goes in `ms` per px/ms of speed, and how much of the speed is left. */
export const coast = (ms: number) => { const keep = 0.998 ** ms; return { keep, far: (1 - keep) / -Math.log(0.998) }; };
