// Map pin for a bus stop: the home's bus face (lib/stop-face.ts) in the brand blue, with a beak pointing the way buses leave (stations.heading).
import { stopFace } from './stop-face.ts';

export const MARKER = 46; // square: the beak turns round the face
export const PIN_BLUE = '#2f63d9'; // the map is light in both themes
const SIDE = 9; // px to the right of the way buses go, so the two sides of a road don't cover each other

/** 15° steps: 24 images cover every stop. */
export const markerStep = (heading: number | null | undefined): number | null =>
  heading == null ? null : (Math.round(heading / 15) * 15) % 360;

/** The point of the image that sits on the stop: buses drive on the right, so the face stands off to that side. */
export function markerAnchor(step: number | null): { x: number; y: number } {
  const c = MARKER / 2, a = ((step ?? 0) * Math.PI) / 180, d = step === null ? 0 : SIDE;
  return { x: Math.round(c - d * Math.cos(a)), y: Math.round(c - d * Math.sin(a)) };
}

export function stopMarkerSvg(step: number | null): string {
  const beak = step === null ? '' :
    `<path transform="rotate(${step} 23 23)" d="M23 2.2l5.6 7.3q-5.6-2.6-11.2 0z" fill="${PIN_BLUE}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${MARKER}" height="${MARKER}" viewBox="0 0 ${MARKER} ${MARKER}">`
    + '<ellipse cx="23" cy="37.6" rx="9" ry="2" fill="#17232b" opacity=".2"/>' + beak
    + stopFace(false, true)
      .replace('<svg class="face"', '<svg x="10" y="9.5" width="26" height="26" overflow="visible"')
      .replaceAll('var(--face)', PIN_BLUE)
      .replaceAll('var(--face-cut, #fff)', '#fff')
      .replaceAll('var(--face-dot, #3ddcff)', '#3ddcff') + '</svg>';
}
