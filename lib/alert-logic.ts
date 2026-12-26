// Pure functions shared by the Next.js app and the Cloudflare Worker. No I/O here.
import type { Tone } from './near-stops.ts';
import { isHoliday } from './holidays.ts';
import { tFor, type Lang, type Tr } from './i18n/index.ts';

export type Arrival = {
  routeId: number; routeName: string; routeDestName: string; staOrder: number;
  locationNo1: number | null; predictTimeSec1: number | null; remainSeatCnt1: number | null; plateNo1: string | null;
  locationNo2: number | null; predictTimeSec2: number | null; remainSeatCnt2: number | null; plateNo2: string | null;
  last1?: boolean | null; last2?: boolean | null; // 막차: Seoul isLast1/2, Gyeonggi from markGgLast, Daejeon from djIsLast (Worker only)
  turnSeq?: number | null; // Gyeonggi: staOrder <= turnSeq is the 기점→종점 (up) direction
  stationId?: string; // Seoul getStationByUid & getArrInfoByRouteAll: which stop this row is for
  veh1?: string; veh2?: string; // Seoul vehicle ids: in every feed, while getStationByUid has no plates ("놓쳤어요")
  nowName1?: string | null; nowName2?: string | null; // the stop each bus is at now (GBIS/Seoul stationNm1/2; TAGO has none)
  tone?: Tone; // the route's body colour (the stop's arrivals API only)
  twice?: [number, number]; // its route passes this stop twice, a row for each way: the order of the first pass and of the last (the stop's arrivals API only)
  detour?: boolean; // Seoul "[우회]": the first bus is off its usual road now (whether it skips this stop isn't said)
  ended?: string | null; // Seoul 운행종료 for today: the route's first bus HHMM (firstTm), null = not given
  lastAt?: number; // Seoul: when the last bus gets to this stop today (daySec)
  // Buses the two slots leave out near the first stop and the turnaround, for alerts only (lib/unseen.ts):
  turning?: boolean; // Seoul 회차대기: veh1 has passed, veh2 is still before the turnaround and has no countdown
  more?: Bus[]; // Seoul's own row has the one standing at the first stop, withUnseen adds the rest
  lastSec?: number; // 막차: seconds until the timetable's last bus gets here
  hop?: number; // seconds a stop from the first one to here (HOP_SEC when not known)
  left?: { plate: string; seq: number; at: number }; // the newest bus on the road: the stop it is at and when it left the first one (daySec)
};
/** The slots of a row without a bus. */
export const NO_BUS = { locationNo1: null, predictTimeSec1: null, remainSeatCnt1: null, plateNo1: null, locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null };

/** A bus of a row. waiting: it hasn't left the first stop. It stands there now or, without plate and veh, is only due by the headway. */
export type Bus = { loc: number | null; sec: number | null; seat: number | null; plate: string | null; veh?: string; last?: boolean; waiting?: boolean };
export const slots = (arr: Arrival): Bus[] => [
  { loc: arr.locationNo1, sec: arr.predictTimeSec1, seat: arr.remainSeatCnt1, plate: arr.plateNo1, veh: arr.veh1, last: !!arr.last1 },
  { loc: arr.locationNo2, sec: arr.predictTimeSec2, seat: arr.remainSeatCnt2, plate: arr.plateNo2, veh: arr.veh2, last: !!arr.last2 },
];

export type AlertRow = {
  id: number; routeId: number; routeName: string; stationName: string; threshold: number;
  days: number; startTime: string; endTime: string; active: boolean; lastNotifiedOn: string | null;
  onceOn?: string | null; // one-off alert: only on this KST date (the Worker turns it off once sent)
  leadMin?: number | null; // "걸어서 N분": judge by minutes to arrival instead of stops
  minSeats?: number | null; // skip buses known to have fewer free seats
  skipHolidays?: boolean; // recurring alerts rest on public holidays
  kind?: 'arrival' | 'last'; // 'last' = 막차 알림
  skipPlate?: string | null; // "놓쳤어요, 다음 차도": the bus just missed (its plate, or Seoul's vehicle id)
  alsoRoutes?: { routeId: number; routeName: string; staOrder: number }[] | null; // 출퇴근 루틴: more buses at the same stop
  lang?: Lang; // the owner's push language (users.lang; the Worker fills it)
  staOrder?: number; // its stop's order on its own route (the Worker fills it)
};

/** 출퇴근 루틴: extra buses a leg may watch at its stop (4 with its own). */
export const MAX_ALSO = 3;

/** The routes an alert watches: its own first, then the routine's extra buses. 막차 is one route. */
export const routesOf = (a: AlertRow): { routeId: number; routeName: string; staOrder: number | null }[] =>
  [{ routeId: a.routeId, routeName: a.routeName, staOrder: a.staOrder ?? null }, ...(a.kind === 'last' ? [] : a.alsoRoutes ?? [])];

/** A route's row at my stop. One that passes it twice (서울 201: 구리여중고 is its 16th and 113th stop) has a row for each pass: the one nearest my
 *  stop's order, as GBIS numbers a few routes differently. */
export function rowAt(arrivals: Arrival[], r: { routeId: number; staOrder?: number | null }): Arrival | undefined {
  const off = (x: Arrival) => Math.abs(x.staOrder - (r.staOrder ?? 0));
  return arrivals.filter(x => x.routeId === r.routeId).sort((x, y) => off(x) - off(y))[0];
}

/** Whether a stop's row is the bus picked: its route and, where that passes the stop twice, the same way (a pick without an order: either).
 *  For screens, whose list leaves out the way without a bus: rowAt would take the other one. */
export function sameBus(a: Arrival, x: { routeId: number | string; staOrder?: number | null }): boolean {
  const back = (order: number) => !!a.twice && Math.abs(order - a.twice[1]) < Math.abs(order - a.twice[0]);
  return String(a.routeId) === String(x.routeId) && (x.staOrder == null || back(a.staOrder) === back(x.staOrder));
}

/** "N정거장 전" range: 1 since 11-27 (user). Keep in sync with alerts_threshold_check (db/047-threshold-1.sql). DEFAULT_STOPS: a new
 *  alert's start and a routine's (routines ring by walking time; the stops are its fallback). */
export const MIN_STOPS = 1, MAX_STOPS = 10, DEFAULT_STOPS = 3;

export type KstNow = { date: string; dayBit: number; time: string };

export function kstNow(d: Date): KstNow {
  const k = new Date(d.getTime() + 9 * 3600_000);
  const iso = k.toISOString();
  const day = k.getUTCDay(); // 0=Sun
  return { date: iso.slice(0, 10), dayBit: day === 0 ? 64 : 1 << (day - 1), time: iso.slice(11, 19) };
}

const hms = (t: string) => (t.length === 5 ? t + ':00' : t);

/** Last buses run past midnight: until 04:00 it is still the evening before, "24:41:00". */
export function nightOf(now: KstNow): KstNow {
  const h = Number(now.time.slice(0, 2));
  if (h >= 4) return now;
  return { date: new Date(Date.parse(now.date) - 86_400_000).toISOString().slice(0, 10), dayBit: now.dayBit === 1 ? 64 : now.dayBit >> 1,
    time: `${h + 24}${now.time.slice(2)}` };
}

/** 막차 alerts live on that clock, and one set to the end of the day (23:59) watches until the buses stop. */
export const dayOf = (kind: AlertRow['kind'], now: KstNow): KstNow => (kind === 'last' ? nightOf(now) : now);
const endOf = (a: AlertRow) => (a.kind === 'last' && hms(a.endTime) >= '23:59' ? '28:00:00' : hms(a.endTime));

export function isDue(a: AlertRow, kst: KstNow): boolean {
  const now = dayOf(a.kind, kst);
  return a.active
    && (a.days & now.dayBit) !== 0
    && a.lastNotifiedOn !== now.date
    && (!a.onceOn || a.onceOn === now.date)
    && !resting(a, now)
    && hms(a.startTime) <= now.time && now.time < endOf(a);
}

/** A recurring alert set to rest on public holidays, on one. Vacation (users.paused_until) is applied per user, outside. */
const resting = (a: AlertRow, now: KstNow) => !!a.skipHolidays && !a.onceOn && isHoliday(now.date);

/** "다음 버스 한 번만": today, from now for ONCE_MIN minutes (cut at 23:59). null right before midnight. */
export const ONCE_MIN = 30; // 60 → 30 on 2026-11-26 (user)
export function onceWindow(now: KstNow): { days: number; startTime: string; endTime: string } | null {
  const [h, m] = now.time.split(':').map(Number);
  const end = Math.min(h * 60 + m + ONCE_MIN, 23 * 60 + 59);
  const hm = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  return h * 60 + m < end ? { days: now.dayBit, startTime: hm(h * 60 + m), endTime: hm(end) } : null;
}

export type AlertStatus = 'off' | 'sent' | 'watching' | 'waiting' | 'ended' | 'rest';

/** What the alert is doing right now, for the UI: off, sent today, inside its window (the Worker is checking), waiting for it,
 * or resting (holiday, or the user's vacation through pausedUntil). */
export function alertStatus(a: AlertRow, kst: KstNow, pausedUntil: string | null = null): AlertStatus {
  const now = dayOf(a.kind, kst);
  if (a.onceOn) { // one-off: sent (and turned off), checking, about to start, or over unsent
    if (a.lastNotifiedOn === a.onceOn) return 'sent';
    if (isDue(a, kst)) return 'watching';
    return a.active && a.onceOn === now.date && now.time < hms(a.startTime) ? 'waiting' : 'ended';
  }
  if (!a.active) return 'off';
  if (a.lastNotifiedOn === now.date) return 'sent';
  if (resting(a, now) || (pausedUntil && now.date <= pausedUntil)) return 'rest';
  return isDue(a, kst) ? 'watching' : 'waiting';
}

/** Cron looks every 60s and Seoul/GBIS positions can jump 2 stops between looks: anything reaching the threshold within 2 min is announced now (one stop early beats one stop late). */
const LOOKAHEAD_SEC = 120;

/** 막차 알림: about this many minutes before the last bus reaches the stop. */
export const LAST_MIN = 20;

/** Seconds from one stop to the next where neither a feed nor the stops' places say (lib/unseen.ts hopSec). */
export const HOP_SEC = 75;
/** How long a bus the feed shows at the first stop still stands there (20 to 280). */
const STAND_SEC = 120;
/** With how many seconds to go an alert must see its bus to ring in time. */
export const needSec = (a: AlertRow) => (a.kind === 'last' ? LAST_MIN * 60 : a.leadMin ? a.leadMin * 60 - 60 : 60);
/** So close to the first stop that a bus shows up (at stop 2) with little more than `need` seconds to go, or less. ord = the stop's order on the route. */
export const nearStart = (ord: number, need: number, hop = HOP_SEC) => (ord - 2) * hop < need + LOOKAHEAD_SEC;
const QUICK = 0.8; // for a walk, as a bus can run quicker than the distance says: 경기 8 came into sight 4 min 22 s before its 8th stop, by distance 7 min (2026-12-25)

/** notify: plate = the bus announced, veh = its Seoul vehicle id (for "놓쳤어요"). Not yet: diff = stops (or minutes) left before it's time; null = no bus to watch. */
/** route: which of the alert's routes came (decideAny; staOrder null = the alert's own). */
export type Decision = { notify: true; message: string; plate: string | null; veh?: string; route?: { routeId: number; routeName: string; staOrder: number | null } } | { notify: false; diff: number | null };

const minText = (sec: number, t: Tr) => t('push.bus.min', { n: Math.max(1, Math.round(sec / 60)) });
const seatText = (seat: number | null, t: Tr) => (seat !== null && seat >= 0 ? t('push.bus.seat', { n: seat }) : null);

/** The bus the user just missed. */
export const missed = (a: AlertRow, b: { plate: string | null; veh?: string }) => !!a.skipPlate && (b.plate === a.skipPlate || b.veh === a.skipPlate);

export function decide(a: AlertRow, arr: Arrival | undefined): Decision {
  const none = { notify: false as const, diff: null };
  if (!arr) return none;
  const t = tFor(a.lang ?? 'ko');
  const all = [...slots(arr), ...(arr.more ?? [])].filter(b => b.loc !== null
    && !missed(a, b)
    && !(a.minSeats && b.seat !== null && b.seat >= 0 && b.seat < a.minSeats)); // unknown seats (null/-1) never filter
  const buses = all.filter(b => !b.waiting);
  const say = (text: string, b?: Bus): Decision => ({ notify: true, message: `${text}\n${a.stationName}`, plate: b?.plate ?? null, ...(b?.veh && { veh: b.veh }) });

  if (a.kind === 'last') {
    const bus = all.find(b => b.last && b.sec !== null), sec = bus?.sec ?? arr.lastSec ?? null;
    if (sec === null) return none;
    if (sec <= LAST_MIN * 60 + LOOKAHEAD_SEC) return say(t(bus ? 'push.bus.last' : 'push.bus.lastDue', { route: a.routeName, min: minText(sec, t) }), bus);
    return { notify: false, diff: Math.ceil(sec / 60 - LAST_MIN) };
  }

  // No bus on the road to ring for: the next one still at the first stop. Near it a bus shows up already too close to walk to (recorded
  // 2026-12-25: at a route's first three stops 76% of the walking alerts didn't ring), so ring before it leaves.
  const notLeft = (): Decision => {
    const lead = (a.leadMin ?? 0) * 60, hop = arr.hop ?? HOP_SEC;
    for (const b of all.filter(b => b.waiting)) {
      const here = !!(b.plate || b.veh), ride = b.loc! * hop, sec = b.sec ?? ride;
      if (here ? lead && sec + STAND_SEC < lead - 60 : !nearStart(b.loc! + 1, needSec(a), lead ? hop * QUICK : hop)) continue; // gone before I get there; or seen in time on the road
      const want = Math.max(lead || a.threshold * hop, ride);
      if (here ? (lead ? sec < lead : b.loc! <= a.threshold) : sec <= want) {
        const text = here ? 'push.bus.standing' : sec < needSec(a) ? 'push.bus.dueNow' : 'push.bus.due'; // overdue: a time shorter than the walk would read as too late
        return say((lead ? `${t('push.bus.go')} · ` : '🚌 ') + t(text, { route: a.routeName, min: minText(sec, t) }), b);
      }
      return { notify: false, diff: Math.max(0, Math.ceil((sec - want) / 60)) };
    }
    return none;
  };

  if (a.leadMin) { // catchable = arrives no sooner than the walk (a minute of slack); announce once it's within the walk + lookahead
    const lead = a.leadMin * 60;
    const bus = buses.find(b => b.sec !== null && b.sec >= lead - 60);
    if (!bus) return notLeft();
    if (bus.sec! > lead + LOOKAHEAD_SEC) return { notify: false, diff: Math.ceil((bus.sec! - lead) / 60) };
    const seat = seatText(bus.seat, t);
    return say(t('push.bus.leave', { route: a.routeName, min: minText(bus.sec!, t), seat: seat ? ` (${seat})` : '' }), bus);
  }

  // A bus 1 stop away arriving within a minute is too late to catch; judge the next one. "1정거장 전" has no earlier moment: half a minute.
  const bus = buses.find(b => !(b.loc! <= 1 && b.sec !== null && b.sec < (a.threshold > 1 ? 60 : 30)));
  if (!bus) return notLeft();
  const loc = bus.loc!;
  const early = loc > a.threshold;
  // Not there yet: announce now only if, at its current pace, it reaches the threshold before we look again.
  if (early && (bus.sec === null || (loc - a.threshold) * (bus.sec / loc) > LOOKAHEAD_SEC)) return { notify: false, diff: loc - a.threshold };
  const parts = [early ? t('push.bus.nowAway', { n: loc }) : null, bus.sec !== null ? minText(bus.sec, t) : null, seatText(bus.seat, t)].filter(Boolean);
  const detail = parts.length ? ` (${parts.join(' · ')})` : '';
  return say(t(early ? 'push.bus.soonAt' : 'push.bus.at', { route: a.routeName, n: early ? a.threshold : loc, detail }), bus);
}

/** decide over every route the alert watches: the first that notifies (its own route first), else the nearest diff. */
export function decideAny(a: AlertRow, arrivals: Arrival[]): Decision {
  let diff: number | null = null;
  for (const r of routesOf(a)) {
    const d = decide({ ...a, routeId: r.routeId, routeName: r.routeName }, rowAt(arrivals, r));
    if (d.notify) return { ...d, route: r };
    if (d.diff !== null) diff = diff === null ? d.diff : Math.min(diff, d.diff);
  }
  return { notify: false, diff };
}

/** HH:MM(:SS) on the night's clock: before 04:00 is still the evening before, "24:41:00" (as nightOf). */
export const nightTime = (t: string) => (t < '04:00' ? `${Number(t.slice(0, 2)) + 24}${hms(t).slice(2)}` : hms(t));
/** Seconds on that clock of "2250", "22:50" or "22:50:00". */
export function daySec(t: string): number {
  const [h, m, s] = nightTime(t.includes(':') ? t : `${t.slice(0, 2)}:${t.slice(2)}`).split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** Gyeonggi has no last-bus flag: once the route's last departure (for this stop's direction) has left, a route with a single bus
 * still coming is on its last bus. Times before 04:00 are after midnight, the same night (as nightOf). Returns new objects. */
export function markGgLast(arrivals: Arrival[], lastDep: Map<number, { up: string | null; down: string | null }>, nowTime: string): Arrival[] {
  return arrivals.map(r => {
    const t = lastDep.get(r.routeId);
    const dep = t && (r.turnSeq == null || r.staOrder <= r.turnSeq ? t.up : t.down);
    const last = !!dep && nightTime(dep) <= nightTime(nowTime) && r.locationNo1 !== null && r.locationNo2 === null;
    return last ? { ...r, last1: true } : r;
  });
}

/** Minutes until the next check, given (remaining stops − threshold); null = no bus coming. */
export function nextIntervalMin(diff: number | null): number {
  // Within 3: the minute's second round (secondRoundDelay). Else every minute: alerts share a stop's check time, so a longer wait
  // also held back a new alert, and a bus that showed up late could come and go in it.
  return diff !== null && diff <= 3 ? 0.5 : 1;
}

/** One station, one API result → which alerts to send and when to check again (null = nothing left to watch). */
export type Send = { alertId: number; message: string; plate: string | null; veh?: string; route?: { routeId: number; routeName: string; staOrder: number | null } };

export function planStation(alerts: AlertRow[], arrivals: Arrival[] | null): { sends: Send[]; nextMin: number | null } {
  if (!arrivals) return { sends: [], nextMin: 1 };
  const sends: Send[] = [];
  let nextMin: number | null = null;
  for (const a of alerts) {
    const d = decideAny(a, arrivals);
    if (d.notify) { sends.push({ alertId: a.id, message: d.message, plate: d.plate, veh: d.veh, route: d.route }); continue; }
    const m = nextIntervalMin(d.diff);
    nextMin = nextMin === null ? m : Math.min(nextMin, m);
  }
  return { sends, nextMin };
}

/** When to check a station again. Measured from the run's start, minus slack, so "1분 뒤" lands on the next cron tick
 * instead of seconds after it (which silently doubled the interval). */
export function nextCheckAt(runStartMs: number, nextMin: number): number {
  return runStartMs + nextMin * 60_000 - 15_000;
}

/** Cron can't go below a minute, so each run checks twice: how long to wait for the second check, or null when the first ran so long
 * that the second could still be going when the next minute's run starts (it would send the same alerts again). */
export function secondRoundDelay(runStartMs: number, nowMs: number): number | null {
  const elapsed = nowMs - runStartMs;
  return elapsed > 40_000 ? null : Math.max(0, 30_000 - elapsed);
}

/** Which sends fit in what's left of a run's subrequest budget, in order (a later, cheaper send can still fit). */
export function fitSends(costs: number[], left: number): boolean[] {
  return costs.map(c => c <= left && (left -= c, true));
}

// Gyeonggi alerts watch TAGO (~500,000/day, about one stop behind GBIS, no seats/plates/막차) and confirm on GBIS (10,000/day).

/** Alerts as they'd be judged on TAGO alone: one stop (a minute) early for its lag, and no seat filter (TAGO has no seats). */
export function tagoFallback(alerts: AlertRow[]): AlertRow[] {
  return alerts.map(a => ({ ...a, threshold: a.threshold + 1, leadMin: a.leadMin ? a.leadMin + 1 : a.leadMin, minSeats: null,
    stationName: a.minSeats ? `${a.stationName} · ${tFor(a.lang ?? 'ko')('push.bus.noSeatInfo')}` : a.stationName }));
}

/** TAGO can stand still for minutes and drop a bus close to the stop (recorded 2026-12-04: asking one stop early, half the alerts came over
 *  45 s late or not at all; from 6, 4%). shortcut: GBIS gives 10,000 calls a day, about 100 alert-hours; over it stops ring on TAGO alone. */
const CONFIRM_AHEAD = 6;
/** Worth a GBIS call: TAGO has a bus within CONFIRM_AHEAD stops (minutes) of an alert's point or none at all, or a 막차 alert's route has a bus within LAST_MIN + 5 min. */
export function needsConfirm(alerts: AlertRow[], arrivals: Arrival[]): boolean {
  return alerts.some(a => {
    if (a.kind === 'last') {
      const arr = rowAt(arrivals, a);
      return !!arr && [arr.predictTimeSec1, arr.predictTimeSec2].some(s => s !== null && s <= (LAST_MIN + 5) * 60);
    }
    return routesOf(a).some(r => {
      const x = rowAt(arrivals, r);
      if (!x || x.locationNo1 === null) return true;
      return a.leadMin && x.predictTimeSec1 !== null ? x.predictTimeSec1 <= (a.leadMin + CONFIRM_AHEAD) * 60 + LOOKAHEAD_SEC
        : x.locationNo1 <= a.threshold + CONFIRM_AHEAD;
    });
  });
}

/** "놓쳤어요" without plates (TAGO): the bus at or a stop from the stop is the one just missed, so judge the next one. */
export function withoutMissed(a: Arrival): Arrival {
  if (a.locationNo1 === null || a.locationNo1 > 1) return a;
  return { ...a, locationNo1: a.locationNo2, predictTimeSec1: a.predictTimeSec2, remainSeatCnt1: a.remainSeatCnt2, plateNo1: a.plateNo2, veh1: a.veh2, last1: a.last2, nowName1: a.nowName2,
    locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null, veh2: undefined, last2: null, nowName2: null };
}

/** planStation on TAGO when GBIS can't confirm: one stop early, and "놓쳤어요" alerts skip the bus at the stop by order. */
export function planTagoFallback(alerts: AlertRow[], tago: Arrival[]): { sends: Send[]; nextMin: number | null } {
  const fb = tagoFallback(alerts);
  const plans = [planStation(fb.filter(r => !r.skipPlate), tago), ...fb.filter(r => r.skipPlate).map(r => planStation([r], missedOut(r, tago)))];
  const mins = plans.map(p => p.nextMin).filter((m): m is number => m !== null);
  return { sends: plans.flatMap(p => p.sends), nextMin: mins.length ? Math.min(...mins) : null };
}

/** The bus just missed, without a plate: of the alert's routes, the one bus at or a stop from the stop nearest to it (its own
 *  route first on a tie). Other routes' buses stay catchable. */
function missedOut(a: AlertRow, tago: Arrival[]): Arrival[] {
  const near = routesOf(a).map(r => rowAt(tago, r))
    .filter((t): t is Arrival => !!t && t.locationNo1 !== null && t.locationNo1 <= 1)
    .sort((x, y) => x.locationNo1! - y.locationNo1!)[0];
  return tago.map(t => (t === near ? withoutMissed(t) : t));
}
