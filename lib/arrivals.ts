// The alert Worker's own call for a Seoul or Gyeonggi stop: both return the same Arrival shape.
import type { Arrival } from './alert-logic.ts';
import { fetchArrivals } from './gbis.ts';
import { fetchSeoulArrivals } from './seoul.ts';

/** Daily quota counter name per region (api_usage.api). */
export const ARRIVAL_API: Record<'gg' | 'seoul', string> = { gg: 'gbis_arrival', seoul: 'seoul_arrival' };

/** gg uses the 9-digit stationId; seoul uses the stop's arsId (stations.mobile_no). hedgeMs: see lib/http.ts (screens only). */
export function fetchStationArrivals(region: 'gg' | 'seoul', stationId: string, mobileNo: string | null, key: string, hedgeMs?: number): Promise<Arrival[] | null> {
  if (region === 'seoul') return mobileNo ? fetchSeoulArrivals(mobileNo.trim(), key, hedgeMs) : Promise.resolve(null);
  return fetchArrivals(Number(stationId), key, hedgeMs);
}
