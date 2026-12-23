// "몇 시쯤 나가세요?" subway alerts: one leaving time instead of a window. Saved as an ordinary walk-time alert whose window starts then, so
// the Worker needs no new rule: it rings for the first train I can catch. Also the example and the boarding-time suggestion. Pure but logBoard's storage.
import type { KstNow } from './alert-logic.ts';
import { ARRIVING_SEC, canCatch, ringsIn } from './subway-alert-logic.ts';
import { secondsLeft, type SubwayTrain } from './subway.ts';

/** How long after the leaving time it keeps watching. It rings for the first train, so this only matters where trains are over 30 min apart. */
const LEAVE_MIN = 60;
const DAY_END = 23 * 60 + 59;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const leaveWindow = (time: string) => ({ startTime: time, endTime: hm(Math.min(mins(time) + LEAVE_MIN, DAY_END)) });
/** Made with a leaving time (older alerts have a hand-set window, and 정거장 전 ones no walk). */
export const isLeave = (a: { lead_min: number | null; start_time: string | null; end_time: string | null }) =>
  a.lead_min !== null && !!a.start_time && leaveWindow(a.start_time.slice(0, 5)).endTime === a.end_time?.slice(0, 5);

/** The time moved by some minutes within the day (the −/+ buttons). */
export const stepTime = (time: string, by: number) => hm(Math.min(DAY_END - 4, Math.max(0, mins(time) + by)));

/** "조금 일찍" / "조금 늦게": the whole window moved; null when it would leave the day. */
export function shiftWindow(a: { lead_min: number | null; start_time: string; end_time: string }, by: number): { startTime: string; endTime: string } | null {
  const s = mins(a.start_time) + by, e = mins(a.end_time) + by;
  if (s < 0 || s >= DAY_END) return null;
  return isLeave(a) ? leaveWindow(hm(s)) : e > DAY_END ? null : { startTime: hm(s), endTime: hm(e) };
}

/** The first guess: now while people commute, else the next commute. */
export function guessLeave(now: KstNow): string {
  const m = mins(now.time), near = hm(Math.floor(m / 5) * 5);
  return m >= 300 && m < 660 ? near : m >= 960 && m < 1260 ? near : m >= 660 && m < 960 ? '18:00' : '08:00';
}

/** What the alert would do with the trains coming now, by the Worker's own rule: the train I'd miss (minutes; 0 = soon), the one it waits for, and when it rings (0 = right away). */
export function leaveExample(trains: SubwayTrain[], leadMin: number, nowMs: number): { miss: number | null; train: number; ring: number } | null {
  const secs = trains.flatMap(t => { const s = secondsLeft(t, nowMs); return s.stale || s.sec === null ? [] : [t.arriving ? 0 : s.sec]; });
  const sec = secs.find(s => s > ARRIVING_SEC && canCatch(s, leadMin));
  if (sec === undefined) return null;
  const miss = secs.find(s => s < sec);
  return { miss: miss === undefined ? null : Math.floor(miss / 60), train: Math.max(1, Math.round(sec / 60)), ring: Math.ceil(ringsIn(sec, leadMin) / 60) };
}

// ---- "평일 6:40쯤 자주 타시네요": 탔어요 on a train, kept on this device only ----

export const BOARD_KEY = 'tayou.boardLog';
export type Board = { name: string; lineId: string; updn: string; heading: string; date: string; min: number; weekday: boolean };
type Way = Pick<Board, 'name' | 'lineId' | 'updn'>;
export const wayKey = (w: Way) => `ride:${w.name}|${w.lineId}|${w.updn}`;
const ago = (date: string, n: number) => new Date(Date.parse(date) - n * 86400_000).toISOString().slice(0, 10);

export function recordBoard(w: Way & { heading: string }, now: KstNow) {
  try {
    const log = JSON.parse(localStorage.getItem(BOARD_KEY) ?? '[]') as Board[];
    localStorage.setItem(BOARD_KEY, JSON.stringify([...(Array.isArray(log) ? log : []).filter(b => b.date >= ago(now.date, 29)),
      { name: w.name, lineId: w.lineId, updn: w.updn, heading: w.heading, date: now.date, min: mins(now.time), weekday: now.dayBit < 32 }]));
  } catch { /* private mode */ }
}

/** The same train way on 3+ weekdays of the last 14 days within 20 minutes of each other → when to leave for it (walk = minutes to the platform). */
export function suggestLeave(log: Board[], today: string, skip: string[], walk: (name: string) => number): (Way & { heading: string; time: string; walk: number }) | null {
  const recent = log.filter(b => b.weekday && b.date >= ago(today, 13) && !skip.includes(wayKey(b)));
  let best: { b: Board; days: number; at: number[] } | null = null;
  for (const b of recent) {
    const same = recent.filter(x => wayKey(x) === wayKey(b) && Math.abs(x.min - b.min) <= 20), days = new Set(same.map(x => x.date)).size;
    if (days >= 3 && (!best || days > best.days)) best = { b, days, at: same.map(x => x.min).sort((x, y) => x - y) };
  }
  if (!best) return null;
  const { b, at } = best, w = walk(b.name), leave = at[Math.floor((at.length - 1) / 2)] - w;
  return { name: b.name, lineId: b.lineId, updn: b.updn, heading: b.heading, walk: w, time: hm(Math.max(0, Math.floor(leave / 5) * 5)) };
}
