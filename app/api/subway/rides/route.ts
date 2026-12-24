import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { g, times } from '@/lib/subway-line-source.ts';
import { parseRideInput, planRide } from '@/lib/subway-ride.ts';
import { POSITION_LINES } from '@/lib/subway-graph.ts';
import services from '@/lib/subway-express-services.json';
import { takeRide, limitResponse, planOf } from '@/lib/subscription.ts';
import { pickTripTransfer } from '@/lib/routine-transfer.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });

// GET: the train I'm riding now (null = none).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const [ride] = await getSql()`
    select line_id as "lineId", updn, train_no as "trainNo", dest_name as "destName", before, expires_at as "expiresAt"
    from subway_rides where user_id = ${uid} and expires_at > now()`;
  return Response.json({ ride: ride ?? null });
}

// POST { lineId, updn, trainNo, board, dest, term, express, special?, before? }: start (or replace) my ride.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const body = await req.json().catch(() => null);
  const parsed = parseRideInput(body, langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const r = parsed.value;
  if (!POSITION_LINES[r.lineId]) return Response.json({ error: errText(req, 'err.noPosLine') }, { status: 400 });
  const plan = planRide(g, times, r, services, langOf(req));
  if ('error' in plan) return Response.json({ error: plan.error }, { status: 400 });
  const sql = getSql();
  const limit = await takeRide(sql, uid, langOf(req));
  if (limit) return limitResponse(limit);
  await sql`delete from bus_rides where user_id = ${uid}`; // one vehicle at a time
  await sql`
    insert into subway_rides (user_id, line_id, updn, train_no, board, dest, trigger, dest_name, before)
    values (${uid}, ${r.lineId}, ${r.updn}, ${r.trainNo}, ${plan.board}, ${plan.dest}, ${plan.trigger}, ${plan.destName}, ${plan.before})
    on conflict (user_id) do update set line_id = excluded.line_id, updn = excluded.updn, train_no = excluded.train_no, board = excluded.board,
      dest = excluded.dest, trigger = excluded.trigger, dest_name = excluded.dest_name, before = excluded.before,
      created_at = now(), seen_at = now(), expires_at = now() + interval '3 hours'`;
  // a 길찾기 way's next ride (subscribers only) comes first; planOf only when one was sent
  const trip = body?.transfer == null ? null
    : pickTripTransfer(body.transfer, (await planOf(sql, uid)).plan, { kind: 'subway', name: r.board, destName: plan.destName }, langOf(req));
  // else my routine rides this line this way and changes at this station: the 하차 알림 will say what to catch there
  const [x] = trip
    ? await sql`update subway_rides set transfer = ${sql.json(trip)} where user_id = ${uid} returning transfer->'off'->>'name' as off`
    : await sql`update subway_rides set transfer = (select r.transfer from routines r join subway_alerts s on s.id = r.subway_alert_id
    where r.user_id = ${uid} and r.transfer is not null and s.line_id = ${r.lineId} and s.updn = ${r.updn} and r.transfer->'off'->>'name' = ${plan.destName} limit 1)
    where user_id = ${uid} returning transfer->'off'->>'name' as off`;
  return Response.json({ ok: true, destName: plan.destName, before: plan.before, transferOff: x?.off ?? null }, { status: 201 });
}

// DELETE: stop my ride.
export async function DELETE() {
  const uid = await getUserId();
  if (!uid) return login();
  await getSql()`delete from subway_rides where user_id = ${uid}`;
  return Response.json({ ok: true });
}
