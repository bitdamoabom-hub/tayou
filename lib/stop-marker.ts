// Map pin for a bus stop: the app icon's bus face, plus a small arrow showing which way buses leave (stations.heading).
export const MARKER_W = 44, MARKER_H = 48;
export const MARKER_TIP = { x: 19, y: 46 }; // the tail's point sits on the stop

/** 15° steps: 24 arrow images cover every stop. */
export const markerStep = (heading: number | null | undefined): number | null =>
  heading == null ? null : (Math.round(heading / 15) * 15) % 360;

export function stopMarkerSvg(step: number | null): string {
  const arrow = step === null ? '' :
    `<g transform="rotate(${step} 34 34)"><circle cx="34" cy="34" r="9" fill="#0b0c0f" stroke="#fff" stroke-width="2"/>` +
    '<path d="M34 28.5l4.5 6h-3v4.5h-3V34.5h-3z" fill="#fff"/></g>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${MARKER_W}" height="${MARKER_H}" viewBox="0 0 ${MARKER_W} ${MARKER_H}">` +
    '<path d="M13 35l6 11 6-11z" fill="#0b0c0f"/>' +
    '<rect x="2" y="2" width="34" height="34" rx="10" fill="#3ddcff" stroke="#0b0c0f" stroke-width="2.5"/>' +
    '<g transform="translate(-2.8 -3.6) scale(0.085)" fill="#0b0c0f"><rect x="160" y="128" width="192" height="236" rx="54" fill="none" stroke="#0b0c0f" stroke-width="40"/>' +
    '<rect x="186" y="214" width="140" height="38" rx="19"/><rect x="176" y="364" width="42" height="40" rx="12"/><rect x="294" y="364" width="42" height="40" rx="12"/></g>' +
    arrow + '</svg>';
}
