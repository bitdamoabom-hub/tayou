// 출퇴근 루틴 세트 (subscribers, behind the launch switch): a set = 출근 leg + optional 퇴근 leg; each leg owns one "걸어서 N분"
// alert and, in its window, switches the home card (lib/routine.ts). Pure. Spec: docs/superpowers/specs/2026-11-18-routine-alerts-design.md
import { parseAlertInput, type AlertInput, type AlsoRoute } from './alert-input.ts';
import { parseSubwayAlertInput, type SubwayAlertInput } from './subway-alert-input.ts';
import { overlaps } from './routine.ts';
import { parseLegDest, parseTransfer, type LegDest, type Transfer } from './routine-transfer.ts';
import type { KstNow } from './alert-logic.ts';
import { tFor, type Lang } from './i18n/index.ts';

/** transfer: where I get off and what I take next (lib/routine-transfer.ts), null = straight there. */
export type Leg = ({ kind: 'bus'; alert: AlertInput } | { kind: 'subway'; alert: SubwayAlertInput }) & { transfer: Transfer | null; dest: LegDest | null }; // dest: a straight leg's end (null when changing)
export type RoutineSetInput = { go: Leg; back: Leg | null };
type Window = { days: number; startTime: string; endTime: string };
/** A leg as GET /api/routines/sets returns it (with what its alert watches). */
export type SetLeg = Window & {
  id: string; setNo: number; leg: 'go' | 'back'; label: string; skipHolidays: boolean; kind: 'bus' | 'subway'; target: string; pausedOn: string | null;
  walkMin: number | null; region: 'gg' | 'seoul' | null; stationId: string | null; stationName: string | null; routeId: string | null; routeName: string | null; staOrder: number | null;
  lineId: string | null; updn: string | null; heading: string | null; transfer: Transfer | null; dest?: LegDest | null;
  alsoRoutes?: AlsoRoute[]; // a bus leg's extra buses at the same stop
};

export const legWindow = (l: Leg): Window => ({ days: l.alert.days, startTime: l.alert.startTime!, endTime: l.alert.endTime! });
/** The routines.target of a leg: bus 'region:stationId', subway the station name (same keys as the old routines). */
export const legTarget = (l: Leg) => (l.kind === 'bus' ? `${l.alert.region}:${l.alert.stationId}` : l.alert.name);

function parseLeg(b: any, lang: Lang): { ok: true; value: Leg } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (!b || typeof b !== 'object' || !b.alert || typeof b.alert !== 'object') return { ok: false, error: tr('err.bad') };
  if (b.alert.leadMin == null) return { ok: false, error: tr('err.walkSet') };
  if (b.kind === 'bus') {
    const p = parseAlertInput({ ...b.alert, kind: 'arrival', minSeats: null }, lang);
    if (!p.ok) return p;
    const first = { kind: 'bus', staOrder: p.value.staOrder } as const, t = parseTransfer(b.transfer, first, lang), e = parseLegDest(b.dest, first, lang);
    return !t.ok ? t : !e.ok ? e : { ok: true, value: { kind: 'bus', alert: p.value, transfer: t.value, dest: t.value ? null : e.value } };
  }
  if (b.kind === 'subway') {
    const p = parseSubwayAlertInput({ ...b.alert, kind: 'arrival', threshold: null, expressOnly: false }, lang);
    if (!p.ok) return p;
    const first = { kind: 'subway', name: p.value.name } as const, t = parseTransfer(b.transfer, first, lang), e = parseLegDest(b.dest, first, lang);
    return !t.ok ? t : !e.ok ? e : { ok: true, value: { kind: 'subway', alert: p.value, transfer: t.value, dest: t.value ? null : e.value } };
  }
  return { ok: false, error: tr('err.bad') };
}

/** Body { go: { kind, alert }, back?: { kind, alert } | null } at the API boundary; alert = the bus or subway alert body. */
export function parseRoutineSet(b: any, lang: Lang = 'ko'): { ok: true; value: RoutineSetInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (!b || typeof b !== 'object') return { ok: false, error: tr('err.bad') };
  const go = parseLeg(b.go, lang);
  if (!go.ok) return go;
  if (b.back == null) return { ok: true, value: { go: go.value, back: null } };
  const back = parseLeg(b.back, lang);
  if (!back.ok) return back;
  if (overlaps(legWindow(go.value), legWindow(back.value))) return { ok: false, error: tr('err.legOverlap') };
  return { ok: true, value: { go: go.value, back: back.value } };
}

const soon = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분 뒤 도착`);

/** The alerts tab header: when to leave for the first catchable bus or train (a minute of slack, like the Worker). */
export function leaveLine(secs: number[], walkSec: number): { big: string; sub: string; leaveIn: number | null; arriveIn: number | null } {
  const walk = `걸어서 ${Math.round(walkSec / 60)}분`;
  if (!secs.length) return { big: '지금 오는 차 정보가 없어요', sub: walk, leaveIn: null, arriveIn: null };
  const i = secs.findIndex(s => s >= walkSec - 60);
  if (i < 0) return { big: '이번 건 어려워요', sub: `가장 빠른 차 ${soon(secs[0])} · ${walk}`, leaveIn: null, arriveIn: null };
  const leave = secs[i] - walkSec;
  return { big: leave <= 60 ? '지금 나가세요' : `${Math.round(leave / 60)}분 뒤 나가세요`, sub: `${i ? '다음 차 ' : ''}${soon(secs[i])} · ${walk}`,
    leaveIn: Math.max(0, leave), arriveIn: secs[i] };
}

type LegDay = Window & { skipHolidays: boolean; pausedOn: string | null };
const on = (l: LegDay, date: string, dayBit: number, holiday: boolean) => (l.days & dayBit) !== 0 && !(holiday && l.skipHolidays) && l.pausedOn !== date;

/** The leg whose window holds now (start inclusive, end exclusive), skipping one paused today. */
export function activeLeg<T extends LegDay>(legs: T[], now: KstNow, holiday: boolean): T | null {
  const t = now.time.slice(0, 5);
  return legs.find(l => on(l, now.date, now.dayBit, holiday) && l.startTime <= t && t < l.endTime) ?? null;
}

/** The next leg to start within a week (today only if it hasn't started yet). days = 0 today, 1 tomorrow… */
export function nextLeg<T extends LegDay>(legs: T[], now: Date, holiday: (date: string) => boolean): { leg: T; date: string; days: number } | null {
  const sorted = [...legs].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let d = 0; d <= 7; d++) {
    const k = new Date(now.getTime() + 9 * 3600_000 + d * 86400_000);
    const date = k.toISOString().slice(0, 10), wd = k.getUTCDay(), bit = wd === 0 ? 64 : 1 << (wd - 1);
    const time = d ? '' : k.toISOString().slice(11, 16);
    const leg = sorted.find(l => on(l, date, bit, holiday(date)) && l.startTime > time);
    if (leg) return { leg, date, days: d };
  }
  return null;
}
