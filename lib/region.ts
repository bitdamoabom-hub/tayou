// The cities we serve and how their ids are stored. Pure, no imports: screens, API routes and the Worker share it.
// Gyeonggi (GBIS) and Seoul ids stay 9 digits as they are. A new city's ids can be the same numbers as theirs (and bus_route_stops has
// no region), so they are kept as 12 digits: TAGO's 2-digit city code, then the city's own id padded to 10.
export type Region = 'gg' | 'seoul' | 'dj';
export const REGIONS: Region[] = ['gg', 'seoul', 'dj'];
export const isRegion = (v: unknown): v is Region => REGIONS.includes(v as Region);

/** "<region>:<stop id>" from a link or a query. */
export function stopKeyOf(v: string | null | undefined): { region: Region; id: string } | null {
  const [, region, id] = /^([a-z]+):(\d{6,12})$/.exec(v ?? '') ?? [];
  return isRegion(region) ? { region, id } : null;
}

/** The region whose arrivals a stop shows: an id in both Seoul and Gyeonggi is one stop, read from Seoul. */
export const regionOf = (regions: string[]): Region => (regions.includes('seoul') ? 'seoul' : isRegion(regions[0]) ? regions[0] : 'gg');

export const DJ_CITY = 25; // TAGO cityCode
const BASE = 1e10;
export const djId = (src: string | number) => DJ_CITY * BASE + Number(src);
export const djSrc = (id: string | number) => String(Number(id) % BASE);
export const isDaejeonId = (id: string | number) => /^25\d{10}$/.test(String(id));

/** TAGO's id ("GGB228000677", "DJB8003054") → ours; NaN for a city we don't have. */
export function fromTagoId(v: unknown): number {
  const [, city, n] = /^(GGB|DJB)(\d+)$/.exec(String(v)) ?? [];
  return city === 'GGB' ? Number(n) : city === 'DJB' ? djId(n) : NaN;
}
export const toTagoId = (id: number | string) => (isDaejeonId(id) ? `DJB${djSrc(id)}` : `GGB${id}`);
