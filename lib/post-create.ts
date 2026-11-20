// Reading a new post (JSON, or multipart with up to 2 photos) and putting its photos up. The route (app/api/community/posts)
// does the rest. Spec: docs/superpowers/specs/2026-11-20-map-report-design.md.
import { stripExif } from './jpeg.ts';
import { deletePhotos, newPhotoKey, putPhoto } from './photos-server.ts';

export type Photo = { bytes: Uint8Array; w: number; h: number };
const MAX_PHOTOS = 2;
const MAX_BYTES = 600 * 1024; // same as the Worker (photos/src/index.ts)

export async function readPostForm(req: Request): Promise<{ body: unknown; photos: Photo[] } | { error: string }> {
  if (!(req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
    return { body: await req.json().catch(() => null), photos: [] };
  }
  const f = await req.formData().catch(() => null);
  let body: unknown;
  try { body = JSON.parse(String(f?.get('data') ?? '')); } catch { return { error: '잘못된 요청이에요.' }; }
  const files = [...f!.keys()].filter(k => /^photo\d+$/.test(k));
  if (files.length > MAX_PHOTOS) return { error: '사진은 2장까지 올릴 수 있어요.' };
  const photos: Photo[] = [];
  for (let i = 0; i < MAX_PHOTOS; i++) {
    const file = f!.get(`photo${i}`);
    if (!(file instanceof Blob)) continue;
    if (file.size > MAX_BYTES) return { error: '사진이 너무 커요.' };
    const bytes = stripExif(new Uint8Array(await file.arrayBuffer()));
    if (!bytes) return { error: '사진은 JPEG만 올릴 수 있어요.' };
    const dim = (k: string) => Math.max(0, Math.min(10000, Math.round(Number(f!.get(k)) || 0)));
    photos.push({ bytes, w: dim(`w${i}`), h: dim(`h${i}`) });
  }
  return { body, photos };
}

/** Every photo up, or none: a failed upload takes the ones already up back down. The keys, in order; null = failed. */
export async function uploadAll(photos: Photo[], put = putPhoto, del = deletePhotos): Promise<string[] | null> {
  const keys: string[] = [];
  for (const p of photos) {
    const key = newPhotoKey();
    if (!(await put(key, p.bytes))) {
      await del(keys).catch(() => {});
      return null;
    }
    keys.push(key);
  }
  return keys;
}
