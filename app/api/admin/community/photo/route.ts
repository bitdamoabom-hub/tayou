import { getUserId } from '@/lib/session.ts';
import { isAdmin, json } from '@/lib/community-server.ts';

// GET ?key=<photo key>: a photo for the operator, hidden (held/) or not (p/). Operators only; never cached.
export async function GET(req: Request) {
  if (!isAdmin(await getUserId())) return json({ error: 'forbidden' }, 403);
  const key = new URL(req.url).searchParams.get('key') ?? '';
  if (!/^[0-9a-f]{32}\.jpg$/.test(key)) return json({ error: 'bad request' }, 400);
  const headers = { 'X-Photo-Secret': process.env.PHOTO_SECRET ?? '' };
  for (const area of ['held', 'p']) {
    const r = await fetch(`${process.env.PHOTO_WORKER_URL}/${area}/${key}`, { headers, cache: 'no-store' }).catch(() => null);
    if (r?.ok) return new Response(r.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
  }
  return new Response(null, { status: 404 });
}
