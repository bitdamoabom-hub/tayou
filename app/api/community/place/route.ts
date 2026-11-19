import { getSql } from '@/lib/db.ts';
import { parsePlace } from '@/lib/community.ts';

// GET ?key=bus_stop:seoul:100000385 → the place's active reports (the ticker, the 이야기 tab and the chips share it).
// Same for everyone looking at the place: CDN 20 s. A writer adds &fresh=<time> once to see their own report at once.
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get('key');
  if (!parsePlace(key)) return Response.json({ error: 'bad request' }, { status: 400 });
  const reports = await getSql()`
    select r.id::int, r.target_id as "targetId", r.target_name as "targetName", r.kind, r.car, r.note, r.created_at as "createdAt",
           (select count(*)::int from report_votes v where v.report_id = r.id) as votes
    from reports r where r.place = ${key} and r.expires_at > now() and not r.hidden
    order by r.created_at desc limit 50`;
  return Response.json({ reports }, { headers: { 'Cache-Control': 'public, s-maxage=20' } });
}
