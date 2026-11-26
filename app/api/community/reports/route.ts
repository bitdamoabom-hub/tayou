import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { HOURLY_LIMIT, parseReportInput, ttlMin } from '@/lib/community.ts';
import { writeBlock } from '@/lib/community-server.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

// POST { place, placeName, targetId, targetName, kind, car?, note? }: one anonymous report (10 an hour per user).
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const parsed = parseReportInput(await req.json().catch(() => null), langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const r = parsed.value, sql = getSql();
  const stop = await writeBlock(sql, uid, langOf(req));
  if (stop) return stop;
  const [{ n }] = await sql`select count(*)::int as n from reports where user_id = ${uid} and created_at > now() - interval '1 hour'`;
  if (n >= HOURLY_LIMIT) return Response.json({ error: errText(req, 'err.reportHourly') }, { status: 429 });
  const [row] = await sql`
    insert into reports (user_id, place, place_name, target_id, target_name, kind, car, note, expires_at)
    values (${uid}, ${r.place}, ${r.placeName}, ${r.targetId}, ${r.targetName}, ${r.kind}, ${r.car}, ${r.note}, now() + make_interval(mins => ${ttlMin(r.kind)}))
    returning id::int`;
  // shortcut: expired reports are swept here instead of a Worker job; move it to the cron if writes get busy.
  await sql`delete from reports where expires_at < now() - interval '1 day'`;
  return Response.json({ ok: true, id: row.id }, { status: 201 });
}
