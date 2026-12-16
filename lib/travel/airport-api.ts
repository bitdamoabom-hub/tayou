// Airport bus & AREX timetable / live API adapters (Mock-First + Env-Gated Live API).
// Official data.go.kr endpoints verified 2026-12:
//  1) BusInformation/getBusInfo  (t1ridelo, t2ridelo, t1wdayt, t1wt, t2wdayt, t2wt, adultfare)
//  2) AirportRailroadOperationInfo/getAirportRailroad  (trainCls: Dirc/Comm, depPlnDt, depActDt)
//  3) Existing Seoul subway realtime API (/api/subway/arrivals) handles AREX All-Stop live arrivals.
//  4) Existing Seoul bus realtime API (lib/seoul.ts) supports ICN T1 (arsId 92604) & T2 (arsId 92702).
import { kstClock, type TerminalId } from './geo-zone.ts';
import { DAY_ROUTES, N6701_SPEC, N6701_TIMES, BUS_6702_SPEC } from './icn-data.ts';

export const ICN_BUS_INFO_URL = 'https://apis.data.go.kr/B551177/BusInformation/getBusInfo';
export const ICN_AREX_INFO_URL = 'https://apis.data.go.kr/B551177/AirportRailroadOperationInfo/getAirportRailroad';
export const ICN_AREX_STN_CD: Record<TerminalId, string> = { T1: '100', T2: '110' };
export const ICN_SEOUL_BUS_ARS: Record<TerminalId, string> = { T1: '92604', T2: '92702' };

export type DepartureSlot = {
  id: 'express' | 'allstop' | 'bus_6001' | 'bus_6702' | 'bus_n6701';
  routeNo: string;
  platform: string;
  fareKrw: number;
  durationMin: number;
  nextTime: string | null;   // 'HH:MM' KST
  waitMin: number | null;    // minutes until next departure
  source: 'live' | 'schedule';
  runningNow: boolean;
  times: string[];           // full day/night timetable so client can recompute waitMin live every 30s without stale cache
};

export type AirportTransportSummary = {
  terminal: TerminalId;
  kstTime: string;
  liveEnabled: boolean;
  slots: Record<DepartureSlot['id'], DepartureSlot>;
};

/** Parse comma/space separated HHMM or HH:MM timetable strings returned by data.go.kr BusInformation. */
export function parseTimeList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const matches = String(raw).match(/\b(\d{1,2}):?(\d{2})\b/g) ?? [];
  const out: string[] = [];
  for (const m of matches) {
    const digits = m.replace(':', '').padStart(4, '0');
    const h = Number(digits.slice(0, 2));
    const min = Number(digits.slice(2, 4));
    if (h >= 0 && h <= 24 && min >= 0 && min <= 59) {
      out.push(`${String(h % 24).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    }
  }
  return [...new Set(out)].sort();
}

/** Generate regular HH:MM departure times between first and last (inclusive) with headwayMin. */
export function generateSchedule(first: string, last: string, headwayMin: number): string[] {
  if (!Number.isFinite(headwayMin) || headwayMin <= 0) return [];
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const start = toMin(first);
  const end = toMin(last);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  const out: string[] = [];
  for (let m = start; m <= end; m += headwayMin) {
    out.push(`${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return out;
}

/** Find next departure >= current KST minute (supports overnight schedules like N6701 crossing midnight). */
export function nextDepartureFromList(
  times: readonly string[],
  nowHour: number,
  nowMinute: number,
  overnight = false,
): { nextTime: string | null; waitMin: number | null } {
  if (!times.length) return { nextTime: null, waitMin: null };
  const nowM = nowHour * 60 + nowMinute;
  const parsed = times.map(t => {
    const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    return { t, m };
  });

  if (!overnight) {
    const hit = parsed.find(x => x.m >= nowM);
    if (!hit) return { nextTime: null, waitMin: null };
    return { nextTime: hit.t, waitMin: hit.m - nowM };
  }

  // Overnight window (e.g. 23:30, 01:35, 03:15, 04:20): compute shortest forward delta <= 6h
  let best: { t: string; wait: number } | null = null;
  for (const x of parsed) {
    let diff = x.m - nowM;
    if (diff < 0) diff += 1440;
    if (diff <= 360 && (!best || diff < best.wait)) best = { t: x.t, wait: diff };
  }
  return best ? { nextTime: best.t, waitMin: best.wait } : { nextTime: null, waitMin: null };
}

/** Parse data.go.kr BusInformation response items (verified live schema: busnumber="6001(동대문)", t1ridelo, t2ridelo, t1wdayt, t1wt, t2wdayt, t2wt, adultfare). */
export function parseIcnBusInfoResponse(
  json: unknown,
  terminal: TerminalId,
  isWeekend: boolean,
): Map<string, { platform: string; fareKrw: number; times: string[] }> {
  const out = new Map<string, { platform: string; fareKrw: number; times: string[] }>();
  const items = (json as any)?.response?.body?.items;
  const arr = Array.isArray(items) ? items : Array.isArray(items?.item) ? items.item : items?.item ? [items.item] : [];
  const pickNonEmpty = (...vals: unknown[]) => vals.map(v => String(v ?? '').trim()).find(Boolean) ?? '';
  for (const it of arr) {
    const rawNo = String(it.busnumber ?? it.busNo ?? '').trim();
    if (!rawNo) continue;
    // Normalize route numbers like "6001(동대문)" or "N6701(동대문(심야))" -> "6001", "N6701"
    const m = rawNo.match(/^(N?\d{3,4})/i);
    const no = m ? m[1].toUpperCase() : rawNo;
    const platform = String(terminal === 'T1' ? (it.t1ridelo ?? '') : (it.t2ridelo ?? '')).trim();
    const fare = Number(String(it.adultfare ?? '').replace(/[^\d]/g, ''));
    const rawTimes = terminal === 'T1'
      ? (isWeekend ? pickNonEmpty(it.t1wt, it.t1wdayt) : pickNonEmpty(it.t1wdayt, it.t1wt))
      : (isWeekend ? pickNonEmpty(it.t2wt, it.t2wdayt) : pickNonEmpty(it.t2wdayt, it.t2wt));
    const times = parseTimeList(rawTimes);
    if (!out.has(no) || times.length > (out.get(no)?.times.length ?? 0)) {
      out.set(no, { platform, fareKrw: Number.isFinite(fare) && fare > 0 ? fare : 0, times });
    }
  }
  return out;
}

/** Parse data.go.kr AirportRailroadOperationInfo response items (verified live schema: stnCd 100=T1 / 110=T2, trnClsfNm Dirc|Comm, drvSer <= 2 = Seoul-bound, planDptrDttm/accomDptrDttm). */
export function parseIcnArexResponse(json: unknown, terminal?: TerminalId): { expressTimes: string[]; allstopTimes: string[] } {
  const expressTimes: string[] = [];
  const allstopTimes: string[] = [];
  const items = (json as any)?.response?.body?.items;
  const arr = Array.isArray(items) ? items : Array.isArray(items?.item) ? items.item : items?.item ? [items.item] : [];
  const wantStn = terminal ? ICN_AREX_STN_CD[terminal] : null;
  for (const it of arr) {
    const stnCd = String(it.stnCd ?? it.stationCd ?? '').trim();
    if (wantStn && stnCd) {
      const legacyT1 = /\b(A10|T1|1T)\b/i.test(stnCd);
      const legacyT2 = /\b(A11|T2|2T)\b/i.test(stnCd);
      const match = stnCd === wantStn || (terminal === 'T1' && legacyT1) || (terminal === 'T2' && legacyT2);
      if (!match) continue;
    }
    // Keep only Seoul-bound departures (drvSer 1 at T2 or 1-2 at T1; ignore trains arriving from Seoul at drvSer >= 13)
    const ser = Number(it.drvSer);
    if (Number.isFinite(ser) && ser > 2) continue;
    const stopCd = String(it.stopDvsnCd ?? '').trim();
    if (stopCd && stopCd !== '1' && stopCd !== '2') continue;

    const cls = String(it.trnClsfNm ?? it.trainCls ?? '').trim();
    const dt = String(it.accomDptrDttm || it.planDptrDttm || it.depActDt || it.depPlnDt || '').replace(/[^\d]/g, '');
    if (dt.length < 12) continue;
    const hhmm = `${dt.slice(8, 10)}:${dt.slice(10, 12)}`;
    if (cls === 'Dirc') expressTimes.push(hhmm);
    else if (cls === 'Comm') allstopTimes.push(hhmm);
  }
  return {
    expressTimes: [...new Set(expressTimes)].sort(),
    allstopTimes: [...new Set(allstopTimes)].sort(),
  };
}

/** Recompute nextTime, waitMin, runningNow, and kstTime for an existing summary at `now` (prevents stale countdowns). */
export function refreshTransportAt(summary: AirportTransportSummary, now: Date = new Date()): AirportTransportSummary {
  const { hour, minute, hhmm } = kstClock(now);
  const recompute = (slot: DepartureSlot, overnight: boolean, maxRunningWaitMin: number): DepartureSlot => {
    const n = nextDepartureFromList(slot.times, hour, minute, overnight);
    return {
      ...slot,
      nextTime: n.nextTime,
      waitMin: n.waitMin,
      runningNow: n.waitMin !== null && n.waitMin <= maxRunningWaitMin,
    };
  };
  return {
    ...summary,
    kstTime: hhmm,
    slots: {
      express: recompute(summary.slots.express, false, 55),
      allstop: recompute(summary.slots.allstop, false, 25),
      bus_6001: recompute(summary.slots.bus_6001, false, 35),
      bus_6702: recompute(summary.slots.bus_6702, false, 55),
      bus_n6701: recompute(summary.slots.bus_n6701, true, 150),
    },
  };
}

/** Deterministic offline/fallback transport schedule summary for a terminal at `now`. */
export function buildFallbackTransport(terminal: TerminalId, now: Date = new Date()): AirportTransportSummary {
  const expList = generateSchedule(DAY_ROUTES.express.firstBus[terminal], DAY_ROUTES.express.lastBus[terminal], DAY_ROUTES.express.headwayMin);
  const allList = generateSchedule(DAY_ROUTES.allstop.firstBus[terminal], DAY_ROUTES.allstop.lastBus[terminal], DAY_ROUTES.allstop.headwayMin);
  const b6001List = generateSchedule(DAY_ROUTES.bus.firstBus[terminal], DAY_ROUTES.bus.lastBus[terminal], DAY_ROUTES.bus.headwayMin);
  const b6702List = generateSchedule(BUS_6702_SPEC.firstBus[terminal], BUS_6702_SPEC.lastBus[terminal], 40);
  const n6701List = [...N6701_TIMES[terminal]];

  const base: AirportTransportSummary = {
    terminal,
    kstTime: '00:00',
    liveEnabled: false,
    slots: {
      express: {
        id: 'express',
        routeNo: 'AREX Express',
        platform: DAY_ROUTES.express.gate[terminal],
        fareKrw: DAY_ROUTES.express.fareKrw[terminal],
        durationMin: DAY_ROUTES.express.durationMin[terminal],
        nextTime: null,
        waitMin: null,
        source: 'schedule',
        runningNow: false,
        times: expList,
      },
      allstop: {
        id: 'allstop',
        routeNo: 'AREX All-Stop',
        platform: DAY_ROUTES.allstop.gate[terminal],
        fareKrw: DAY_ROUTES.allstop.fareKrw[terminal],
        durationMin: DAY_ROUTES.allstop.durationMin[terminal],
        nextTime: null,
        waitMin: null,
        source: 'schedule',
        runningNow: false,
        times: allList,
      },
      bus_6001: {
        id: 'bus_6001',
        routeNo: '6001',
        platform: DAY_ROUTES.bus.gate[terminal],
        fareKrw: DAY_ROUTES.bus.fareKrw[terminal],
        durationMin: DAY_ROUTES.bus.durationMin[terminal],
        nextTime: null,
        waitMin: null,
        source: 'schedule',
        runningNow: false,
        times: b6001List,
      },
      bus_6702: {
        id: 'bus_6702',
        routeNo: '6702',
        platform: BUS_6702_SPEC.gate[terminal],
        fareKrw: BUS_6702_SPEC.fareKrw,
        durationMin: BUS_6702_SPEC.durationMin[terminal],
        nextTime: null,
        waitMin: null,
        source: 'schedule',
        runningNow: false,
        times: b6702List,
      },
      bus_n6701: {
        id: 'bus_n6701',
        routeNo: N6701_SPEC.routeNo,
        platform: N6701_SPEC.gate[terminal],
        fareKrw: N6701_SPEC.fareKrw,
        durationMin: N6701_SPEC.durationMin[terminal],
        nextTime: null,
        waitMin: null,
        source: 'schedule',
        runningNow: false,
        times: n6701List,
      },
    },
  };
  return refreshTransportAt(base, now);
}
