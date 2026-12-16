// Live real-time position & arrival summarizer for Incheon Airport -> Seoul Station limousine buses.
// Powered by Seoul TOPIS (ws.bus.go.kr) via existing lib/bus-position.ts + lib/seoul.ts (50k+50k = 100k/day quota, 20s server cache).
import type { Arrival } from '../alert-logic.ts';
import type { BusPos, RouteStop } from '../bus-position.ts';
import type { TerminalId } from './geo-zone.ts';

export type AirportBusRouteNo = '6001' | '6702' | 'N6701';

export type AirportBusMeta = {
  routeNo: AirportBusRouteNo;
  routeId: string;
  t2StationId: string;
  t1StationId: string;
  t2ArsId: string;
  t1ArsId: string;
  t2Seq: number;
  t1Seq: number;
  seoulSeq: number;
  totalStopsFallback: number;
};

export const AIRPORT_BUS_META: Record<AirportBusRouteNo, AirportBusMeta> = {
  '6001': {
    routeNo: '6001',
    routeId: '100100412',
    t2StationId: '161000612',
    t1StationId: '161000535',
    t2ArsId: '92702',
    t1ArsId: '92604',
    t2Seq: 1,
    t1Seq: 2,
    seoulSeq: 24,
    totalStopsFallback: 62,
  },
  '6702': {
    routeNo: '6702',
    routeId: '100100573',
    t2StationId: '161000612',
    t1StationId: '161000535',
    t2ArsId: '92702',
    t1ArsId: '92604',
    t2Seq: 1,
    t1Seq: 2,
    seoulSeq: 19,
    totalStopsFallback: 59,
  },
  'N6701': {
    routeNo: 'N6701',
    routeId: '122000004',
    t2StationId: '161000612',
    t1StationId: '161000535',
    t2ArsId: '92702',
    t1ArsId: '92604',
    t2Seq: 1,
    t1Seq: 2,
    seoulSeq: 17,
    totalStopsFallback: 36,
  },
};

export function parseAirportBusRoute(raw: string | null | undefined): AirportBusRouteNo {
  const clean = (raw ?? '').trim().toUpperCase();
  if (clean === '6702') return '6702';
  if (clean === 'N6701') return 'N6701';
  return '6001';
}

export type LiveBusStatus =
  | 'arriving'       // right at user's terminal platform
  | 'en_route_t1'    // left T2, currently driving to T1
  | 'at_t2_waiting'  // waiting/boarding at T2 B1 starting platform
  | 'turning_around' // returning from Seoul into Incheon Airport (공항입구JC / T1 3F / T2 3F)
  | 'in_service'     // active buses on route, none immediately near airport yet
  | 'no_bus';        // 0 buses currently running (e.g. outside service hours)

export type AirportBusLiveSummary = {
  routeNo: AirportBusRouteNo;
  routeId: string;
  terminal: TerminalId;
  live: boolean;
  updatedAt: number;
  runningCount: number;
  approachingCount: number;
  atT2Count: number;
  atT1Count: number;
  headingSeoulCount: number;
  etaMin: number | null;
  status: LiveBusStatus;
  nearestStopName: string | null;
  nearestStopsAway: number | null;
  nearestPlateTail: string | null;
  busTarget: {
    routeId: string;
    routeName: string;
    stationId: string;
    staOrder: number;
    stopName: string;
  };
};

const plateTail = (plate: string | null | undefined): string | null => {
  if (!plate) return null;
  const m = plate.match(/(\d{4})$/);
  return m ? m[1] : plate.slice(-4);
};

/** Build a fallback (non-live) summary with exact BusTarget so the route sheet always works. */
export function buildOfflineBusLive(routeNo: AirportBusRouteNo, terminal: TerminalId, now = Date.now()): AirportBusLiveSummary {
  const meta = AIRPORT_BUS_META[routeNo];
  return {
    routeNo,
    routeId: meta.routeId,
    terminal,
    live: false,
    updatedAt: now,
    runningCount: 0,
    approachingCount: 0,
    atT2Count: 0,
    atT1Count: 0,
    headingSeoulCount: 0,
    etaMin: null,
    status: 'no_bus',
    nearestStopName: null,
    nearestStopsAway: null,
    nearestPlateTail: null,
    busTarget: {
      routeId: meta.routeId,
      routeName: meta.routeNo,
      stationId: terminal === 'T1' ? meta.t1StationId : meta.t2StationId,
      staOrder: terminal === 'T1' ? meta.t1Seq : meta.t2Seq,
      stopName: terminal === 'T1' ? 'Incheon Airport T1 (1F)' : 'Incheon Airport T2 (B1)',
    },
  };
}

/** Pure summarizer turning live Seoul bus positions + route stops + station arrival into traveler-friendly airport status. */
export function summarizeAirportBusLive(input: {
  routeNo: AirportBusRouteNo;
  terminal: TerminalId;
  buses: readonly BusPos[];
  stops: readonly RouteStop[];
  stationArrivals?: readonly Arrival[];
  now?: number;
}): AirportBusLiveSummary {
  const { routeNo, terminal, buses, stops, stationArrivals = [], now = Date.now() } = input;
  const meta = AIRPORT_BUS_META[routeNo];
  const base = buildOfflineBusLive(routeNo, terminal, now);
  const stopMap = new Map<number, RouteStop>(stops.map(s => [s.seq, s]));
  const totalStops = stops.length > 0 ? Math.max(...stops.map(s => s.seq)) : meta.totalStopsFallback;
  const approachStartSeq = Math.max(meta.seoulSeq + 1, totalStops - 10);

  const atT2 = buses.filter(b => b.seq === meta.t2Seq);
  const atT1 = buses.filter(b => b.seq === meta.t1Seq);
  const approaching = buses
    .filter(b => b.seq >= approachStartSeq && b.seq <= totalStops)
    .sort((a, b) => b.seq - a.seq); // closest to turnaround (highest seq) first
  const headingSeoul = buses.filter(b => b.seq > meta.t1Seq && b.seq <= meta.seoulSeq);

  // Check station arrival feed (especially valuable at T1 where traTime1 gives exact T2 -> T1 seconds!).
  const matchingArr = stationArrivals.find(
    a => String(a.routeId) === meta.routeId || a.routeName.toUpperCase() === meta.routeNo,
  );
  let etaMin: number | null = null;
  if (matchingArr?.predictTimeSec1 != null && Number.isFinite(matchingArr.predictTimeSec1) && matchingArr.predictTimeSec1 > 0) {
    etaMin = Math.max(1, Math.round(matchingArr.predictTimeSec1 / 60));
  }

  let status: LiveBusStatus = buses.length > 0 ? 'in_service' : 'no_bus';
  let nearestStopName: string | null = null;
  let nearestStopsAway: number | null = null;
  let nearestPlateTail: string | null = null;

  if (terminal === 'T1') {
    const arrivingAtT1 = atT1.find(b => b.at);
    if (arrivingAtT1) {
      status = 'arriving';
      nearestStopName = stopMap.get(arrivingAtT1.seq)?.name ?? 'Incheon Airport T1 (1F)';
      nearestStopsAway = 0;
      nearestPlateTail = plateTail(arrivingAtT1.plate);
      if (etaMin === null) etaMin = 1;
    } else if (atT2.length > 0) {
      // At least one bus is at/leaving T2 B1 heading to T1 (1 stop away!).
      const lead = atT2[0];
      status = 'en_route_t1';
      nearestStopName = stopMap.get(lead.seq)?.name ?? 'Incheon Airport T2 (B1)';
      nearestStopsAway = 1;
      nearestPlateTail = plateTail(lead.plate);
    } else if (approaching.length > 0) {
      const lead = approaching[0];
      status = 'turning_around';
      nearestStopName = stopMap.get(lead.seq)?.name ?? null;
      nearestStopsAway = Math.max(1, totalStops - lead.seq + 2);
      nearestPlateTail = plateTail(lead.plate);
    } else if (matchingArr?.nowName1) {
      nearestStopName = matchingArr.nowName1;
      nearestStopsAway = matchingArr.locationNo1;
    }
  } else {
    // T2 is seq 1 (starting platform): show buses waiting/boarding at T2 OR closest returning bus into the airport!
    if (atT2.length > 0) {
      const lead = atT2[0];
      status = 'at_t2_waiting';
      nearestStopName = stopMap.get(lead.seq)?.name ?? 'Incheon Airport T2 (B1)';
      nearestStopsAway = 0;
      nearestPlateTail = plateTail(lead.plate);
    } else if (approaching.length > 0) {
      const lead = approaching[0];
      status = 'turning_around';
      nearestStopName = stopMap.get(lead.seq)?.name ?? null;
      nearestStopsAway = Math.max(1, totalStops - lead.seq + 1);
      nearestPlateTail = plateTail(lead.plate);
    }
  }

  return {
    ...base,
    live: true,
    updatedAt: now,
    runningCount: buses.length,
    approachingCount: approaching.length,
    atT2Count: atT2.length,
    atT1Count: atT1.length,
    headingSeoulCount: headingSeoul.length,
    etaMin,
    status,
    nearestStopName,
    nearestStopsAway,
    nearestPlateTail,
  };
}
