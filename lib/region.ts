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

/** Around every Daejeon stop (2026-12-05: 36.126–36.619, 127.212–127.580; the next stop north is at 36.9). Takes in 계룡 and part of 세종. */
export const DJ_BOX = { lng0: 127.21, lat0: 36.12, lng1: 127.59, lat1: 36.63 };
export const inDaejeon = (p: { lat: number; lng: number }) => p.lat >= DJ_BOX.lat0 && p.lat <= DJ_BOX.lat1 && p.lng >= DJ_BOX.lng0 && p.lng <= DJ_BOX.lng1;
/** Added to a stop or station search: someone in Daejeon gets Daejeon only (2026-12-05, user). me = where I am, never the map's centre. */
export const searchCity = (me: { lat: number; lng: number } | null) => (me && inDaejeon(me) ? '&city=dj' : '');
