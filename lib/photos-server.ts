// The app's server → the tayou-photos Worker (photos/): upload, hide (move to held/), restore, delete. Env: PHOTO_WORKER_URL,
// PHOTO_SECRET (Vercel; the same secret as the Worker's). Spec: docs/superpowers/specs/2026-11-20-map-report-design.md.
import { randomUUID } from 'node:crypto';

const base = () => process.env.PHOTO_WORKER_URL ?? '';
const secret = () => ({ 'X-Photo-Secret': process.env.PHOTO_SECRET ?? '' });

/** A new photo's key: 32 hex characters + .jpg (unguessable, so a public URL can't be found by counting). */
export const newPhotoKey = () => `${randomUUID().replaceAll('-', '')}.jpg`;

export async function putPhoto(key: string, bytes: Uint8Array, f: typeof fetch = fetch): Promise<boolean> {
  const r = await f(`${base()}/up/${key}`, { method: 'PUT', headers: { ...secret(), 'Content-Type': 'image/jpeg' }, body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
    signal: AbortSignal.timeout(10_000) }).catch(() => null);
  return !!r?.ok;
}

async function post(path: string, body: unknown, f: typeof fetch) {
  const r = await f(`${base()}${path}`, { method: 'POST', headers: { ...secret(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!r?.ok) console.error(`photos ${path} failed`, r?.status ?? 'network');
}

/** held = off the public path (a hidden post); p = back on it. */
export async function movePhotos(keys: string[], to: 'held' | 'p', f: typeof fetch = fetch): Promise<void> {
  if (keys.length) await post('/move', { keys, to }, f);
}

export async function deletePhotos(keys: string[], f: typeof fetch = fetch): Promise<void> {
  if (keys.length) await post('/delete', { keys }, f);
}
