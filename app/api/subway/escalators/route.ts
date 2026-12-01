import { matchKey } from '@/lib/subway-stations.ts';
import type { StationEscalators } from '@/lib/escalators.ts';
import escalatorsJson from '@/lib/subway-escalators.json' with { type: 'json' };

const ESCALATORS = escalatorsJson as Record<string, StationEscalators>;
const EMPTY: StationEscalators = { exits: [], inside: [] };

// GET /api/subway/escalators?name=홍대입구 — static escalator exits (with OSM coords) & inside rows, zero DB queries.
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  return Response.json(ESCALATORS[matchKey(name)] ?? EMPTY, {
    headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' },
  });
}
