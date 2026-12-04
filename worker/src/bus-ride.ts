// 버스 하차 알림 in the bus cron: one positions read per route someone is riding (the web app's cached copy, shared with screens;
// a Seoul route only one person rides reads that bus alone, planRideFeeds), then fire, lose or expire each ride. The subway's rideRound (worker/src/subway.ts) for buses.
import type { getSql } from '../../lib/db.ts';
import { fetchSeoulVehicle, isSeoulRoute, type BusPos } from '../../lib/bus-position.ts';
import { busRideDecision, busRideMessage, planRideFeeds, type BusRideRow } from '../../lib/bus-ride.ts';
import { countCall } from '../../lib/db.ts';
import { LIMITS } from '../../lib/quota.ts';
import { pushAll, pushCost, toPayload, type PushSub } from '../../lib/push.ts';
import { fetchHedged } from '../../lib/http.ts';
import { logOf, type NotifLog } from '../../lib/notifications.ts';
import { isLang, type Lang } from '../../lib/i18n/index.ts';
import { logNotifications } from '../../lib/notifications-server.ts';
import type { Transfer } from '../../lib/routine-transfer.ts';
import { withTransfer } from './transfer.ts';
import { rideLive, type LivePayload, type LiveRing } from '../../lib/live.ts';
import { restoreRide } from './claim.ts';
import { loadLive, ringAt, sendLive, type LiveNext } from './live.ts';

type Env = { APP_URL: string; VAPID_PRIVATE_KEY: string; DATA_GO_KR_SERVICE_KEY: string; FCM_SERVICE_ACCOUNT?: string };
const BUDGET = 300; // subrequests for this part of a round (the round itself stops at 1,000 of the run's 10,000)

async function positions(app: string, routeId: string): Promise<BusPos[] | null> {
  try {
    const r = await fetchHedged(`${app}/api/routes/${routeId}/positions`);
    return r.ok ? ((await r.json()) as { data: BusPos[] }).data : null;
  } catch { return null; }
}

/** The page the push opens: that bus on its way to my stop (app/bus/page.tsx). */
const rideUrl = (app: string, r: { route_id: string; route_name: string; plate: string; dest_station: string; dest_seq: number }) =>
  `${app}/bus?${new URLSearchParams({ route: r.route_id, name: r.route_name, s: r.dest_station, o: String(r.dest_seq), p: r.plate })}`;

export async function busRideRound(env: Env, sql: ReturnType<typeof getSql>, now = Date.now()) {
  let used = 1;
  const rides = await sql`select user_id, route_id::text, route_name, plate, board_seq, dest_seq, dest_name, dest_station::text, before, created_at::text as created_at, seen_at, expires_at, transfer, veh_id,
    (select u.lang from users u where u.id = bus_rides.user_id) as lang from bus_rides`;
  if (!rides.length) return;
  const plan = planRideFeeds(rides.map(r => ({ routeId: r.route_id as string, vehId: r.veh_id as string | null })));
  let vehs = [...plan.vehicles].slice(0, BUDGET - 50);
  if (vehs.length) {
    used++;
    const over = Math.max(0, (await countCall(sql, 'seoul_bus_veh', vehs.length)) - LIMITS.seoul_bus_veh.worker!);
    vehs = vehs.slice(0, vehs.length - over);
  }
  used += vehs.length;
  const feeds = new Map<string, BusPos[] | null>(await Promise.all(vehs.map(async ([id, veh]) => [id, await fetchSeoulVehicle(veh, env.DATA_GO_KR_SERVICE_KEY)] as const)));
  // Shared routes, and lone riders whose bus call was refused or failed: the route-wide positions.
  const routes = [...new Set([...plan.routes, ...plan.vehicles.keys()])].filter(id => !feeds.get(id)).slice(0, BUDGET - 50 - vehs.length);
  used += routes.length;
  for (const [id, feed] of await Promise.all(routes.map(async id => [id, await positions(env.APP_URL, id)] as const))) feeds.set(id, feed);
  const learned: { uid: number; veh: string }[] = []; // Seoul vehIds first seen in a route feed: next round reads that bus alone

  const sends: { userId: number; createdAt: string; message: string; url: string; label: string; place: string; transfer: Transfer | null; before: number; lang: Lang;
    payload: (at: number, ring?: LiveRing) => LivePayload }[] = [],
    expired: { userId: number; createdAt: string }[] = [], seen: number[] = [], next: LiveNext[] = [];
  for (const r of rides) {
    const feed = feeds.get(r.route_id);
    if (!feed) continue; // not read or failed this round: neither found nor lost
    const row: BusRideRow = { routeName: r.route_name, plate: r.plate, destSeq: r.dest_seq, destName: r.dest_name, before: r.before,
      seenAt: new Date(r.seen_at).getTime(), expiresAt: new Date(r.expires_at).getTime() };
    const bus = feed.find(b => b.plate === row.plate);
    const dec = busRideDecision(row, bus, now), uid = Number(r.user_id), createdAt = String(r.created_at), lang: Lang = isLang(r.lang) ? r.lang : 'ko';
    if (bus?.veh && !r.veh_id && isSeoulRoute(r.route_id)) learned.push({ uid, veh: bus.veh });
    const payload = (at: number, ring?: LiveRing) => rideLive({ mode: 'bus', label: r.route_name, dest: r.dest_name, boardSeq: r.board_seq, destSeq: r.dest_seq,
      busSeq: bus?.seq ?? null, url: rideUrl('', r as any) }, at, ring); // the 하차 push's page, origin dropped
    if (dec === 'notify' || dec === 'lost') sends.push({ userId: uid, createdAt, message: busRideMessage(row, bus, lang), url: rideUrl(env.APP_URL, r as any), label: `${r.route_name}번`, place: r.dest_name,
      transfer: dec === 'notify' ? r.transfer : null, before: r.before, lang, payload }); // lost: no use telling what to catch
    if (dec === 'wait') { next.push({ userId: uid, p: payload(now), items: null }); if (bus) seen.push(uid); }
    else if (dec === 'expire') expired.push({ userId: uid, createdAt });
  }
  const logs: NotifLog[] = [];
  const rung: LiveNext[] = [];
  const subsOf = new Map<number, PushSub[]>();
  const sendable: typeof sends = [];
  if (sends.length) {
    used++;
    const subRows = await sql`select user_id, endpoint, p256dh, auth, kind from push_subscriptions where user_id = any(${sends.map(x => x.userId)}::bigint[])`;
    // Reserve subrequests before claiming so rides that don't fit stay in bus_rides for the next round.
    let reserve = used + 1; // +1 for the atomic claim DELETE below
    for (const x of sends) {
      const subs = subRows.filter(r => Number(r.user_id) === x.userId) as unknown as PushSub[];
      const cost = pushCost(subs, true) + 1; // + restoreRide
      if (reserve + cost + 3 > BUDGET) continue;
      reserve += cost;
      subsOf.set(x.userId, subs);
      sendable.push(x);
    }
  }
  // Claim (delete) expired and sendable rides *before* pushing so a post-push DB failure or overlapping run can never send twice.
  // Matching created_at avoids touching a brand-new ride the user started while positions were being fetched.
  const toClaim = [...expired, ...sendable.map(x => ({ userId: x.userId, createdAt: x.createdAt }))];
  const claimed = new Map<number, unknown>(); // the deleted rows, to put back if the push fails
  if (toClaim.length) {
    used++;
    const claimedRows = await sql`
      delete from bus_rides b
      using unnest(${toClaim.map(x => x.userId)}::bigint[], ${toClaim.map(x => x.createdAt)}::timestamptz[]) v(uid, cat)
      where b.user_id = v.uid and b.created_at = v.cat
      returning b.user_id, to_jsonb(b) as ride`;
    for (const r of claimedRows) claimed.set(Number(r.user_id), r.ride);
  }
  for (const [i, x] of sendable.filter(x => claimed.has(x.userId)).entries()) {
    const subs = subsOf.get(x.userId) ?? [];
    used += pushCost(subs, true);
    if (x.transfer && used + 4 <= BUDGET) { used++; x.message = await withTransfer(env.APP_URL, x.message, x.transfer, 'bus', x.before, now, x.lang); }
    const ring = x.payload(ringAt(i), { message: x.message }); // app devices: the ride notification rings instead of the 하차 push
    const ok = await pushAll(sql, env.VAPID_PRIVATE_KEY, env.APP_URL, subs, toPayload(x.message, x.url, 'ride'), env.FCM_SERVICE_ACCOUNT, ring);
    console.log('bus ride send', x.userId, ok ? 'ok' : 'FAILED', x.message);
    if (!ok && subs.length) { used++; await restoreRide(sql, 'bus_rides', claimed.get(x.userId)); }
    if (ok) logs.push(logOf({ userId: x.userId, mode: 'bus', kind: 'ride', label: x.label, message: x.message, url: x.url, place: x.place, lang: x.lang }));
    if (ok && subs.some(s => s.kind === 'fcm')) rung.push({ userId: x.userId, p: ring, items: null });
  }
  // Riders' lock screens (one read, one upsert). Expired rides send nothing: the notification times out on the phone.
  if (next.length || rung.length) {
    const live = next.length ? (used++, await loadLive(sql, next.map(n => n.userId))) : new Map();
    used += await sendLive(sql, env.FCM_SERVICE_ACCOUNT, live, next, rung, now, BUDGET - used - 4);
  }
  await logNotifications(sql, logs);
  if (seen.length) await sql`update bus_rides set seen_at = now() where user_id = any(${seen}::bigint[])`;
  if (learned.length) await sql`
    update bus_rides b set veh_id = v.veh from unnest(${learned.map(x => x.uid)}::bigint[], ${learned.map(x => x.veh)}::text[]) v(uid, veh)
    where b.user_id = v.uid`;
}
