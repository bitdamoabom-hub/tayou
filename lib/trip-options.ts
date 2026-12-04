// 길찾기 cards in one order (2026-11-27): straight rides and ways with changes, soonest there first. Used by lib/use-trip.ts.
import { catchSec, ROAD, sortKey, totalSec, type DirectOption } from './direct-route.ts';
import { distM } from './geo.ts';
import { nextUrl } from './routine-transfer.ts';
import { tripTiming, type TripTiming } from './transit-route.ts';
import type { Trip, TripLeg } from './transit-trips.ts';

export type WayTag = 'fast' | 'walk';
/** first: live seconds until the first ride I can catch (null = no live arrival); total: door to door (null = unknown, direct only);
 *  walk: seconds on foot in all; tags: 빠른 길 / 적게 걷기 (tagOptions). */
export type TripOption = { key: string; rides: (DirectOption | TripLeg)[]; first: number | null; total: number | null; estimated: boolean; walk: number; tags: WayTag[] }
  & ({ kind: 'direct'; o: DirectOption } | { kind: 'trip'; trip: Trip; timing: TripTiming });

const SAVE_WALK_SEC = 300;
/** Seconds on foot in all. */
const onFoot = (w: DirectOption | Trip) => ('legs' in w ? w.walkIn + w.legs.reduce((s, l) => s + l.walkAfter, 0) : w.walkIn + w.walkOut);
/** Ways worth riding: at least 5 min less on foot than walking all the way (walkAll; null = too far to walk). 12-04, user: 걸어서 3분인 곳에
 *  6분 걷고 버스 타고 7분 걷는 길이 나왔다. Walking times only, so a card never comes and goes with the live arrivals. */
export const worthRiding = <T extends DirectOption | Trip>(ways: T[], walkAll: number | null): T[] =>
  walkAll === null ? ways : ways.filter(w => walkAll - onFoot(w) >= SAVE_WALK_SEC);

type Secs = (b: Pick<DirectOption, 'board' | 'routes'>) => number[] | null;

/** secsOf: live arrival seconds at a ride's boarding stop (null = none yet). */
export function rankOptions(direct: DirectOption[], trips: Trip[], secsOf: Secs): TripOption[] {
  const d = direct.map(o => {
    const caught = catchSec(secsOf(o) ?? [], o.walkIn);
    const opt: TripOption = { kind: 'direct', o, key: o.key, rides: [o], first: caught, total: totalSec(o, caught), estimated: false, walk: onFoot(o), tags: [] };
    return { opt, at: sortKey(o, caught) };
  });
  const t = trips.map(trip => {
    const timing = tripTiming(trip.walkIn, trip.legs, trip.legs.map(secsOf));
    const opt: TripOption = { kind: 'trip', trip, timing, key: trip.key, rides: trip.legs, first: timing.first, total: timing.total, estimated: timing.estimated,
      walk: onFoot(trip), tags: [] };
    return { opt, at: timing.total };
  });
  return tagOptions([...d, ...t].sort((a, b) => a.at - b.at).map(x => x.opt));
}

/** Cards in order, soonest first: the first is 빠른 길, the one walking least (the sooner on a tie) 적게 걷기. One card: no tags. */
export function tagOptions(opts: TripOption[]): TripOption[] {
  if (opts.length < 2) return opts;
  const least = opts.reduce((b, o, i) => (o.walk < opts[b].walk ? i : b), 0);
  return opts.map((o, i) => ({ ...o, tags: [...(i === 0 ? ['fast' as const] : []), ...(i === least ? ['walk' as const] : [])] }));
}

/** direct: the ways without a change (null = not answered yet). None of them: the ways with changes may still be coming, so not done. */
export function tripPhase(asked: boolean, direct: readonly unknown[] | null, transferDone: boolean): 'idle' | 'finding' | 'done' {
  return !asked ? 'idle' : direct && (direct.length > 0 || transferDone) ? 'done' : 'finding';
}

/** Boarding-stop arrival URLs to poll: when one way is opened (Steps / Guide), only its own legs' stops are polled. */
export function tripPollUrls(direct: DirectOption[], trips: Trip[], focusKey: string | null = null): string[] {
  if (focusKey) {
    const d = direct.find(o => o.key === focusKey);
    if (d) return [nextUrl('', d.board)];
    const tr = trips.find(x => x.key === focusKey);
    if (tr) return [...new Set(tr.legs.map(l => nextUrl('', l.board)))];
  }
  return [...new Set([...direct.map(o => o.board), ...trips.flatMap(x => x.legs.map(l => l.board))].map(b => nextUrl('', b)))];
}

/** Parses 'HH:MM' (00:00–23:59) into minutes since midnight (0–1439); null for empty or invalid input. */
export function parseAtMinute(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = /^(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h >= 0 && h < 24 && min >= 0 && min < 60 ? h * 60 + min : null;
}

/** Epoch ms representing the departure clock: nowMs when leaving now, or KST HH:MM of today when a custom departure time is set. */
export function departBaseMs(at: string | null | undefined, nowMs: number): number {
  const min = parseAtMinute(at);
  if (min === null) return nowMs;
  const kstDayStart = Math.floor((nowMs + 9 * 3600_000) / 86_400_000) * 86_400_000 - 9 * 3600_000;
  return kstDayStart + min * 60_000;
}

export type TripFilter = 'all' | 'subway' | 'bus';

/** Filters ways by mode, and when barrier-free mode is on, orders least-walking ways first. */
export function filterTripOptions(opts: TripOption[], filter: TripFilter, accessible = false): TripOption[] {
  const list = filter === 'all' ? opts
    : opts.filter(o => o.rides.every(r => r.board.kind === filter));
  if (!accessible || list.length < 2) return list;
  return [...list].sort((a, b) => a.walk - b.walk);
}

const isRedBus = (name: string) => /^M\d+/i.test(name) || /^9\d{3}$/.test(name);

/** Approximate Seoul/Gyeonggi integrated T-money transit fare in KRW (adult card basis). null in Daejeon.
 *  shortcut: no Daejeon fares, sources disagree (2026-12-04); add them once 대전시 confirms. */
export function estimateFareKrw(o: TripOption): number | null {
  if (o.rides.some(r => (r.board.kind === 'bus' ? r.board.region === 'dj' : r.board.lineId === 'D1'))) return null;
  let base = 0, distKm = 0, extra = 0;
  let hasShinbundang = false, hasGtx = false;
  for (const r of o.rides) {
    let segM = 0;
    for (let i = 1; i < r.path.length; i++) {
      segM += distM({ lng: r.path[i - 1][0], lat: r.path[i - 1][1] }, { lng: r.path[i][0], lat: r.path[i][1] });
    }
    if (r.board.kind === 'subway') {
      base = Math.max(base, 1550);
      distKm += segM / 1000;
      if (r.board.lineId === '1077') hasShinbundang = true;
      if (r.board.lineId === '1032') hasGtx = true;
    } else {
      const busBase = isRedBus(r.board.routeName) ? 3000 : 1500;
      base = Math.max(base, busBase);
      distKm += (segM * ROAD) / 1000;
    }
  }
  if (!base) base = 1500;
  const over10 = Math.max(0, distKm - 10);
  const distFee = (over10 > 0 ? Math.ceil(Math.min(over10, 40) / 5) * 100 : 0)
    + (over10 > 40 ? Math.ceil((over10 - 40) / 8) * 100 : 0);
  if (hasShinbundang) extra += 1000;
  if (hasGtx) extra += 1650;
  return base + distFee + extra;
}
