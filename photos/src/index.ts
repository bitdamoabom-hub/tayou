// tayou-photos: the photos people post with 지도에서 바로 제보, kept in R2 (no egress fee). Public: GET /p/<key>. The app's server
// (Vercel) alone uploads, hides (moves to held/), restores and deletes, with the X-Photo-Secret header. No DB here.
// Separate from worker/ (alerts) so a deploy here can't touch alerts. Spec: docs/superpowers/specs/2026-11-20-map-report-design.md.

/** The bits of an R2 bucket this Worker uses (a fake one in tests/photos-worker.test.ts). */
export interface Bucket {
  get(key: string): Promise<{ body: ReadableStream | null; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}
export type Env = { PHOTOS: Bucket; PHOTO_SECRET: string };

const KEY = /^[0-9a-f]{32}\.jpg$/;
const MAX_BYTES = 600 * 1024; // the app re-saves at 1280px, ~250KB; lib/post-create.ts refuses the same
const PUBLIC_CACHE = 'public, max-age=600'; // a hidden photo is gone from browsers and the edge within 10 minutes

const status = (n: number) => new Response(null, { status: n });

async function serve(b: Bucket, path: string, cache: string): Promise<Response> {
  const o = await b.get(path);
  if (!o) return status(404);
  return new Response(o.body ?? await o.arrayBuffer(), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cache } });
}

async function keysOf(req: Request): Promise<string[] | null> {
  const b = await req.json().catch(() => null) as { keys?: unknown } | null;
  const keys = Array.isArray(b?.keys) ? b.keys : null;
  return keys && keys.length <= 50 && keys.every(k => typeof k === 'string' && KEY.test(k)) ? keys : null;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    const [, area, key] = /^\/(p|held|up)\/(.+)$/.exec(pathname) ?? [];
    if (req.method === 'GET' && area === 'p') return KEY.test(key) ? serve(env.PHOTOS, `p/${key}`, PUBLIC_CACHE) : status(404);

    const ok = !!env.PHOTO_SECRET && req.headers.get('X-Photo-Secret') === env.PHOTO_SECRET;
    if (!ok) return status(area || pathname === '/move' || pathname === '/delete' ? 403 : 404);

    if (req.method === 'GET' && area === 'held') return KEY.test(key) ? serve(env.PHOTOS, `held/${key}`, 'no-store') : status(404);
    if (req.method === 'PUT' && area === 'up') {
      if (!KEY.test(key)) return status(400);
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.length > MAX_BYTES) return status(413);
      await env.PHOTOS.put(`p/${key}`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
      return status(201);
    }
    if (req.method === 'POST' && pathname === '/move') {
      const body = await req.clone().json().catch(() => null) as { to?: unknown } | null;
      const keys = await keysOf(req);
      const to = body?.to === 'held' ? 'held' : body?.to === 'p' ? 'p' : null;
      if (!keys || !to) return status(400);
      const from = to === 'held' ? 'p' : 'held';
      let moved = 0;
      for (const k of keys) {
        const o = await env.PHOTOS.get(`${from}/${k}`);
        if (!o) continue;
        await env.PHOTOS.put(`${to}/${k}`, await o.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } });
        await env.PHOTOS.delete(`${from}/${k}`);
        moved++;
      }
      return Response.json({ moved });
    }
    if (req.method === 'POST' && pathname === '/delete') {
      const keys = await keysOf(req);
      if (!keys) return status(400);
      if (keys.length) await env.PHOTOS.delete(keys.flatMap(k => [`p/${k}`, `held/${k}`]));
      return Response.json({ ok: true });
    }
    return status(404);
  },
};
