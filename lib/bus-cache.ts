// Bus responses and the Vercel CDN. Off (default) during test deploys: live data is cached per server instance in memory, like
// the subway screens. On at launch (Vercel env BUS_CDN=1): the 2026-11-17 CDN headers. Plan: docs/superpowers/plans/2026-11-17-bus-memory-cache-switch.md
export type BusKind = 'stop' | 'arrivals' | 'positions' | 'seats' | 'stops' | 'line' | 'quota' | 'failed';

export const busCdn = () => process.env.BUS_CDN === '1';

const DAY = 'public, max-age=3600, s-maxage=86400'; // stop lists and route shapes, not live: CDN either way
const CDN: Record<BusKind, string> = {
  stop: 'public, s-maxage=20', arrivals: 'public, s-maxage=20', positions: 'public, s-maxage=10, stale-while-revalidate=10',
  seats: 'public, s-maxage=60', stops: DAY, line: DAY, quota: 'public, s-maxage=60', failed: 'public, s-maxage=10',
};

export function busHeaders(kind: BusKind, cdn: boolean): Record<string, string> {
  return cdn || CDN[kind] === DAY ? { 'Cache-Control': CDN[kind] } : {};
}
