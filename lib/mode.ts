// Bus or subway: the last screen the user opened (/buses, /subway). The map opens in the same mode.
export type Mode = 'bus' | 'subway';
const KEY = 'tayou.mode';

export function readMode(): Mode {
  try { return localStorage.getItem(KEY) === 'subway' ? 'subway' : 'bus'; } catch { return 'bus'; }
}

export function saveMode(m: Mode) {
  try { localStorage.setItem(KEY, m); } catch { /* private mode: the map just opens on bus */ }
}
