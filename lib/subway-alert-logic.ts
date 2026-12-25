// Subway alerts: when one is due, and whether to send it now. Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §5.
import { LAST_MIN, nextIntervalMin, type Decision } from './alert-logic.ts';
import { WALK_SLACK_SEC } from './eta.ts';
import { isHoliday } from './holidays.ts';
import { clockText, minutesUntil } from './subway-tt.ts';
import { LINES, secondsLeft, type SubwayLine } from './subway.ts';
import { isExpressKind } from './subway-express.ts';
import { tFor, type Lang, type Tr } from './i18n/index.ts';
import { lineName as lineLabel, stationLabel, stationName } from './station-names.ts';

export type SubwayAlertRow = {
  id: number; name: string; lineId: string; updn: string; heading: string; kind: 'arrival' | 'last' | 'first';
  threshold: number | null; leadMin: number | null; days: number; startTime: string | null; endTime: string | null;
  active: boolean; lastNotifiedOn: string | null; skipHolidays: boolean;
  expressOnly: boolean; // arrival: only 급행/특급 trains count
  onceOn?: string | null; // one-off: only on this service day (the Worker turns it off once sent)
  lang?: Lang; // the owner's push language (users.lang; the Worker fills it)
};

const hms = (t: string) => (t.length === 5 ? t + ':00' : t);
export const lineName = (id: string) => LINES[id]?.name ?? id;
/** The push's wording in the owner's language: line, station and direction names translated (Korean stays as it was). */
const words = (a: SubwayAlertRow) => {
  const lang = a.lang ?? 'ko', t = tFor(lang);
  return { t, line: lineLabel(lineName(a.lineId), lang), dest: (n: string) => stationName(n, lang),
    place: `${stationLabel(a.name, lang)} · ${t('alerts.toward', { name: stationName(a.heading, lang) })}`, station: stationLabel(a.name, lang) };
};

/** day = the service day (serviceDay). Last trains run on holidays too, so only arrival alerts rest then. */
export function isSubwayDue(a: SubwayAlertRow, day: { date: string; dayBit: number }, nowTime: string): boolean {
  if (!a.active || (a.days & day.dayBit) === 0 || a.lastNotifiedOn === day.date) return false;
  if (a.onceOn && a.onceOn !== day.date) return false;
  if (a.kind === 'last' || a.kind === 'first') return true;
  if (a.skipHolidays && !a.onceOn && isHoliday(day.date)) return false;
  return !!a.startTime && !!a.endTime && hms(a.startTime) <= nowTime && nowTime < hms(a.endTime);
}

export function decideSubwayLast(a: SubwayAlertRow, last: { time: string; dest: string } | null, nowTime: string): Decision {
  if (!last) return { notify: false, diff: null };
  const m = minutesUntil(last.time, nowTime);
  // +2: the cron looks once a minute and may run late; a little early beats missing it.
  if (m > 0 && m <= LAST_MIN + 2) {
    const w = words(a);
    return { notify: true, plate: null,
      message: `${w.t('push.sub.last', { line: w.line, n: Math.round(m), time: clockText(last.time), dest: w.dest(last.dest) })}\n${w.place}` };
  }
  return { notify: false, diff: m > 0 ? Math.ceil(m - LAST_MIN) : null };
}

/** 첫차: leadMin (walk) set → "지금 나가세요" at walk + slack before it leaves; else FIRST_MIN before. Never the evening before
 *  (minutesUntil puts the first train in the past then). */
export const FIRST_MIN = 15;
export function decideSubwayFirst(a: SubwayAlertRow, first: { time: string; dest: string } | null, nowTime: string): Decision {
  if (!first) return { notify: false, diff: null };
  const m = minutesUntil(first.time, nowTime);
  const target = a.leadMin ? a.leadMin + WALK_SLACK_SEC / 60 : FIRST_MIN;
  if (m > 0 && m <= target + 2) {
    const w = words(a), at = { line: w.line, time: clockText(first.time), dest: w.dest(first.dest) };
    const head = a.leadMin ? w.t('push.sub.firstWalk', { ...at, n: a.leadMin }) : w.t('push.sub.first', { ...at, n: Math.round(m) });
    return { notify: true, plate: null, message: `${head}\n${w.place}` };
  }
  return { notify: false, diff: m > 0 ? Math.ceil(m - target) : null };
}

/** Cron looks every 60 s; a train this close is already at the platform and can't be caught. */
export const ARRIVING_SEC = 30;
const LOOKAHEAD_SEC = 120;
/** Walk-time alerts plan as if the train came this much earlier than estimated (2026-11-18 sample: shifting 30 s took "1 min+
 *  early" from 3% to 0%). The message still shows the estimate, the same number the screen shows. */
export const EARLY_MARGIN_SEC = 30;
/** A walk-time alert's train: still catchable leaving now (a minute's grace), and the seconds until it is time to ring for it (0 = now). */
export const canCatch = (sec: number, leadMin: number) => sec - EARLY_MARGIN_SEC >= leadMin * 60 - 60;
export const ringsIn = (sec: number, leadMin: number) => Math.max(0, sec - EARLY_MARGIN_SEC - leadMin * 60 - LOOKAHEAD_SEC);

const bare = (name: string) => name.replace(/\(.*|지선$|역$/g, '');
/** False for a train that ends at this station while its line goes on (사당 하행: 44% of trains, 2026-12-25). A 2호선 train for 성수 goes round again. */
export const canBoard = (a: Pick<SubwayAlertRow, 'name' | 'lineId' | 'heading'>, dest: string) =>
  bare(dest) !== bare(a.name) || bare(a.heading) === bare(a.name) || (a.lineId === '1002' && dest === '성수');

/**
 * Arrival alert at one station: the first catchable train of the alert's line and direction. leadMin (walk time) wins over the
 * stops threshold. nextMin = when to ask the realtime API again.
 */
export function decideSubwayArrival(a: SubwayAlertRow, lines: SubwayLine[] | null, nowMs: number): Decision & { nextMin: number } {
  if (!lines) return { notify: false, diff: null, nextMin: 1 };
  const dir = lines.find(l => l.id === a.lineId)?.directions.find(d => d.updn === a.updn);
  const trains = (dir?.trains ?? []).filter(t => (!a.expressOnly || isExpressKind(t.kind)) && canBoard(a, t.dest)).map(t => ({ t, s: secondsLeft(t, nowMs) }))
    .filter(x => !x.t.arriving && !x.s.stale && x.s.sec !== null && x.s.sec > ARRIVING_SEC);
  if (!trains.length) return { notify: false, diff: null, nextMin: 1 };
  const w = words(a), t: Tr = w.t, mins = (sec: number) => Math.max(1, Math.round(sec / 60));
  const tt = lines.find(l => l.id === a.lineId)?.timetable ? t('push.sub.tt') : ''; // no real-time feed: no delays
  const wait = (diff: number | null) => ({ notify: false as const, diff, nextMin: nextIntervalMin(diff) });

  if (a.leadMin) {
    const x = trains.find(y => canCatch(y.s.sec!, a.leadMin!));
    if (!x) return wait(null);
    if (ringsIn(x.s.sec!, a.leadMin) > 0) return wait(Math.ceil((x.s.sec! - EARLY_MARGIN_SEC) / 60 - a.leadMin));
    return { notify: true, plate: x.t.no || null, nextMin: 0, // plate = train number: the push opens the 하차 picker for it
      message: `${t('push.sub.leave', { line: w.line, ex: a.expressOnly ? t('push.sub.exAfter') : '', n: mins(x.s.sec!), tt })}\n${w.place}` };
  }
  const x = trains.find(y => y.t.stops !== null);
  if (!x || a.threshold === null) return wait(null);
  if (x.t.stops! > a.threshold) return wait(x.t.stops! - a.threshold);
  return { notify: true, plate: x.t.no || null, nextMin: 0,
    message: `${t('push.sub.away', { line: w.line, heading: w.dest(a.heading), ex: a.expressOnly ? t('push.sub.exBefore') : '', n: x.t.stops!, m: mins(x.s.sec!) })}\n${w.station}` };
}
