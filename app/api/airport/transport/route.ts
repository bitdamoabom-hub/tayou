import { NextResponse } from 'next/server';
import {
  buildFallbackTransport,
  ICN_AREX_INFO_URL,
  ICN_AREX_STN_CD,
  ICN_BUS_INFO_URL,
  parseIcnArexResponse,
  parseIcnBusInfoResponse,
  refreshTransportAt,
} from '@/lib/travel/airport-api.ts';
import { kstClock, type TerminalId } from '@/lib/travel/geo-zone.ts';

// Cache ONLY raw upstream timetable payloads (shared across T1 & T2 with in-flight dedup),
// and always compute nextTime / waitMin / kstTime fresh on every request so departed rides are never served!
const TTL_MS = 15 * 60_000;
let rawBusCache: { at: number; json: unknown } | null = null;
let rawBusInflight: Promise<unknown | null> | null = null;
const rawArexCache = new Map<string, { at: number; json: unknown }>();
const rawArexInflight = new Map<string, Promise<unknown | null>>();

async function fetchJsonSafe(url: string, timeoutMs = 4500): Promise<unknown | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getRawBus(key: string): Promise<unknown | null> {
  if (rawBusCache && Date.now() - rawBusCache.at < TTL_MS) return rawBusCache.json;
  if (!rawBusInflight) {
    // area=1 returns all 43 Seoul airport limousine routes (6001, 6702, N6701, etc.) in ~0.5 s
    rawBusInflight = fetchJsonSafe(`${ICN_BUS_INFO_URL}?serviceKey=${key}&area=1&numOfRows=100&pageNo=1&type=json`, 8000)
      .then(json => { if (json) rawBusCache = { at: Date.now(), json }; return json; })
      .finally(() => { rawBusInflight = null; });
  }
  return rawBusInflight;
}

async function getRawArex(key: string, kstDate: string, terminal: TerminalId): Promise<unknown | null> {
  const stnCd = ICN_AREX_STN_CD[terminal];
  const cacheKey = `${kstDate}:${stnCd}`;
  const hit = rawArexCache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.json;
  let inflight = rawArexInflight.get(cacheKey);
  if (!inflight) {
    inflight = fetchJsonSafe(`${ICN_AREX_INFO_URL}?serviceKey=${key}&drvDt=${kstDate}&stnCd=${stnCd}&type=json&numOfRows=500&pageNo=1`, 8000)
      .then(json => { if (json) rawArexCache.set(cacheKey, { at: Date.now(), json }); return json; })
      .finally(() => { rawArexInflight.delete(cacheKey); });
    rawArexInflight.set(cacheKey, inflight);
  }
  return inflight;
}

// GET /api/airport/transport?terminal=T1|T2
// Schedule-first by default; live data.go.kr Incheon Airport API calls activate
// ONLY when ICN_OPENAPI_LIVE=1 and DATA_GO_KR_SERVICE_KEY are explicitly set.
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('terminal')?.toUpperCase();
  const terminal: TerminalId = raw === 'T1' ? 'T1' : 'T2';
  const now = new Date();
  let summary = buildFallbackTransport(terminal, now);

  const liveFlag = process.env.ICN_OPENAPI_LIVE === '1';
  const key = process.env.DATA_GO_KR_SERVICE_KEY;

  if (liveFlag && key) {
    const { isWeekend } = kstClock(now);
    const kstDate = new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '');
    const [busJson, arexJson] = await Promise.all([getRawBus(key), getRawArex(key, kstDate, terminal)]);

    let anyLive = false;
    if (busJson) {
      const busMap = parseIcnBusInfoResponse(busJson, terminal, isWeekend);
      const applyBus = (slotId: 'bus_6001' | 'bus_6702' | 'bus_n6701', no: string) => {
        const b = busMap.get(no);
        if (!b) return;
        anyLive = true;
        if (b.platform) summary.slots[slotId].platform = b.platform;
        if (b.fareKrw > 0) summary.slots[slotId].fareKrw = b.fareKrw;
        if (b.times.length) {
          summary.slots[slotId].times = b.times;
          summary.slots[slotId].source = 'live';
        }
      };
      applyBus('bus_6001', '6001');
      applyBus('bus_6702', '6702');
      applyBus('bus_n6701', 'N6701');
    }

    if (arexJson) {
      const { expressTimes, allstopTimes } = parseIcnArexResponse(arexJson, terminal);
      if (expressTimes.length) {
        anyLive = true;
        summary.slots.express.times = expressTimes;
        summary.slots.express.source = 'live';
      }
      if (allstopTimes.length) {
        anyLive = true;
        summary.slots.allstop.times = allstopTimes;
        summary.slots.allstop.source = 'live';
      }
    }
    summary.liveEnabled = anyLive;
    summary = refreshTransportAt(summary, now);
  }

  return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
}
