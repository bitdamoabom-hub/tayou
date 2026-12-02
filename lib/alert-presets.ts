// Smart defaults, day/time presets, and human-readable summary for alert forms. Pure.
import { DEFAULT_STOPS, kstNow, LAST_MIN, onceWindow } from './alert-logic.ts';
import { FIRST_MIN } from './subway-alert-logic.ts';
import { dayText } from './alerts-client.ts';
import type { Tr } from './i18n/index.ts';

/** True when a 1-tap "N stops away" alert makes sense (bus isn't already within N stops or arriving in <2 min). */
export function canQuickOnceBus(loc1: number | null, sec1: number | null, threshold = DEFAULT_STOPS): boolean {
  if (loc1 !== null && loc1 <= threshold) return false;
  if (sec1 !== null && sec1 < 120) return false;
  return true;
}

export type DayPreset = 'weekdays' | 'daily' | 'weekends';
export const DAY_PRESETS: Record<DayPreset, number> = { weekdays: 31, daily: 127, weekends: 96 };

export function dayPresetOf(days: number): DayPreset | null {
  if (days === 31) return 'weekdays';
  if (days === 127) return 'daily';
  if (days === 96) return 'weekends';
  return null;
}

export type TimePreset = 'once' | 'commute' | 'leave' | 'custom';
export const TIME_PRESET_RANGE: Record<'commute' | 'leave', { startTime: string; endTime: string }> = {
  commute: { startTime: '07:30', endTime: '09:00' },
  leave: { startTime: '18:00', endTime: '19:30' },
};

export const ROUTINE_TIME_PRESETS = {
  go: [
    { startTime: '07:00', endTime: '08:30' },
    { startTime: '07:30', endTime: '09:00' },
    { startTime: '08:00', endTime: '09:30' },
  ],
  back: [
    { startTime: '17:30', endTime: '19:00' },
    { startTime: '18:00', endTime: '19:30' },
    { startTime: '18:30', endTime: '20:00' },
  ],
} as const;

const hm = (totalMin: number) => `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;

/** Sensible default window & days for a brand-new alert based on current KST time. */
export function smartWindow(now: Date, kind: 'arrival' | 'last' | 'first' = 'arrival'): {
  days: number; startTime: string; endTime: string; preset: Exclude<TimePreset, 'once'>;
} {
  if (kind === 'last') return { days: 127, startTime: '21:00', endTime: '23:59', preset: 'custom' };
  if (kind === 'first') return { days: 31, startTime: '05:00', endTime: '06:30', preset: 'custom' };
  const k = kstNow(now);
  const [h, m] = k.time.split(':').map(Number);
  const mins = h * 60 + m;
  const days = (k.dayBit & 96) !== 0 ? 127 : 31; // on weekend, default daily so it works today too
  if (mins >= 5 * 60 && mins < 10 * 60 + 30) return { days, ...TIME_PRESET_RANGE.commute, preset: 'commute' };
  if (mins >= 16 * 60 && mins < 21 * 60) return { days, ...TIME_PRESET_RANGE.leave, preset: 'leave' };
  const start = Math.min(Math.floor(mins / 5) * 5, 23 * 60);
  const end = Math.min(start + 60, 23 * 60 + 59);
  return { days, startTime: hm(start), endTime: hm(end), preset: 'custom' };
}

export function timePresetOf(startTime: string, endTime: string, once = false): TimePreset {
  if (once) return 'once';
  if (startTime === TIME_PRESET_RANGE.commute.startTime && endTime === TIME_PRESET_RANGE.commute.endTime) return 'commute';
  if (startTime === TIME_PRESET_RANGE.leave.startTime && endTime === TIME_PRESET_RANGE.leave.endTime) return 'leave';
  return 'custom';
}

export function onceEndTime(now: Date): string | null {
  return onceWindow(kstNow(now))?.endTime ?? null;
}

export type SummaryOpts = {
  mode: 'bus' | 'subway';
  kind: 'arrival' | 'last' | 'first';
  name: string;
  once?: boolean;
  onceUntil?: string | null;
  days: number;
  skipHolidays?: boolean;
  startTime: string;
  endTime: string;
  threshold?: number | null;
  leadMin?: number | null;
};

/** One-line plain-language preview of when this alert will actually ring. */
export function buildAlertSummary(o: SummaryOpts, t: Tr): string {
  const when = o.kind === 'last'
    ? t('alerts.when.last', { n: LAST_MIN })
    : o.kind === 'first'
      ? (o.leadMin ? t('alerts.when.walk', { n: o.leadMin }) : t('alerts.when.firstMin', { n: FIRST_MIN }))
      : o.leadMin
        ? t('alerts.when.walk', { n: o.leadMin })
        : t('alerts.when.stops', { n: o.threshold ?? 3 });

  if (o.once) {
    return t('alerts.sum.once', { until: o.onceUntil ?? '', name: o.name, when });
  }
  const day = dayText(o.days, t) + (o.skipHolidays && o.kind === 'arrival' ? ` (${t('alerts.sum.noHol')})` : '');
  if (o.kind === 'last' || o.kind === 'first') {
    return t('alerts.sum.special', { day, name: o.name, when });
  }
  return t('alerts.sum.regular', { day, start: o.startTime, end: o.endTime, name: o.name, when });
}
