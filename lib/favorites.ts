// Favorite stops live on this device only (localStorage): no login needed to use the home screen.
import { useSyncExternalStore } from 'react';
import type { Station } from '@/components/StationSheet.tsx';

const KEY = 'tayou.favorites';

/** alias = the user's own name for the stop ("회사 앞"); walkMin = 걸어서 N분 to it; pinned = ★ route shown as "내 버스". */
export type Favorite = Station & { alias?: string; walkMin?: number; pinned?: number };
export const MAX_FAVORITES = 8;

let cache: Favorite[] | null = null;
const listeners = new Set<() => void>();

function read(): Favorite[] {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { cache = []; }
  if (!Array.isArray(cache)) cache = [];
  return cache;
}

function write(list: Favorite[]) {
  cache = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: kept for this visit only */ }
  listeners.forEach(l => l());
}

export const sameStop = (a: Pick<Station, 'region' | 'id'>, b: Pick<Station, 'region' | 'id'>) => a.region === b.region && a.id === b.id;

/** Adds stops not already saved; the oldest drop off past MAX_FAVORITES. */
export function addFavorites(stops: Favorite[]) {
  const list = read();
  write([...list, ...stops.filter(s => !list.some(f => sameStop(f, s)))].slice(-MAX_FAVORITES));
}

/** Empty alias clears it. */
export function renameFavorite(s: Pick<Station, 'region' | 'id'>, alias: string) {
  const a = alias.trim().slice(0, 12);
  write(read().map(f => (sameStop(f, s) ? { ...f, alias: a || undefined } : f)));
}

export const favLabel = (f: Favorite) => f.alias || f.name;

/** 1~30 minutes; null clears. */
export function setWalkMin(s: Pick<Station, 'region' | 'id'>, min: number | null) {
  const m = min === null ? undefined : Math.min(30, Math.max(1, Math.round(min)));
  write(read().map(f => (sameStop(f, s) ? { ...f, walkMin: m } : f)));
}

/** Pinning the pinned route again clears it. */
export function togglePin(s: Pick<Station, 'region' | 'id'>, routeId: number) {
  write(read().map(f => (sameStop(f, s) ? { ...f, pinned: f.pinned === routeId ? undefined : routeId } : f)));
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
export const useFavorites = (): Favorite[] | null => useSyncExternalStore(subscribe, read, () => null);
