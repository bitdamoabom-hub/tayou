// 안드로이드 잠금화면 실시간 알림(live FCM 데이터 메시지)의 내용 계산. 순수 함수. 시각은 모두 epoch ms.
import { missed, routesOf, rowAt, type AlertRow, type Arrival } from './alert-logic.ts';
import { ARRIVING_SEC, canBoard, EARLY_MARGIN_SEC, lineName, type SubwayAlertRow } from './subway-alert-logic.ts';
import { isExpressKind } from './subway-express.ts';
import { secondsLeft, stationTitle, type SubwayLine } from './subway.ts';

/** url = the page the alert push opens for this line, as a same-site path (the app opens it on a tap and on 탔어요). plate = the bus,
 *  or the subway train number. */
export type LiveWait = { mode: 'bus' | 'subway'; label: string; place: string; arriveAt: number; leaveAt: number | null;
  stopsAway: number | null; nowName: string | null; url?: string;
  ref: { alertId?: number; subwayAlertId?: number; setNo?: number; routeId?: number; plate?: string | null; staOrder?: number } };
/** ring = the alert itself: the app reposts the notification on the sounding channel once (alert push → app devices). */
export type LiveRing = { message: string; again?: { id: number; plate: string | null } };
export type LivePayload =
  | { type: 'live'; kind: 'wait'; at: number; items: LiveWait[]; ring?: LiveRing }
  | { type: 'live'; kind: 'ride'; at: number; mode: 'bus' | 'subway'; label: string; dest: string; stopsAway: number | null; total: number | null; url?: string; ring?: LiveRing }
  | { type: 'live'; kind: 'end'; at: number };

const sortKey = (i: LiveWait) => i.leaveAt ?? i.arriveAt;
const MAX_LINES = 5;
const hhmm = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(11, 16); // KST

// 나갈 시각(없으면 도착) 이른 순. 같은 place는 한 줄로 붙인다(앞선 줄의 stopsAway·ref 유지).
export function waitLive(items: LiveWait[], at: number, ring?: LiveRing): LivePayload {
  const sorted = [...items].sort((a, b) => sortKey(a) - sortKey(b));
  const out: LiveWait[] = [];
  const merged = new Map<string, LiveWait[]>();
  for (const it of sorted) {
    const g = merged.get(it.place);
    if (g) g.push(it);
    else { merged.set(it.place, [it]); out.push({ ...it }); }
  }
  for (const line of out) {
    const g = merged.get(line.place)!;
    if (g.length > 1) line.label = g.map((i) => `${i.label} ${hhmm(i.arriveAt)}`).join(', ');
  }
  // 5 soonest places: each line carries a url, and FCM data over 4 KB fails and costs the device its token.
  return { type: 'live', kind: 'wait', at, items: out.slice(0, MAX_LINES), ...(ring && { ring }) };
}

export function rideLive(r: { mode: 'bus' | 'subway'; label: string; dest: string; boardSeq: number | null; destSeq: number | null; busSeq: number | null; url?: string }, at: number, ring?: LiveRing): LivePayload {
  const total = r.boardSeq != null && r.destSeq != null ? Math.abs(r.destSeq - r.boardSeq) : null;
  const stopsAway = r.busSeq != null && r.destSeq != null ? Math.abs(r.destSeq - r.busSeq) : null;
  return { type: 'live', kind: 'ride', at, mode: r.mode, label: r.label, dest: r.dest, stopsAway, total, ...(r.url && { url: r.url }), ...(ring && { ring }) };
}

// 같은 화면이면 같은 문자열: at 제외, 시각은 30초 단위로 내림(1~2초 흔들림으로 다시 보내지 않게).
export function liveSig(p: LivePayload): string {
  const q = (ms: number | null) => (ms == null ? null : Math.floor(ms / 30_000));
  if (p.kind === 'wait') {
    return JSON.stringify(['wait', p.items.map((i) => [i.mode, i.label, i.place, q(i.arriveAt), q(i.leaveAt), i.stopsAway, i.nowName, i.url ?? null]), p.ring ?? null]);
  }
  if (p.kind === 'ride') return JSON.stringify(['ride', p.mode, p.label, p.dest, p.stopsAway, p.total, p.ring ?? null, p.url ?? null]);
  return 'end';
}

/** live_state as the Worker reads it. items = the wait lines last sent (before waitLive merged them), null after a ride or end. */
export type LiveState = { sig: string; sentAt: number; rangAt: number | null; items: LiveWait[] | null };

const KEEP_MS = 90_000; // the phone drops the notification 6 min after its last update: refresh an unchanged screen well before (2-min polls)
const RING_QUIET_MS = 60_000; // a quiet update right after a ring would erase "지금 나가세요" and 놓쳤어요
const RING_HOLD_MS = 180_000; // ...and an end would remove it: let it time out on the phone instead
const isRide = (sig: string) => sig.startsWith('["ride"');
const rideKnown = (sig: string) => isRide(sig) && JSON.parse(sig)[4] !== null; // liveSig's ride stopsAway

/** What to do with this round's payload for one user. mark = record the end without a push. fresh = its stop or vehicle was read
 *  this round (a keepalive with old positions would show wrong numbers). */
export function liveStep(prev: LiveState | undefined, p: LivePayload, now: number, fresh = true): 'send' | 'mark' | 'skip' {
  if (p.kind !== 'end' && p.ring) return 'send';
  if (!prev) return p.kind === 'end' ? 'skip' : 'send';
  const sinceRing = prev.rangAt == null ? Infinity : now - prev.rangAt;
  if (p.kind === 'end') return prev.sig === 'end' ? 'skip' : sinceRing < RING_HOLD_MS ? 'mark' : 'send';
  if (sinceRing < RING_QUIET_MS) return 'skip';
  if (p.kind === 'wait' && isRide(prev.sig) && now - prev.sentAt < RING_HOLD_MS) return 'skip'; // on board: the ride stays on screen
  if (p.kind === 'ride' && p.stopsAway === null && rideKnown(prev.sig)) return 'skip'; // vehicle missed this round: keep the last position
  return liveSig(p) !== prev.sig || (fresh && now - prev.sentAt >= KEEP_MS) ? 'send' : 'skip';
}

/** The bus and subway crons each read only their own mode, and only stops due this round: a user's lines are the last sent ones,
 *  with this mode's lines read now replaced, and this mode's alerts no longer due (sent, rested, window over) and past ones dropped. */
export function mergeWaits(stored: LiveWait[] | null, fresh: LiveWait[], mode: LiveWait['mode'], due: Set<number>, read: Set<number>, now: number): LiveWait[] {
  const id = (i: LiveWait) => (i.ref.alertId ?? i.ref.subwayAlertId)!;
  // stored is live_state.items (jsonb): a malformed row drops its lines rather than throw in the alert path (no alert, or alerts resent)
  const ok = (i: LiveWait) => i?.ref != null && typeof i.arriveAt === 'number';
  return [...(Array.isArray(stored) ? stored : []).filter((i) => ok(i) && i.arriveAt > now && (i.mode !== mode || (due.has(id(i)) && !read.has(id(i))))), ...fresh];
}

/** The bus an alert watches now: the soonest one its decision could still announce (놓쳤어요 plate, seats, 막차, catchable on foot),
 *  over its routes, and the stop it is at (from the same arrivals; TAGO has none). null = no bus to show. */
export function busWait(a: AlertRow, setNo: number | null, arrivals: Arrival[], now: number): LiveWait | null {
  const lead = a.leadMin ? a.leadMin * 60 : null;
  let best: { loc: number; sec: number; plate: string | null; at: string | null; routeId: number; routeName: string; staOrder: number } | null = null;
  for (const r of routesOf(a)) {
    const x = rowAt(arrivals, r);
    if (!x) continue;
    const bus = [
      { loc: x.locationNo1, sec: x.predictTimeSec1, seat: x.remainSeatCnt1, plate: x.plateNo1, veh: x.veh1, last: !!x.last1, at: x.nowName1 ?? null },
      { loc: x.locationNo2, sec: x.predictTimeSec2, seat: x.remainSeatCnt2, plate: x.plateNo2, veh: x.veh2, last: !!x.last2, at: x.nowName2 ?? null },
    ].find((b) => b.loc !== null && b.sec !== null && !missed(a, b)
      && !(a.minSeats && b.seat !== null && b.seat >= 0 && b.seat < a.minSeats)
      && (a.kind === 'last' ? b.last : lead !== null ? b.sec >= lead - 60 : !(b.loc <= 1 && b.sec < 60)));
    if (bus && (!best || bus.sec! < best.sec)) best = { loc: bus.loc!, sec: bus.sec!, plate: bus.plate, at: bus.at, routeId: r.routeId, routeName: r.routeName, staOrder: x.staOrder };
  }
  if (!best) return null;
  const arriveAt = now + best.sec * 1000;
  return { mode: 'bus', label: best.routeName, place: a.stationName, arriveAt, leaveAt: lead === null ? null : arriveAt - lead * 1000,
    stopsAway: best.loc, nowName: best.at,
    ref: { alertId: a.id, ...(setNo != null && { setNo }), routeId: best.routeId, plate: best.plate, staOrder: best.staOrder } };
}

/** The train a subway arrival alert watches now (decideSubwayArrival's filters), from the round's arrival board. */
export function subwayWait(a: SubwayAlertRow, setNo: number | null, lines: SubwayLine[] | null, now: number): LiveWait | null {
  const dir = lines?.find((l) => l.id === a.lineId)?.directions.find((d) => d.updn === a.updn);
  const lead = a.leadMin ? a.leadMin * 60 : null;
  const x = (dir?.trains ?? []).filter((t) => (!a.expressOnly || isExpressKind(t.kind)) && canBoard(a, t.dest)).map((t) => ({ t, s: secondsLeft(t, now) }))
    .find(({ t, s }) => !t.arriving && !s.stale && s.sec !== null && s.sec > ARRIVING_SEC && (lead === null || s.sec - EARLY_MARGIN_SEC >= lead - 60));
  if (!x) return null;
  const arriveAt = now + x.s.sec! * 1000;
  return { mode: 'subway', label: lineName(a.lineId), place: `${stationTitle(a.name)} · ${a.heading} 방면`, arriveAt,
    leaveAt: lead === null ? null : arriveAt - lead * 1000, stopsAway: x.t.stops, nowName: x.t.now || null,
    ref: { subwayAlertId: a.id, ...(setNo != null && { setNo }), ...(x.t.no && { plate: x.t.no }) } };
}
