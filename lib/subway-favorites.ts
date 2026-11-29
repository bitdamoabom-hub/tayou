// Favorite subway stations: login only, saved to the account (/api/favorites/subway). Same store as bus favorites.
import { createFavStore, notify, requestLogin } from './fav-store.ts';
import type { SubwayStation } from './subway.ts';
import { stopLabel } from './stop-names-client.ts';

export type SubwayFav = SubwayStation & { alias?: string; walkMin?: number };

const store = createFavStore<SubwayFav>({
  url: '/api/favorites/subway',
  keyOf: f => f.name,
  itemUrl: f => `/api/favorites/subway/${encodeURIComponent(f.name)}`,
  addBody: items => ({ name: items[0].name }), // the screen adds one at a time
});

export const useSubwayFavorites = store.use;
export const subwayFavLabel = (f: { name: string; alias?: string }) => f.alias || stopLabel(f.name); // stopLabel falls back to the station table
const current = (s: { name: string }) => store.get().find(f => f.name === s.name);

export async function toggleSubwayFavorite(s: SubwayStation) {
  await store.ready();
  if (store.loggedOut()) return requestLogin('login.why.favStation');
  const f = current(s);
  if (f) { if (await store.remove(f)) notify('fav.removed'); } else if (await store.add([s])) notify('fav.added');
}

/** Empty alias clears it. */
export async function renameSubwayFavorite(s: { name: string }, alias: string) {
  const f = current(s);
  if (!f) return;
  const a = alias.trim().slice(0, 12);
  await store.patch(f, { alias: a || null }, { alias: a || undefined });
}

/** Front (-1) or back (1) one place. */
export async function moveSubwayFavorite(s: { name: string }, delta: -1 | 1) {
  const f = current(s);
  if (f) await store.move(f, delta);
}

/** 1~30 minutes; null clears. */
export async function setSubwayWalkMin(s: { name: string }, min: number | null) {
  const f = current(s);
  if (!f) return;
  const m = min === null ? null : Math.min(30, Math.max(1, Math.round(min)));
  await store.patch(f, { walkMin: m }, { walkMin: m ?? undefined });
}
