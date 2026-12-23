// "아까 본 곳" on the home: the stops, stations and bus routes opened today, on this device only (localStorage).
export const SEEN_KEY = 'tayou.seen';
const KEEP_MS = 24 * 3600_000, MAX = 8; // more than SEEN_SHOWN: favorites among them are not shown
export const SEEN_SHOWN = 3;

export type Seen = { key: string; kind: 'stop' | 'station' | 'route'; name: string; href: string; at: number };

const valid = (x: unknown): x is Seen => {
  const s = x as Seen | null;
  return !!s && typeof s.key === 'string' && ['stop', 'station', 'route'].includes(s.kind) && typeof s.name === 'string' && !!s.name
    && typeof s.href === 'string' && /^\/(?!\/)/.test(s.href) && Number.isFinite(s.at); // a path of ours, never another site
};

export function parseSeen(raw: string | null, now: number): Seen[] {
  try {
    const list = JSON.parse(raw ?? '[]');
    return Array.isArray(list) ? list.filter(valid).filter(s => now - s.at < KEEP_MS) : [];
  } catch { return []; }
}
export const pushSeen = (list: Seen[], s: Seen): Seen[] => [s, ...list.filter(x => x.key !== s.key)].slice(0, MAX);

export function readSeen(): Seen[] { try { return parseSeen(localStorage.getItem(SEEN_KEY), Date.now()); } catch { return []; } }
export function saveSeen(s: Omit<Seen, 'at'>) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(pushSeen(readSeen(), { ...s, at: Date.now() }))); } catch { /* private mode */ } }
export function clearSeen() { try { localStorage.removeItem(SEEN_KEY); } catch { /* private mode */ } }
