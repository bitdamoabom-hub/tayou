// 하차 알림: the train I'm on, one push as it comes into my station, or 1~3 stops before it. Plan: docs/superpowers/plans/2026-11-17-subway-ride-alert.md
// Pure: the graph and segment times come from the caller (lib/subway-line-source.ts on Vercel, the JSON files in the Worker).
import { route, type Graph } from './subway-graph.ts';
import { dwellSec, eta, trainId, WAITS_SEC, type LiveTrain } from './subway-live.ts';
import type { Times } from './subway-segments.ts';
import { idsOf } from './subway-eta.ts';
import { LINES, STALE_SEC, SUBWAY_PER_STOP_SEC } from './subway.ts';
import { servicesFor, type ExpressService, type ExpressServices } from './subway-express.ts';
import { tFor, type Lang } from './i18n/index.ts';
import { stationName } from './station-names.ts';
import { josa } from './bus-ride.ts';

/** Stops before my station to be told: 0 = 당역. Keep in sync with subway_rides_before_check (db/053). */
export type Before = 0 | 1 | 2 | 3;

/** pos: the train's row the arrival is counted from (keepPos). */
export type RideRow = { trainNo: string; updn: string; trigger: string; dest: string; destName: string; seenAt: number; expiresAt: number; pos: LiveTrain | null };
type Where = { lineId: string; updn: string; board: string; term: string; express: boolean; special?: boolean | null }; // station names as the arrival feed gives them; special = 특급

const LOST_MS = 5 * 60_000;
/** 당역: told this long before the train is due (user, 12-24). The feed shows 진입 5~30 s late, so waiting for it would ring as the doors open. */
export const ARRIVE_LEAD_SEC = 60;
const SHORT_RUN_SEC = 90; // the feed's lag could land the push as the doors open
const LONG_STOP_MS = 150_000;

/** statnId of a station on this line, by our name or the real-time feed's name. */
const findId = (g: Graph, lineId: string, name: string) => idsOf(g, lineId, name)[0] ?? null;
/** Which stations this train stops at: all (local), the services that fit (lines with per-service lists), or the line's union. */
type Stops = (id: string) => boolean;
const ALL: Stops = () => true;
const union = (g: Graph): Stops => id => g.express.includes(id);
/** every = only stops all fitting services make (a push early rather than late when the feed can't say which one runs). */
const ofServices = (g: Graph, ss: ExpressService[], every: boolean): Stops => id =>
  ss[every ? 'every' : 'some'](s => s.stops.includes(g.stations[id].name));
const stopsOn = (path: string[], stops: Stops) => path.filter((id, i) => i === 0 || i === path.length - 1 || stops(id));
/** Services stopping at all of the known stops (the terminal too, when listed: 인천 tells 동두천-인천 from 용산-동인천), dropping
 *  the terminal, then the first stop, when none does. [] = none fits; null = line not listed. */
const fitting = (svc: ExpressServices, lineId: string, special: boolean | null, first: string | null, last: string, term: string | undefined) => {
  const tries = [[first, last, term], [first, last], [last, term], [last]].map(t => t.filter((n): n is string => !!n));
  for (const names of tries) { const ss = servicesFor(svc, lineId, special, names); if (!ss || ss.length) return ss; }
  return [];
};
const nameOf = (g: Graph, id: string | null) => (id ? g.stations[id]?.name : undefined);
/** The services the express I'm on may be running: they stop at my station. null = a local, or a line without per-service lists. */
const myServices = (r: Pick<RideRow, 'dest' | 'destName'>, tr: LiveTrain, g: Graph, svc: ExpressServices) =>
  tr.express ? fitting(svc, tr.line, null, null, nameOf(g, r.dest) ?? r.destName, nameOf(g, tr.term)) : null;

/** The stops this train makes after boarding, up to its terminal; sure = every service it may be running stops there.
 *  A boarding stop no service lists falls back to all services of that kind. null if the graph doesn't know the way. */
export function stopsAhead(g: Graph, w: Where, svc: ExpressServices = {}): { name: string; sure: boolean }[] | null {
  const board = findId(g, w.lineId, w.board), term = findId(g, w.lineId, w.term);
  const path = board && term ? route(g, board, term, w.updn, term) : null;
  if (!board || !path || path.length < 2) return null;
  const fit = w.express ? fitting(svc, w.lineId, w.special ?? null, null, g.stations[board].name, nameOf(g, term)) : null;
  const ss = fit && !fit.length ? servicesFor(svc, w.lineId, w.special ?? null, []) : fit;
  const sure = !w.express ? ALL : ss?.length ? ofServices(g, ss, true) : union(g);
  return stopsOn(path, !w.express ? ALL : ss?.length ? ofServices(g, ss, false) : union(g)).slice(1)
    .map((id, i, a) => ({ name: g.stations[id].name, sure: i === a.length - 1 || sure(id) }));
}

/** Every station ahead of board going updn, any train (루틴 환승: where I may get off), in order, branches after the trunk;
 *  stops at the first repeat (circle lines). null when the graph doesn't know the station. */
export function stationsAhead(g: Graph, lineId: string, board: string, updn: string, max = 80): string[] | null {
  const start = findId(g, lineId, board);
  if (!start) return null;
  const seen = new Set([start]), names: string[] = [], queue = [start];
  while (queue.length && names.length < max) {
    for (const id of g.next[`${queue.shift()}|${updn}`] ?? []) {
      if (seen.has(id)) continue;
      seen.add(id); queue.push(id);
      const n = g.stations[id]?.name;
      if (n && !names.includes(n)) names.push(n);
    }
  }
  return names;
}

/** The stop whose arrival fires the push: `before` stops ahead of dest (0 = dest itself). More than the ride has comes down to the
 *  first stop after boarding; the `before` returned is the one that holds. */
export function planRide(g: Graph, times: Times, w: Where & { dest: string; before: Before }, svc: ExpressServices = {}, lang: Lang = 'ko'):
  { board: string; dest: string; trigger: string; destName: string; before: Before } | { error: string } {
  const tr = tFor(lang);
  const board = findId(g, w.lineId, w.board), dest = findId(g, w.lineId, w.dest), term = findId(g, w.lineId, w.term);
  if (!board || !dest) return { error: tr('err.stationInfo') };
  if (board === dest) return { error: tr('err.afterBoard') };
  const path = route(g, board, dest, w.updn, term ?? dest);
  if (!path) return { error: tr('err.onlyTo', { name: stationName(w.term, lang) }) };
  const ss = w.express ? fitting(svc, w.lineId, w.special ?? null, g.stations[board].name, g.stations[dest].name, nameOf(g, term)) : null;
  if (w.express && (ss ? !ss.length : !g.express.includes(dest))) return { error: tr('err.exNoStop', { name: stationName(w.dest, lang) }) };
  const stops = stopsOn(path, !w.express ? ALL : ss ? ofServices(g, ss, true) : union(g));
  const most = stopsOn(path, !w.express ? ALL : ss ? ofServices(g, ss, false) : union(g)).length - 1; // stops after boarding, counting the unsure ones
  const before = Math.min(w.before, most - 1) as Before;
  let ti = Math.max(0, stops.length - 1 - before);
  const runTo = (from: string) => path.slice(path.indexOf(from)).reduce((s, id, i, p) => (i ? s + (times.run[`${p[i - 1]}>${id}`] ?? SUBWAY_PER_STOP_SEC) : 0), 0);
  if (before > 0 && ti > 0 && runTo(stops[ti]) < SHORT_RUN_SEC) ti--;
  return { board, dest, trigger: stops[ti], destName: g.stations[dest].name, before };
}

/** The row to count the arrival from: the first stamp of the train's last step. The feed stamps one step again and again (3·4호선, 신분당선: over half of
 *  them) and 출발 late, so rows of the same stop don't move it on, except 도착 after 진입, the 출발 after a long wait, and any 출발 where locals
 *  usually wait for an express: on weekdays a fifth to a half of them go straight on (9호선 가양·동작·송파나루). */
export function keepPos(pos: LiveTrain | null, tr: LiveTrain | undefined, times: Times): LiveTrain | null {
  if (!pos || !tr) return tr ?? pos;
  const next = tr.st !== pos.st || (pos.sttus === '3' && tr.sttus !== '3') || (pos.sttus === '0' && tr.sttus === '1')
    || (pos.sttus !== '2' && tr.sttus === '2' && (tr.t - pos.t > LONG_STOP_MS || dwellSec(times, tr.st, tr.updn, tr.express) > WAITS_SEC));
  return next ? tr : pos;
}

/** 신분당선 stamps every row "now", and 도착 stays up 96 s (2026-12-25): a train first seen counts as there for half of that. */
const FIRST_SEEN_SEC: Record<string, number> = { '1077': 48 };
/** 5호선 sends each 도착 once, 41 s late (median). One under 25 s old is a train left over in the feed, stamped again every 13 s: #5197 stood at 상일동
 *  all of 2026-12-25 and the stations after it said "1.7분". 0.7% of the looks at real trains are that fresh; they are back in the next.
 *  Only 5호선 had any, and on 7호선 (도착 29 s late) this made alerts a minute late. */
const leftOver = (tr: LiveTrain, now: number) => tr.line === '1005' && tr.sttus === '1' && now - tr.t < 25_000;
/** keepPos for a whole feed. kept = what the caller remembers between looks, by trainId; train numbers repeat daily, so not for long. */
export const keepAll = (kept: Map<string, LiveTrain>, rows: LiveTrain[], times: Times, now = Date.now()): LiveTrain[] => rows.filter(tr => !leftOver(tr, now)).map(tr => {
  const old = kept.get(trainId(tr)), first = { ...tr, t: tr.t - (FIRST_SEEN_SEC[tr.line] ?? 0) * 1000 };
  const p = old && tr.t - old.t < STALE_SEC * 1000 ? keepPos(old, tr, times)! : first;
  kept.set(trainId(tr), p);
  return { ...p, miss: tr.miss };
});

/** One Worker round for a ride. tr = the train in the position feed now. Notify when it is due at my station within ARRIVE_LEAD_SEC, by r.pos and the
 *  timetable (the feed may be late or have lost it), or when the feed shows it at the trigger stop or past it. */
export function rideDecision(r: RideRow, tr: LiveTrain | undefined, g: Graph, now: number, times: Times, svc: ExpressServices = {}): 'notify' | 'lost' | 'expire' | 'wait' {
  if (now > r.expiresAt) return 'expire'; // train numbers repeat daily
  if (r.pos) {
    const ss = myServices(r, r.pos, g, svc), stops = !r.pos.express ? ALL : ss?.length ? ofServices(g, ss, true) : union(g);
    const e = eta(r.pos, r.dest, g, times, stops);
    // Still at a platform with another stop before mine: waiting (a line's first station, held for an express), so the timetable doesn't count.
    const waiting = tr && (tr.sttus === '0' || tr.sttus === '1') && stopsOn(route(g, tr.st, r.dest, r.updn, tr.term) ?? [], stops).length > 2;
    if (e && !waiting && r.pos.t + (e.sec - ARRIVE_LEAD_SEC) * 1000 <= now) return 'notify';
  }
  if (!tr) return now - r.seenAt > LOST_MS ? 'lost' : 'wait';
  if (tr.st === r.trigger) return tr.sttus === '3' ? 'wait' : 'notify'; // '3' = left the stop before, not here yet
  return (route(g, r.trigger, tr.st, r.updn, tr.term)?.length ?? 0) >= 2 ? 'notify' : 'wait';
}

/** What the 탑승 화면 shows of my train: the stops it still makes and when it is due at my station. waiting = at a platform with another stop before
 *  mine, so the due time can slip. there = at my station or past it. null = the graph can't tell. */
export type RideLook = { there: true } | { there?: undefined; stops: number; due: number; waiting: boolean };
export function rideLook(dest: string, tr: LiveTrain, g: Graph, times: Times, svc: ExpressServices = {}): RideLook | null {
  if (tr.st === dest && (tr.sttus === '1' || tr.sttus === '2')) return { there: true };
  const ss = myServices({ dest, destName: g.stations[dest].name }, tr, g, svc), stops = !tr.express ? ALL : ss?.length ? ofServices(g, ss, true) : union(g);
  const e = eta(tr, dest, g, times, stops);
  if (!e) return (route(g, dest, tr.st, tr.updn, tr.term)?.length ?? 0) >= 2 ? { there: true } : null;
  const way = route(g, tr.st, dest, tr.updn, tr.term); // null: a 성수 train going on round, counted by eta
  const n = way ? stopsOn(way, stops).length - 1 + (tr.sttus === '3' ? 1 : 0) : e.stops;
  return { stops: n, due: tr.t + e.sec * 1000, waiting: (tr.sttus === '0' || tr.sttus === '1') && n > 1 };
}

/** The push text, counting the stops left from where the train is now. */
export function rideMessage(r: RideRow, tr: LiveTrain | undefined, g: Graph, svc: ExpressServices = {}, lang: Lang = 'ko'): string {
  const t = tFor(lang), dest = stationName(r.destName, lang);
  if (!tr) return t('push.ride.lost', { dest });
  const left = route(g, tr.st, r.dest, r.updn, tr.term);
  if (tr.st === r.dest ? tr.sttus === '2' : (route(g, r.dest, tr.st, r.updn, tr.term)?.length ?? 0) >= 2 && !left) return t('push.ride.past', { dest: lang === 'ko' ? dest + josa(dest) : dest });
  const ss = myServices(r, tr, g, svc);
  const ways = !tr.express ? [ALL] : ss?.length ? ss.map(s => ofServices(g, [s], true)) : [union(g)];
  const counts = new Set(ways.map(w => (left ? stopsOn(left, w).length - 1 : 0) + (tr.sttus === '3' ? 1 : 0)));
  const [n] = counts, here = r.trigger === r.dest && n > 0; // 당역, told on the way in
  if (counts.size > 1 || (here && (n > 1 || tr.sttus === '0' || tr.sttus === '1'))) return t('push.ride.soon', { dest });
  if (here) return t('push.ride.here', { dest });
  return n <= 0 ? t('push.ride.now', { dest }) : n === 1 ? t('push.ride.next', { dest }) : t('push.ride.n', { n, dest });
}

export type RideInput = Where & { trainNo: string; dest: string; before: Before };
const name = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 30;

/** The POST /api/subway/rides body. */
export function parseRideInput(b: any, lang: Lang = 'ko'): { ok: true; value: RideInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (!b || typeof b !== 'object' || !Object.hasOwn(LINES, b.lineId) || !['상행', '하행', '내선', '외선'].includes(b.updn)
    || typeof b.trainNo !== 'string' || !/^[A-Za-z0-9]{1,12}$/.test(b.trainNo) || typeof b.express !== 'boolean'
    || ![undefined, 0, 1, 2, 3].includes(b.before) || !name(b.board) || !name(b.dest) || !name(b.term) || ![undefined, true, false].includes(b.special)) return { ok: false, error: tr('err.bad') };
  const { lineId, updn, trainNo, board, dest, term, express, before = 0 } = b;
  return { ok: true, value: { lineId, updn, trainNo, board, dest, term, express, before, special: b.special ?? null } };
}

/** Station name → the lines (subwayIds) the graph has there: 환승역 badges for the 루틴 환승 picker. */
export function linesByName(g: Graph): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const s of Object.values(g.stations)) if (!m.get(s.name)?.includes(s.line)) m.set(s.name, [...(m.get(s.name) ?? []), s.line]);
  return m;
}
