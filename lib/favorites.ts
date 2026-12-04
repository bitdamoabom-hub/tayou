// Favorite bus stops: login only, saved to the account (/api/favorites/bus). Stops saved on this device before that
// (localStorage) move to the account on the first logged-in visit.
import { useSyncExternalStore } from 'react';
import type { Station } from '@/components/StationSheet.tsx';
import { createFavStore, notify, requestLogin, type LoadState } from './fav-store.ts';
import { MAX_FAVORITES, localMoveDone } from './favorites-input.ts';
import { stopTitle } from './stop-names-client.ts';

export { MAX_FAVORITES };
const LOCAL_KEY = 'tayou.favorites'; // the old device-only list

/** alias = the user's own name for the stop ("회사 앞"); walkMin = 걸어서 N분 to it; pinned = ★ route shown as "내 버스". */
export type Favorite = Station & { alias?: string; walkMin?: number; pinned?: number };

export const sameStop = (a: Pick<Station, 'region' | 'id'>, b: Pick<Station, 'region' | 'id'>) => a.region === b.region && a.id === b.id;
export const favLabel = (f: Favorite) => f.alias || stopTitle(f);

const toBody = (f: Favorite) => ({ region: f.region, id: f.id, alias: f.alias ?? null, walkMin: f.walkMin ?? null, pinnedRoute: f.pinned ?? null });

function readLocal(): Favorite[] {
  try { const v = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Only after the server took them: a failed move keeps them for the next visit. */
async function moveLocal(state: LoadState) {
  const local = readLocal().slice(0, MAX_FAVORITES);
  if (state !== 'ok' || !local.length) return;
  const r = await fetch('/api/favorites/bus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stops: local.map(toBody) }) }).catch(() => null);
  if (!localMoveDone(r?.status ?? null)) return; // offline, logged out or server down: try again next visit
  try { localStorage.removeItem(LOCAL_KEY); } catch { /* private mode */ }
  await store.reload();
}

const store = createFavStore<Favorite>({
  url: '/api/favorites/bus',
  keyOf: f => `${f.region}:${f.id}`,
  itemUrl: f => `/api/favorites/bus/${f.region}/${f.id}`,
  addBody: items => ({ stops: items.map(toBody) }),
  afterFirstLoad: moveLocal,
});

/** null while loading; [] when logged out. */
export const useFavorites = store.use;
/** The first favorite stop (null = none or logged out): where the map starts without a location. */
export const firstFavorite = async (): Promise<Favorite | null> => { await store.ready(); return store.get()[0] ?? null; };

/** Stops still on this device (not moved to an account yet): the logged-out screen offers login to keep them. */
export const useLocalFavoriteCount = (): number => useSyncExternalStore(store.subscribe, () => readLocal().length, () => 0);

const current = (s: Pick<Station, 'region' | 'id'>) => store.get().find(f => sameStop(f, s));

async function loggedIn(): Promise<boolean> {
  await store.ready();
  if (store.loggedOut()) { requestLogin('login.why.favStop'); return false; }
  return true;
}

export async function addFavorites(stops: Favorite[]) {
  if (await loggedIn()) await store.add(stops);
}

export async function toggleFavorite(s: Station) {
  if (!(await loggedIn())) return;
  const f = current(s);
  if (f) { if (await store.remove(f)) notify('fav.removed'); } else if (await store.add([s])) notify('fav.added');
}

/** Empty alias clears it. */
export async function renameFavorite(s: Pick<Station, 'region' | 'id'>, alias: string) {
  const f = current(s);
  if (!f) return;
  const a = alias.trim().slice(0, 12);
  await store.patch(f, { alias: a || null }, { alias: a || undefined });
}

/** Front (-1) or back (1) one place: the home row and the chips follow this order. */
export async function moveFavorite(s: Pick<Station, 'region' | 'id'>, delta: -1 | 1) {
  const f = current(s);
  if (f) await store.move(f, delta);
}

/** 1~30 minutes; null clears. */
export async function setWalkMin(s: Pick<Station, 'region' | 'id'>, min: number | null) {
  const f = current(s);
  if (!f) return;
  const m = min === null ? null : Math.min(30, Math.max(1, Math.round(min)));
  await store.patch(f, { walkMin: m }, { walkMin: m ?? undefined });
}

/** Pinning the pinned route again clears it. */
export async function togglePin(s: Pick<Station, 'region' | 'id'>, routeId: number) {
  const f = current(s);
  if (!f) return;
  const p = f.pinned === routeId ? null : routeId;
  await store.patch(f, { pinnedRoute: p }, { pinned: p ?? undefined });
}
