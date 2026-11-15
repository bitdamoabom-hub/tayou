import { getSql } from '@/lib/db.ts';
import { forStation, type Notice } from '@/lib/subway-notice.ts';

// GET /api/subway/notices?name=강남 — 지연·무정차 notices now on this station's lines (the Worker refreshes them every 2 min).
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('name')?.trim();
  if (!name || name.length > 30) return Response.json({ error: 'name' }, { status: 400 });
  const sql = getSql();
  const [st] = await sql`select lines, coalesce((select array_agg(station_cd) from subway_lines where name = ${name}), '{}') as codes
    from subway_stations where name = ${name}`;
  if (!st) return Response.json({ notices: [] });
  const rows = await sql`select id, lines, stn_codes, updn, title, body, kind, nonstop, starts_at, ends_at from subway_notices
    where starts_at > now() - interval '1 day' and lines && ${st.lines}::text[]`;
  const all: Notice[] = rows.map(r => ({ id: r.id, lines: r.lines, stnCodes: r.stn_codes, updn: r.updn, title: r.title, body: r.body,
    kind: r.kind, nonstop: r.nonstop, startsAt: new Date(r.starts_at).getTime(), endsAt: r.ends_at ? new Date(r.ends_at).getTime() : null }));
  const notices = forStation(all, st.lines, st.codes, Date.now()).map(n => ({
    id: n.id, lines: n.lines, updn: n.updn, title: n.title, body: n.body, startsAt: n.startsAt,
    here: n.nonstop && n.stnCodes.some(c => st.codes.includes(c)), // this station is skipped
  }));
  return Response.json({ notices }, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' } });
}
