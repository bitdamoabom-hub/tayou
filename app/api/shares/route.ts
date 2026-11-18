import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { newToken, parseShareInput } from '@/lib/share-trip.ts';
import { LINES } from '@/lib/subway.ts';
import type { RouteStop } from '@/lib/bus-position.ts';

const DAILY_MAX = 20;

// POST { kind: 'subway' } (copies my 하차 알림) | { kind: 'bus', routeId, routeName, plate, destSeq } → { token }
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const parsed = parseShareInput(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const sql = getSql();
  const [{ n }] = await sql`select count(*)::int as n from shares where user_id = ${uid} and created_at > now() - interval '1 day'`;
  if (n >= DAILY_MAX) return Response.json({ error: `공유 링크는 하루 ${DAILY_MAX}개까지 만들 수 있어요.` }, { status: 429 });
  const token = newToken(), s = parsed.value;
  if (s.kind === 'subway') {
    const [r] = await sql`select line_id, updn, train_no, dest, dest_name from subway_rides where user_id = ${uid} and expires_at > now()`;
    if (!r) return Response.json({ error: '하차 알림을 먼저 켜 주세요.' }, { status: 400 });
    await sql`insert into shares (token, user_id, kind, label, dest_name, line_id, updn, train_no, dest)
      values (${token}, ${uid}, 'subway', ${LINES[r.line_id]?.name ?? '지하철'}, ${r.dest_name}, ${r.line_id}, ${r.updn}, ${r.train_no}, ${r.dest})`;
  } else {
    // The destination's name comes from the route's stop list, not the client: the page shows it to strangers.
    const stops = await fetch(`${new URL(req.url).origin}/api/routes/${s.routeId}/stops`).then(r => r.json()).then(j => j.data as RouteStop[]).catch(() => null);
    const dest = stops?.find(x => x.seq === s.destSeq);
    if (!dest) return Response.json({ error: '정류장을 찾을 수 없어요.' }, { status: 400 });
    await sql`insert into shares (token, user_id, kind, label, dest_name, route_id, plate, dest_seq)
      values (${token}, ${uid}, 'bus', ${s.routeName + '번'}, ${dest.name}, ${s.routeId}, ${s.plate}, ${s.destSeq})`;
  }
  return Response.json({ token }, { status: 201 });
}
