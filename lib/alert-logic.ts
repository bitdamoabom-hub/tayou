// Pure functions shared by the Next.js app and the Cloudflare Worker. No I/O here.

export type Arrival = {
  routeId: number; routeName: string; routeDestName: string; staOrder: number;
  locationNo1: number | null; predictTimeSec1: number | null; remainSeatCnt1: number | null; plateNo1: string | null;
  locationNo2: number | null; predictTimeSec2: number | null; remainSeatCnt2: number | null; plateNo2: string | null;
};

export type AlertRow = {
  id: number; routeId: number; routeName: string; stationName: string; threshold: 3 | 5;
  days: number; startTime: string; endTime: string; active: boolean; lastNotifiedOn: string | null;
  onceOn?: string | null; // one-off alert: only on this KST date (the Worker turns it off once sent)
};

export type KstNow = { date: string; dayBit: number; time: string };

export function kstNow(d: Date): KstNow {
  const k = new Date(d.getTime() + 9 * 3600_000);
  const iso = k.toISOString();
  const day = k.getUTCDay(); // 0=Sun
  return { date: iso.slice(0, 10), dayBit: day === 0 ? 64 : 1 << (day - 1), time: iso.slice(11, 19) };
}

const hms = (t: string) => (t.length === 5 ? t + ':00' : t);

export function isDue(a: AlertRow, now: KstNow): boolean {
  return a.active
    && (a.days & now.dayBit) !== 0
    && a.lastNotifiedOn !== now.date
    && (!a.onceOn || a.onceOn === now.date)
    && hms(a.startTime) <= now.time && now.time < hms(a.endTime);
}

/** "다음 버스 한 번만": today, from now for ONCE_MIN minutes (cut at 23:59). null right before midnight. */
export const ONCE_MIN = 60;
export function onceWindow(now: KstNow): { days: number; startTime: string; endTime: string } | null {
  const [h, m] = now.time.split(':').map(Number);
  const end = Math.min(h * 60 + m + ONCE_MIN, 23 * 60 + 59);
  const hm = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  return h * 60 + m < end ? { days: now.dayBit, startTime: hm(h * 60 + m), endTime: hm(end) } : null;
}

export type AlertStatus = 'off' | 'sent' | 'watching' | 'waiting' | 'ended';

/** What the alert is doing right now, for the UI: off, sent today, inside its window (the Worker is checking), or waiting for it. */
export function alertStatus(a: AlertRow, now: KstNow): AlertStatus {
  if (a.onceOn) { // one-off: sent (and turned off), checking, about to start, or over unsent
    if (a.lastNotifiedOn === a.onceOn) return 'sent';
    if (isDue(a, now)) return 'watching';
    return a.active && a.onceOn === now.date && now.time < hms(a.startTime) ? 'waiting' : 'ended';
  }
  if (!a.active) return 'off';
  if (a.lastNotifiedOn === now.date) return 'sent';
  return isDue(a, now) ? 'watching' : 'waiting';
}

/** Cron looks every 60s and Seoul/GBIS positions can jump 2 stops between looks: anything reaching the threshold within 2 min is announced now (one stop early beats one stop late). */
const LOOKAHEAD_SEC = 120;

export type Decision ={ notify: true; message: string } | { notify: false; remaining: number | null };

export function decide(a: AlertRow, arr: Arrival | undefined): Decision {
  if (!arr) return { notify: false, remaining: null };
  const buses = [
    { loc: arr.locationNo1, sec: arr.predictTimeSec1, seat: arr.remainSeatCnt1 },
    { loc: arr.locationNo2, sec: arr.predictTimeSec2, seat: arr.remainSeatCnt2 },
  ];
  // A bus 1 stop away arriving within a minute is too late to catch; judge the next one.
  const bus = buses.find(b => b.loc !== null && !(b.loc <= 1 && b.sec !== null && b.sec < 60));
  if (!bus || bus.loc === null) return { notify: false, remaining: null };
  const early = bus.loc > a.threshold;
  // Not there yet: announce now only if, at its current pace, it reaches the threshold before we look again.
  if (early && (bus.sec === null || (bus.loc - a.threshold) * (bus.sec / bus.loc) > LOOKAHEAD_SEC)) return { notify: false, remaining: bus.loc };
  const parts = [early ? `지금 ${bus.loc}정거장 전` : null, bus.sec !== null ? `약 ${Math.max(1, Math.round(bus.sec / 60))}분 후` : null,
    bus.seat !== null && bus.seat >= 0 ? `남은좌석 ${bus.seat}` : null].filter(Boolean);
  const detail = parts.length ? ` (${parts.join(' · ')})` : '';
  const where = early ? `곧 ${a.threshold}정거장 전이에요` : `${bus.loc}정거장 전이에요`;
  return { notify: true, message: `🚌 ${a.routeName}번이 ${where}${detail}\n${a.stationName}` };
}

/** Minutes until the next check, given (remaining stops − threshold); null = no bus coming. */
export function nextIntervalMin(diff: number | null): number {
  if (diff === null) return 5;
  if (diff <= 3) return 1;
  if (diff <= 8) return 2;
  return 4;
}

/** One station, one API result → which alerts to send and when to check again (null = nothing left to watch). */
export function planStation(alerts: AlertRow[], arrivals: Arrival[] | null): { sends: { alertId: number; message: string }[]; nextMin: number | null } {
  if (!arrivals) return { sends: [], nextMin: 1 };
  const sends: { alertId: number; message: string }[] = [];
  let nextMin: number | null = null;
  for (const a of alerts) {
    const d = decide(a, arrivals.find(r => r.routeId === a.routeId));
    if (d.notify) { sends.push({ alertId: a.id, message: d.message }); continue; }
    const m = nextIntervalMin(d.remaining === null ? null : d.remaining - a.threshold);
    nextMin = nextMin === null ? m : Math.min(nextMin, m);
  }
  return { sends, nextMin };
}

/** When to check a station again. Measured from the run's start, minus slack, so "1분 뒤" lands on the next cron tick
 * instead of seconds after it (which silently doubled the interval). */
export function nextCheckAt(runStartMs: number, nextMin: number): number {
  return runStartMs + nextMin * 60_000 - 15_000;
}
