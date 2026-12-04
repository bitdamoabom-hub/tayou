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
/** The Seoul network: 서울·경기·인천, and 천안·아산 where its trains end (신창 36.77). 청주 (36.64) is out. */
const CAP_BOX = { lng0: 125.9, lat0: 36.7, lng1: 127.9, lat1: 38.3 };
type At = { lat: number; lng: number };
const inBox = (b: typeof DJ_BOX) => (p: At) => p.lat >= b.lat0 && p.lat <= b.lat1 && p.lng >= b.lng0 && p.lng <= b.lng1;
export const inDaejeon = inBox(DJ_BOX);
const inCapital = inBox(CAP_BOX);
/** Added to a stop or station search (2026-12-05, user): someone in Daejeon gets Daejeon only, someone on the Seoul network never gets
 *  Daejeon; anyone else, or with no position, gets everything. me = where I am, never the map's centre. */
export const searchCity = (me: At | null) => (!me ? '' : inDaejeon(me) ? '&city=dj' : inCapital(me) ? '&city=cap' : '');
/** The same rule for places. */
export const placeShown = (me: At | null) => (p: At) => !me || (inDaejeon(me) ? inDaejeon(p) : !inCapital(me) || !inDaejeon(p));
