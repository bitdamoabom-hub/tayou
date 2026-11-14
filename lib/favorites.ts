// Favorite stops live on this device only (localStorage): no login needed to use the home screen.
import { useSyncExternalStore } from 'react';
import type { Station } from '@/components/StationSheet.tsx';

const KEY = 'tayou.favorites';
export const MAX_FAVORITES = 8;

let cache: Station[] | null = null;
const listeners = new Set<() => void>();

function read(): Station[] {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { cache = []; }
  if (!Array.isArray(cache)) cache = [];
  return cache;
}

function write(list: Station[]) {
  cache = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: kept for this visit only */ }
  listeners.forEach(l => l());
}

export const sameStop = (a: Pick<Station, 'region' | 'id'>, b: Pick<Station, 'region' | 'id'>) => a.region === b.region && a.id === b.id;

/** Adds stops not already saved; the oldest drop off past MAX_FAVORITES. */
export function addFavorites(stops: Station[]) {
  const list = read();
  write([...list, ...stops.filter(s => !list.some(f => sameStop(f, s)))].slice(-MAX_FAVORITES));
}

export function toggleFavorite(s: Station) {
  const list = read();
  if (list.some(f => sameStop(f, s))) write(list.filter(f => !sameStop(f, s)));
  else addFavorites([s]);
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; l(); } }; // other tabs
  addEventListener('storage', onStorage);
  return () => { listeners.delete(l); removeEventListener('storage', onStorage); };
}

/** null while server rendering / before hydration. */
export const useFavorites = (): Station[] | null => useSyncExternalStore(subscribe, read, () => null);
