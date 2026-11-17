// Seoul route-wide arrivals kept in this server's memory for 20 s (BUS_CDN off): shared by the route API (arrivals, Seoul map
// positions) and the stop API in the same instance, so a Seoul stop reads it without an HTTP round trip.
import type { Arrival } from './alert-logic.ts';
import type { BusPos } from './bus-position.ts';
import { memo } from './memo.ts';
import { screenQuota } from './quota.ts';
import { fetchSeoulRouteArrivals } from './seoul.ts';

type Copy = { data: Arrival[]; buses: BusPos[] };
/** 'limited' = today's quota refused the call, null = the API failed; neither is kept. */
export type RouteCopy = Copy | 'limited' | null;

export const makeRouteCopy = (fetchCopy: (routeId: string) => Promise<Copy | null>, spend: () => Promise<boolean>) =>
  memo<string, RouteCopy>(20_000, async id => ((await spend()) ? fetchCopy(id) : 'limited'), v => typeof v === 'object' && v != null);

export const seoulRouteCopy = makeRouteCopy(
  id => fetchSeoulRouteArrivals(id, process.env.DATA_GO_KR_SERVICE_KEY!),
  () => screenQuota.spend('seoul_route_arrival', 'screen'));
