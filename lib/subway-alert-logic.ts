// Subway alerts: when one is due, and whether to send it now. Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4, §5.
import { LAST_MIN, nextIntervalMin, type Decision } from './alert-logic.ts';
import { WALK_SLACK_SEC } from './eta.ts';
import { isHoliday } from './holidays.ts';
import { clockText, minutesUntil } from './subway-tt.ts';
import { LINES, secondsLeft, stationTitle, type SubwayLine } from './subway.ts';
import { isExpressKind } from './subway-express.ts';

export type SubwayAlertRow = {
  id: number; name: string; lineId: string; updn: string; heading: string; kind: 'arrival' | 'last' | 'first';
  threshold: number | null; leadMin: number | null; days: number; startTime: string | null; endTime: string | null;
  active: boolean; lastNotifiedOn: string | null; skipHolidays: boolean;
  expressOnly: boolean; // arrival: only 급행/특급 trains count
};

const hms = (t: string) => (t.length === 5 ? t + ':00' : t);
export const lineName = (id: string) => LINES[id]?.name ?? id;

/** day = the service day (serviceDay). Last trains run on holidays too, so only arrival alerts rest then. */
export function isSubwayDue(a: SubwayAlertRow, day: { date: string; dayBit: number }, nowTime: string): boolean {
  if (!a.active || (a.days & day.dayBit) === 0 || a.lastNotifiedOn === day.date) return false;
  if (a.kind === 'last' || a.kind === 'first') return true;
  if (a.skipHolidays && isHoliday(day.date)) return false;
  return !!a.startTime && !!a.endTime && hms(a.startTime) <= nowTime && nowTime < hms(a.endTime);
}

export function decideSubwayLast(a: SubwayAlertRow, last: { time: string; dest: string } | null, nowTime: string): Decision {
  if (!last) return { notify: false, diff: null };
  const m = minutesUntil(last.time, nowTime);
  // +2: the cron looks once a minute and may run late; a little early beats missing it.
  if (m > 0 && m <= LAST_MIN + 2) {
    return { notify: true, plate: null,
      message: `🌙 ${lineName(a.lineId)} 막차가 ${Math.round(m)}분 뒤 떠나요 · ${clockText(last.time)} ${last.dest}행\n${stationTitle(a.name)} · ${a.heading} 방면` };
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
    const head = a.leadMin
      ? `🌅 ${lineName(a.lineId)} 첫차 ${clockText(first.time)} ${first.dest}행 · 걸어서 ${a.leadMin}분, 지금 나가세요`
      : `🌅 ${lineName(a.lineId)} 첫차가 ${Math.round(m)}분 뒤 떠나요 · ${clockText(first.time)} ${first.dest}행`;
    return { notify: true, plate: null, message: `${head}
${stationTitle(a.name)} · ${a.heading} 방면` };
  }
  return { notify: false, diff: m > 0 ? Math.ceil(m - target) : null };
}

/** Cron looks every 60 s; a train this close is already at the platform and can't be caught. */
export const ARRIVING_SEC = 30;
const LOOKAHEAD_SEC = 120;
/** Walk-time alerts plan as if the train came this much earlier than estimated (2026-11-18 sample: shifting 30 s took "1 min+
 *  early" from 3% to 0%). The message still shows the estimate, the same number the screen shows. */
export const EARLY_MARGIN_SEC = 30;

/**
 * Arrival alert at one station: the first catchable train of the alert's line and direction. leadMin (walk time) wins over the
 * stops threshold. nextMin = when to ask the realtime API again: 2 after a failed call, 10 when nothing comes that way.
 */
export function decideSubwayArrival(a: SubwayAlertRow, lines: SubwayLine[] | null, nowMs: number): Decision & { nextMin: number } {
  if (!lines) return { notify: false, diff: null, nextMin: 2 };
  const dir = lines.find(l => l.id === a.lineId)?.directions.find(d => d.updn === a.updn);
  const trains = (dir?.trains ?? []).filter(t => !a.expressOnly || isExpressKind(t.kind)).map(t => ({ t, s: secondsLeft(t, nowMs) }))
    .filter(x => !x.t.arriving && !x.s.stale && x.s.sec !== null && x.s.sec > ARRIVING_SEC);
  if (!trains.length) return { notify: false, diff: null, nextMin: 10 };
  const line = lineName(a.lineId), mins = (sec: number) => Math.max(1, Math.round(sec / 60));
  const tt = lines.find(l => l.id === a.lineId)?.timetable ? ' (시간표 기준)' : ''; // no real-time feed: no delays
  const wait = (diff: number | null) => ({ notify: false as const, diff, nextMin: nextIntervalMin(diff) });

  if (a.leadMin) {
    const lead = a.leadMin * 60;
    const early = (y: (typeof trains)[number]) => y.s.sec! - EARLY_MARGIN_SEC;
    const x = trains.find(y => early(y) >= lead - 60);
    if (!x) return wait(null);
    if (early(x) > lead + LOOKAHEAD_SEC) return wait(Math.ceil((early(x) - lead) / 60));
    return { notify: true, plate: x.t.no || null, nextMin: 0, // plate = train number: the push opens the 하차 picker for it
      message: `🚇 지금 나가면 딱 맞아요 · ${line}${a.expressOnly ? ' 급행' : ''} ${mins(x.s.sec!)}분 뒤 도착${tt}
${stationTitle(a.name)} · ${a.heading} 방면` };
  }
  const x = trains.find(y => y.t.stops !== null);
  if (!x || a.threshold === null) return wait(null);
  if (x.t.stops! > a.threshold) return wait(x.t.stops! - a.threshold);
  return { notify: true, plate: x.t.no || null, nextMin: 0,
    message: `🚇 ${line} ${a.heading} 방면 ${a.expressOnly ? '급행 ' : ''}열차가 ${x.t.stops}정거장 전이에요 (${mins(x.s.sec!)}분)
${stationTitle(a.name)}` };
}
