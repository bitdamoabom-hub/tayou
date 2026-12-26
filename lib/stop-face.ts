// The home's marks, the same on the map and in the list. A bus stop (Option 3: t· 창문 마크, 2026-12-25): a geometric bus whose twin windows form the T pillar
// from the tayou logo, topped with the signature sky dot. A station: its lines' round signs, so the two can't be taken for each other (user 2026-12-26). Colours: --face (body), --face-cut (windows/lamps), --face-dot (roof dot) in globals.css.
import { lineBadge } from './near-stops.ts';
import { lineInk, LINES } from './subway.ts';

const BUS = '<rect x="2.1" y="10.4" width="2.8" height="4.8" rx="1.2"/><rect x="27.1" y="10.4" width="2.8" height="4.8" rx="1.2"/><rect x="8.2" y="24.6" width="4.4" height="4.4" rx="1.6"/><rect x="19.4" y="24.6" width="4.4" height="4.4" rx="1.6"/><rect x="4.5" y="2.8" width="23" height="24" rx="6.6"/>';
const TRAIN = '<path d="M9.6 24.8h3.1l-2.6 5H7.2zM19.3 24.8h3.1l2.4 5h-2.9z"/><path d="M5.4 12.6A10.6 9.6 0 0 1 26.6 12.6V21.5A5 5 0 0 1 21.6 26.5H10.4A5 5 0 0 1 5.4 21.5Z"/>';

/** outline: white all round, for the map. */
export function stopFace(outline = false): string {
  return `<svg class="face" viewBox="0 0 32 32" aria-hidden="true">${outline ? `<g fill="#fff" stroke="#fff" stroke-width="3.8" stroke-linejoin="round">${BUS}</g>` : ''}`
    + `<g fill="var(--face)">${BUS}</g><circle cx="16" cy="6" r="2.05" fill="var(--face-dot, #3ddcff)"/><path d="M10.4 9.6H14.4V18.1H7.4V12.6A3 3 0 0 1 10.4 9.6Z" fill="var(--face-cut, #fff)"/><path d="M17.6 9.6H21.6A3 3 0 0 1 24.6 12.6V18.1H17.6Z" fill="var(--face-cut, #fff)"/><circle cx="10.2" cy="22.5" r="1.85" fill="var(--face-cut, #fff)"/><circle cx="21.8" cy="22.5" r="1.85" fill="var(--face-cut, #fff)"/></svg>`;
}

const NO_LINE = '#3d4a5c'; // a station whose lines aren't known here, or the subway itself: a train in the round sign
/** Where the signs go, by how many: centre x, y and radius. Five (서울역, 김포공항) is the most any station has (tests/stop-marker.test.ts). */
const SPOTS = [[[16, 16, 14.2]], [[7.8, 16, 9.6], [24.2, 16, 9.6]], [[16, 7.6, 8.8], [7.2, 23, 8.8], [24.8, 23, 8.8]], [[7.6, 7.6, 8.6], [24.4, 7.6, 8.6], [7.6, 24.4, 8.6], [24.4, 24.4, 8.6]], [[5.4, 5.4, 7.4], [26.6, 5.4, 7.4], [16, 16, 7.4], [5.4, 26.6, 7.4], [26.6, 26.6, 7.4]]];

/** ids: the station's lines (LINES). One line: its number or name; more: numbers, and a name's first letter. */
export function stationFace(ids: string[] = []): string {
  const lines = [...new Set(ids)].sort().flatMap(id => LINES[id] ?? []).filter((l, i, all) => all.findIndex(o => o.color === l.color) === i).slice(0, SPOTS.length); // 진접선 is 4호선 carried on
  const spots = SPOTS[Math.max(0, lines.length - 1)];
  const signs = spots.map(([x, y, r], i) => {
    const l = lines[i], name = l ? lineBadge(l.name) : '', whole = lines.length === 1 || /^\d+$/.test(name);
    const half = Math.ceil(name.length / 2), rows = !l ? [] : !whole ? [name[0]] : name.length > 3 ? [name.slice(0, half), name.slice(half)] : [name]; // 경의/중앙
    const size = Math.min(r * (rows.length > 1 ? 0.66 : 1.3), (r * 1.6) / Math.max(...rows.map(w => w.length)));
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${l ? lineInk(l.color) : NO_LINE}" stroke="#fff" stroke-width="2"/>`
      + rows.map((w, k) => `<text x="${x}" y="${(y + size * (0.36 + (k - (rows.length - 1) / 2) * 1.08)).toFixed(1)}" font-size="${size.toFixed(1)}">${w}</text>`).join('');
  }).join('');
  const plate = spots.length > 3 ? '<rect width="32" height="32" rx="7"/>' : ''; // white between the signs, or the map's own words show through
  const train = lines.length ? '' : `<g transform="translate(6.4 6.2) scale(.6)"><g fill="#fff">${TRAIN}</g><path d="M8.2 10.6H23.8V18.5H8.2Z" fill="${NO_LINE}"/></g>`;
  return `<svg class="face sign" viewBox="0 0 32 32" aria-hidden="true" overflow="visible" fill="#fff" font-weight="800" text-anchor="middle">${plate}${signs}${train}</svg>`;
}
