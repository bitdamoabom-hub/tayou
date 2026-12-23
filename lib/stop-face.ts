// The home's stop mark: a stop is a smiling bus (its mirrors are the ears), a station a round-headed train on its rails. The map and the list
// draw the same one. Colours: --face (the body) in globals.css. Our own drawing: no outside text goes in.
const BODY = {
  bus: '<rect x="1" y="10" width="5" height="8" rx="2.5"/><rect x="26" y="10" width="5" height="8" rx="2.5"/><rect x="8" y="24" width="5.5" height="6.5" rx="2"/><rect x="18.5" y="24" width="5.5" height="6.5" rx="2"/><rect x="4" y="2" width="24" height="25.5" rx="8"/>',
  rail: '<path d="M10 25h3.4l-2.6 6H7.4zM18.6 25H22l2.6 6h-3.4z"/><path d="M5 13a11 11 0 0 1 22 0v9a5.5 5.5 0 0 1-5.5 5.5h-11A5.5 5.5 0 0 1 5 22z"/>',
};
const LAMP = '#ffe39a', EYE = '#17233d';

/** outline: white all round, for the map. */
export function stopFace(rail: boolean, outline = false): string {
  const body = BODY[rail ? 'rail' : 'bus'];
  return `<svg class="face" viewBox="0 0 32 32" aria-hidden="true">${outline ? `<g fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round">${body}</g>` : ''}`
    + `<g fill="var(--face)">${body}</g>`
    + (rail ? `<circle cx="16" cy="5.2" r="1.5" fill="${LAMP}"/>` : '<rect x="12" y="4.4" width="8" height="1.8" rx=".9" fill="#fff" opacity=".75"/>')
    + `<rect x="7" y="8.2" width="18" height="11.4" rx="5.2" fill="#fff"/><circle cx="12.2" cy="13" r="1.75" fill="${EYE}"/><circle cx="19.8" cy="13" r="1.75" fill="${EYE}"/>`
    + `<path d="M14.2 15.6q1.8 1.8 3.6 0" fill="none" stroke="${EYE}" stroke-width="1.3" stroke-linecap="round"/>`
    + `<circle cx="9.6" cy="23.4" r="1.7" fill="${LAMP}"/><circle cx="22.4" cy="23.4" r="1.7" fill="${LAMP}"/></svg>`;
}
