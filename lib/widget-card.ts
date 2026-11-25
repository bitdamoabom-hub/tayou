// Android widget / lock-screen card: the server decides what to show, the app only draws it. Pure.
import { kstNow, type Arrival } from './alert-logic.ts';
import { hasInfo, pickMyBus } from './my-bus.ts';
import type { RouteStop } from './bus-position.ts';
import type { SubwayDirection, SubwayTrain } from './subway.ts';

export type TrackCell = 'stop' | 'bus' | 'gap' | 'mine';
export type Position = { stopsAway: number | null; nowName: string | null; track: TrackCell[] };
export type WidgetRow = { mode: 'bus' | 'subway'; title: string; place: string; times: string[]; // "08:12", at most 3, the first is big
  position: Position; leaveAt: string | null; url: string };
export type WidgetCard = { at: string; rows: WidgetRow[] }; // at = reference time "08:05" (KST)

const MAX_TIMES = 3, FULL_TRACK = 4; // the track is at most 5 cells

const hhmm = (ms: number) => kstNow(new Date(ms)).time.slice(0, 5);

/** Bus → my stop as cells; same shortening idea as stripShape, capped at 5 cells. */
export function trackCells(stopsAway: number | null): TrackCell[] {
  if (stopsAway === null) return [];
  if (stopsAway > FULL_TRACK) return ['bus', 'gap', 'stop', 'stop', 'mine'];
  if (stopsAway === 0) return ['bus'];
  return ['bus', ...Array<TrackCell>(stopsAway - 1).fill('stop'), 'mine'];
}

// Already past = that one can't be caught on foot: say nothing rather than "나가세요" at a time gone by.
const leave = (firstMs: number | undefined, walkMin: number | null, now: Date) =>
  firstMs === undefined || walkMin === null || firstMs - walkMin * 60_000 < now.getTime() ? null : hhmm(firstMs - walkMin * 60_000);

export function busRow(arrivals: Arrival[], stops: RouteStop[], pick: { region: string; id: string; routeId: number | null; pinned?: number; place: string; walkMin: number | null }, now: Date): WidgetRow | null {
  // No route chosen: what the home card shows (★ route, else the soonest bus).
  const a = pick.routeId === null ? pickMyBus(arrivals, pick, [])?.arrival : arrivals.find(x => x.routeId === pick.routeId && hasInfo(x));
  if (!a) return null;
  const ms = [a.predictTimeSec1, a.predictTimeSec2].filter((s): s is number => s !== null).map(s => now.getTime() + s * 1000);
  const loc = a.locationNo1;
  return {
    mode: 'bus', title: a.routeName, place: pick.place, times: ms.slice(0, MAX_TIMES).map(hhmm),
    position: { stopsAway: loc, nowName: loc === null ? null : stops.find(s => s.seq === a.staOrder - loc)?.name ?? null, track: trackCells(loc) },
    leaveAt: leave(ms[0], pick.walkMin, now), url: `/buses?stop=${pick.region}:${pick.id}`,
  };
}

export function subwayRow(trains: SubwayTrain[], pick: { name: string; lineId: string; updn: string; place: string; walkMin: number | null }, now: Date): WidgetRow | null {
  const timed = trains.flatMap(t => { const s = t.sched ?? t.rawSec; return s === null ? [] : [{ t, ms: t.at + s * 1000 }]; }).sort((x, y) => x.ms - y.ms);
  if (!timed.length) return null;
  const first = timed[0].t;
  const away = /(\d+)정거장 전/.exec(first.status);
  const stopsAway = away ? Number(away[1]) : first.stops;
  return {
    mode: 'subway', title: pick.name, place: pick.place, times: timed.slice(0, MAX_TIMES).map(x => hhmm(x.ms)),
    position: { stopsAway, nowName: first.now || null, track: trackCells(stopsAway) },
    leaveAt: leave(timed[0].ms, pick.walkMin, now), url: `/subway?station=${encodeURIComponent(pick.name)}`,
  };
}

/** The trains still to come in one direction, or (no direction chosen) in the direction of the soonest train; place = its heading. */
export function liveTrains(dirs: SubwayDirection[], updn: string, now: Date): { place: string; trains: SubwayTrain[] } | null {
  const eta = (t: SubwayTrain) => { const s = t.sched ?? t.rawSec; return s === null ? null : t.at + s * 1000; };
  const live = dirs.filter(d => !updn || d.updn === updn)
    .map(d => ({ place: d.heading, trains: d.trains.filter(t => (eta(t) ?? -1) >= now.getTime()) }));
  const soon = (d: { trains: SubwayTrain[] }) => Math.min(...d.trains.map(t => eta(t)!), Infinity);
  return live.sort((a, b) => soon(a) - soon(b))[0] ?? null;
}
