import type { ExitInfo } from '@/lib/subway-exit-info.ts';
import infoJson from '@/lib/subway-exit-info.json' with { type: 'json' };

const INFO = infoJson as unknown as Record<string, ExitInfo>;

// GET /api/subway/exits?name=강남 — what each exit leads to: places and buses (탑승 화면, 내린 뒤). Static, changes only on re-import.
export function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  return Response.json(Object.hasOwn(INFO, name) ? INFO[name] : { exits: [], buses: [] }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
