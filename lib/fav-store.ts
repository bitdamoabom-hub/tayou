// Login-only favorites kept on the server (bus and subway share this store). Changes show at once and roll back if the
// server says no. Logged out = an empty list; the screens offer login instead (requestLogin).
import { useSyncExternalStore } from 'react';
import { moveItem } from './favorites-input.ts';
import type { Key } from './i18n/index.ts';

export type LoadState = 'ok' | 'login' | 'error';

/** Opens the login sheet (components/LoginNudge.tsx) with "로그인하면 {reason}". A dictionary key; plain Korean still works for
 *  screens not translated yet (subway). */
export const requestLogin = (reason: Key | (string & {})) => dispatchEvent(new CustomEvent('tayou:login', { detail: reason }));
/** A short message at the bottom of the screen (same component): a dictionary key, or text already in the user's language. */
export const notify = (message: Key | (string & {})) => dispatchEvent(new CustomEvent('tayou:notice', { detail: message }));

type Opts<T> = {
  url: string;
  keyOf: (t: T) => string;
  itemUrl: (t: T) => string;
  addBody: (items: T[]) => unknown;
  /** Runs once after the first load (bus: move this device's old favorites in). */
  afterFirstLoad?: (state: LoadState) => Promise<void>;
};

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (r?.ok) return { ok: true };
  return { ok: false, error: (await r?.json().catch(() => null))?.error ?? '저장하지 못했어요. 잠시 후 다시 해 주세요.' };
}

export function createFavStore<T>(o: Opts<T>) {
  let list: T[] | null = null;
  let state: LoadState | null = null;
  let first: Promise<LoadState> | null = null;
  const listeners = new Set<() => void>();
  const set = (l: T[]) => { list = l; listeners.forEach(f => f()); };

  async function reload(): Promise<LoadState> {
    const r = await fetch(o.url).catch(() => null);
    if (r?.status === 401) { state = 'login'; set([]); return state; }
    const d = r?.ok ? await r.json().catch(() => null) : null;
    if (!d) { state = 'error'; if (list === null) set([]); return state; }
    state = 'ok';
    set(d.favorites ?? []);
    return state;
  }
  /** The first load (shared); later calls wait for it. */
  const ready = () => (first ??= reload().then(async s => { await o.afterFirstLoad?.(s); return s; }));

  const subscribe = (l: () => void) => { listeners.add(l); ready(); return () => { listeners.delete(l); }; };

  async function change(next: T[], url: string, method: string, body?: unknown): Promise<boolean> {
    const before = list ?? [];
    set(next);
    const r = await send(url, method, body);
    if (!r.ok) { set(before); notify(r.error!); return false; }
    return true;
  }

  return {
    /** null until the first load finishes. */
    use: (): T[] | null => useSyncExternalStore(subscribe, () => list, () => null),
    get: (): T[] => list ?? [],
    ready,
    reload,
    loggedOut: () => state === 'login',
    async add(items: T[]): Promise<boolean> {
      const cur = list ?? [];
      const fresh = items.filter(t => !cur.some(c => o.keyOf(c) === o.keyOf(t)));
      if (!fresh.length) return true;
      const ok = await change([...cur, ...fresh], o.url, 'POST', o.addBody(fresh));
      if (ok) await reload(); // the server may have skipped some (8 max)
      return ok;
    },
    /** body = what the API takes; local = the same change in this list's shape. */
    patch: (t: T, body: Record<string, unknown>, local: Partial<T>) =>
      change((list ?? []).map(c => (o.keyOf(c) === o.keyOf(t) ? { ...c, ...local } : c)), o.itemUrl(t), 'PATCH', body),
    /** Swap with the neighbor (-1 = forward); the whole order is saved. */
    move(t: T, delta: -1 | 1) {
      const cur = list ?? [];
      const next = moveItem(cur, cur.findIndex(c => o.keyOf(c) === o.keyOf(t)), delta);
      return next ? change(next, o.url, 'PUT', { order: next.map(o.keyOf) }) : Promise.resolve(false);
    },
    remove: (t: T) => change((list ?? []).filter(c => o.keyOf(c) !== o.keyOf(t)), o.itemUrl(t), 'DELETE'),
    subscribe,
  };
}
