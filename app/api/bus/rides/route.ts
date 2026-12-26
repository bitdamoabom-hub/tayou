import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parseBusRideInput, pickBoardedBus } from '@/lib/bus-ride.ts';
import { pickTripTransfer, rideTransfer } from '@/lib/routine-transfer.ts';
import { takeRide, limitResponse, planOf } from '@/lib/subscription.ts';
import { isSeoulRoute, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { isDaejeonId } from '@/lib/region.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });

// GET: the bus I'm riding now (null = none).
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const [ride] = await getSql()`
    select route_id::text as "routeId", route_name as "routeName", plate, board_seq as "boardSeq", dest_seq as "destSeq",
           dest_name as "destName", dest_station::text as "destStation", before, expires_at as "expiresAt"
    from bus_rides where user_id = ${uid} and expires_at > now()`;
  return Response.json({ ride: ride ?? null });
}

/** The route's stops / live buses through our own route API (its cache and quota), null when it can't answer. */
async function routeData<T>(origin: string, routeId: string, kind: 'stops' | 'positions' | 'seats'): Promise<T | null> {
  const r = await fetch(`${origin}/api/routes/${routeId}/${kind}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  return r?.ok ? ((await r.json()) as { data: T }).data : null;
}

// POST { routeId, routeName, boardSeq, destSeq, before, plate?, transfer? }: start (or replace) my ride. Without a plate (stop arrivals from
// TAGO have none) the bus nearest my stop is taken. Starting a bus ride ends a subway ride: one vehicle at a time.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const body = await req.json().catch(() => null);
  const parsed = parseBusRideInput(body, langOf(req));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const r = parsed.value, origin = new URL(req.url).origin;
  const [stops, live] = await Promise.all([routeData<RouteStop[]>(origin, r.routeId, 'stops'), routeData<BusPos[]>(origin, r.routeId, 'positions')]);
  // TAGO failed: this starts an alert, so a Gyeonggi route may read GBIS (the seats feed has every bus's place too)
  const buses = live ?? (isSeoulRoute(String(r.routeId)) || isDaejeonId(r.routeId) ? null : await routeData<BusPos[]>(origin, r.routeId, 'seats'));
  if (!stops || !buses) return Response.json({ error: errText(req, 'err.busPosRetry') }, { status: 502 });
  const dest = stops.find(s => s.seq === r.destSeq);
  if (!dest || !stops.some(s => s.seq === r.boardSeq)) return Response.json({ error: errText(req, 'err.stopInfo') }, { status: 400 });
  const bus = pickBoardedBus(buses, r.boardSeq, r.plate);
  if (!bus) return Response.json({ error: errText(req, 'err.busNotYet') }, { status: 409 });
  if (bus.seq >= r.destSeq) return Response.json({ error: errText(req, 'err.busNear', { name: dest.name }) }, { status: 409 });
  const sql = getSql();
  const limit = await takeRide(sql, uid, langOf(req));
  if (limit) return limitResponse(limit);
  await sql`delete from subway_rides where user_id = ${uid}`;
  await sql`
    insert into bus_rides (user_id, route_id, route_name, plate, board_seq, dest_seq, dest_name, dest_station, before)
    values (${uid}, ${r.routeId}, ${r.routeName}, ${bus.plate}, ${r.boardSeq}, ${r.destSeq}, ${dest.name}, ${dest.id}, ${r.before})
    on conflict (user_id) do update set route_id = excluded.route_id, route_name = excluded.route_name, plate = excluded.plate,
      board_seq = excluded.board_seq, dest_seq = excluded.dest_seq, dest_name = excluded.dest_name, dest_station = excluded.dest_station, before = excluded.before,
      veh_id = null, -- the earlier ride's bus: the Worker would go on watching that one
      created_at = now(), seen_at = now(), expires_at = now() + interval '3 hours'`;
  // my routine rides this route (or it is one of the leg's extra buses) and changes here: the 하차 알림 will say what to catch there
  const mine = await sql`select r.transfer, a.route_id::text as "routeId", a.also_routes as "alsoRoutes" from routines r join alerts a on a.id = r.alert_id
    where r.user_id = ${uid} and r.transfer is not null`;
  // a 길찾기 way's next ride (subscribers only) comes first; planOf only when one was sent
  const trip = body?.transfer == null ? null
    : pickTripTransfer(body.transfer, (await planOf(sql, uid)).plan, { kind: 'bus', staOrder: r.boardSeq, destSeq: r.destSeq }, langOf(req));
  const t = trip ?? rideTransfer(mine as any[], String(r.routeId), dest);
  await sql`update bus_rides set transfer = ${t ? sql.json(t) : null} where user_id = ${uid}`; // always: the upsert keeps an earlier ride's transfer
  return Response.json({ ok: true, destName: dest.name, plate: bus.plate, transferOff: t?.off.name ?? null }, { status: 201 });
}

// DELETE: stop my ride.
export async function DELETE() {
  const uid = await getUserId();
  if (!uid) return login();
  await getSql()`delete from bus_rides where user_id = ${uid}`;
  return Response.json({ ok: true });
}
