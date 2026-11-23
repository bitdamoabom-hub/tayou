import { g } from '@/lib/subway-line-source.ts';
import { linesByName, stationsAhead, stopsAhead } from '@/lib/subway-ride.ts';
import { LINES } from '@/lib/subway.ts';
import services from '@/lib/subway-express-services.json';

let byName: Map<string, string[]> | null = null;
const lineMap = () => (byName ??= linesByName(g)); // built once per server instance

// GET /api/subway/ride-stops?line=1004&updn=하행&board=사당&term=오이도&express=0&special=0 → { stops, unsure } — where this train can drop me (하차 알림 picker).
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const lineId = p.get('line') ?? '', updn = p.get('updn') ?? '', board = p.get('board') ?? '', term = p.get('term') ?? '';
  if (!Object.hasOwn(LINES, lineId) || !['상행', '하행', '내선', '외선'].includes(updn) || !board || board.length > 30 || term.length > 30)
    return Response.json({ error: 'bad request' }, { status: 400 });
  // no term (루틴 환승: no particular train yet): every station ahead that way, with the other lines at each (환승역)
  if (!term) {
    const stops = stationsAhead(g, lineId, board, updn), at = lineMap();
    const lines = Object.fromEntries((stops ?? []).map(n => [n, (at.get(n) ?? []).filter(l => l !== lineId)]));
    return Response.json({ stops, unsure: [], lines }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
  }
  const s = stopsAhead(g, { lineId, updn, board, term, express: p.get('express') === '1', special: p.get('special') === '1' }, services);
  // unsure: stops only some of the express services this train may be running make (급행 정차역 시트 marks them)
  return Response.json({ stops: s?.map(x => x.name) ?? null, unsure: s?.filter(x => !x.sure).map(x => x.name) ?? [] }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } }); // the graph only changes on deploy
}
