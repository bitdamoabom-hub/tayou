import { getSql } from '@/lib/db.ts';
import { isToken, liveShare } from '@/lib/shares.ts';
import { getUserId } from '@/lib/session.ts';
import { busTrip, plateTail, subwayTrip, type TripView } from '@/lib/share-trip.ts';
import { g, times, trainsOf } from '@/lib/subway-line-source.ts';
import type { BusPos } from '@/lib/bus-position.ts';

type Ctx = { params: Promise<{ token: string }> };
const ENDED = { state: 'ended' as const };

// GET: anyone with the link. Only label, destination, progress and the plate's last 4 digits — no user, no full plate.
export async function GET(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const s = await liveShare(token);
  const headers = { 'Cache-Control': 'public, max-age=5, s-maxage=10' };
  if (!s) return Response.json(ENDED, { headers });
  let view: TripView;
  if (s.kind === 'bus') {
    const buses = await fetch(`${new URL(req.url).origin}/api/routes/${s.route_id}/positions`).then(r => (r.ok ? r.json() : null))
      .then(j => (j?.data ?? null) as BusPos[] | null).catch(() => null);
    view = busTrip(s.dest_seq, s.plate, buses);
  } else {
    view = subwayTrip(s.train_no, s.updn, s.dest, await trainsOf(s.line_id).catch(() => null), g, times);
  }
  // Arrived: the link stays up 10 more minutes, then reads as ended.
  if (view.state === 'arrived') await getSql()`update shares set expires_at = now() + interval '10 minutes' where token = ${token} and expires_at > now() + interval '10 minutes'`;
  return Response.json({ kind: s.kind, label: s.label, destName: s.dest_name, plate: plateTail(s.plate), ...view, at: Date.now() }, { headers });
}

// DELETE: the sender ends it.
export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const { token } = await ctx.params;
  if (!isToken(token)) return Response.json({ error: 'not found' }, { status: 404 });
  const rows = await getSql()`update shares set ended_at = now() where token = ${token} and user_id = ${uid} and ended_at is null returning token`;
  return rows.length ? Response.json({ ok: true }) : Response.json({ error: 'not found' }, { status: 404 });
}
