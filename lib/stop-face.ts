// The home's stop mark (Option 3: t· 창문 마크, 2026-12-25): a geometric bus or train whose twin windows form the T pillar from the tayou logo,
// topped with the signature sky dot. The map and the list draw the same one. Colours: --face (body), --face-cut (windows/lamps), --face-dot (roof dot) in globals.css.
const BODY = {
  bus: '<rect x="2.1" y="10.4" width="2.8" height="4.8" rx="1.2"/><rect x="27.1" y="10.4" width="2.8" height="4.8" rx="1.2"/><rect x="8.2" y="24.6" width="4.4" height="4.4" rx="1.6"/><rect x="19.4" y="24.6" width="4.4" height="4.4" rx="1.6"/><rect x="4.5" y="2.8" width="23" height="24" rx="6.6"/>',
  rail: '<path d="M9.6 24.8h3.1l-2.6 5H7.2zM19.3 24.8h3.1l2.4 5h-2.9z"/><path d="M5.4 12.6A10.6 9.6 0 0 1 26.6 12.6V21.5A5 5 0 0 1 21.6 26.5H10.4A5 5 0 0 1 5.4 21.5Z"/>',
};

/** outline: white all round, for the map. */
export function stopFace(rail: boolean, outline = false): string {
  const body = BODY[rail ? 'rail' : 'bus'];
  const details = rail
    ? '<circle cx="16" cy="6.6" r="2.1" fill="var(--face-dot, #3ddcff)"/><path d="M11.6 10.6H14.4V18.5H8.2V14A3.4 3.4 0 0 1 11.6 10.6Z" fill="var(--face-cut, #fff)"/><path d="M17.6 10.6H20.4A3.4 3.4 0 0 1 23.8 14V18.5H17.6Z" fill="var(--face-cut, #fff)"/><circle cx="10.6" cy="22.5" r="1.75" fill="var(--face-cut, #fff)"/><circle cx="21.4" cy="22.5" r="1.75" fill="var(--face-cut, #fff)"/>'
    : '<circle cx="16" cy="6" r="2.05" fill="var(--face-dot, #3ddcff)"/><path d="M10.4 9.6H14.4V18.1H7.4V12.6A3 3 0 0 1 10.4 9.6Z" fill="var(--face-cut, #fff)"/><path d="M17.6 9.6H21.6A3 3 0 0 1 24.6 12.6V18.1H17.6Z" fill="var(--face-cut, #fff)"/><circle cx="10.2" cy="22.5" r="1.85" fill="var(--face-cut, #fff)"/><circle cx="21.8" cy="22.5" r="1.85" fill="var(--face-cut, #fff)"/>';
  return `<svg class="face" viewBox="0 0 32 32" aria-hidden="true">${outline ? `<g fill="#fff" stroke="#fff" stroke-width="3.8" stroke-linejoin="round">${body}</g>` : ''}`
    + `<g fill="var(--face)">${body}</g>${details}</svg>`;
}
