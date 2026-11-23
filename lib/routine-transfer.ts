// 출퇴근 루틴 환승 (1단계): a leg may say where I get off and what I take next. Tapping 탔어요 on that ride copies this onto
// the ride, and the 하차 알림 adds which bus/train to catch there (one arrivals read, through the app's cached API). Pure.
import type { Arrival } from './alert-logic.ts';
import { PER_STOP_SEC } from './eta.ts';
import { LINES, SUBWAY_PER_STOP_SEC, secondsLeft, stationTitle, type SubwayLine } from './subway.ts';

export type TransferNext =
  | { kind: 'bus'; region: 'gg' | 'seoul'; stationId: string; stationName: string; routeId: string; routeName: string }
  | { kind: 'subway'; name: string; lineId: string; updn: string; heading: string };
/** off = where I get off the first ride (bus: its seq on the route; subway: seq null), with its place for the nearby list;
 *  walk = minutes from there to the next ride. */
export type Transfer = { off: { name: string; seq: number | null; lng: number; lat: number }; walk: number; next: TransferNext };

const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const digits = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && /^\d{1,12}$/.test(String(v));
const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const inKorea = (lng: unknown, lat: unknown) => typeof lng === 'number' && typeof lat === 'number' && lng > 124 && lng < 132 && lat > 33 && lat < 39;

/** The leg body's transfer at the API boundary: null = no transfer. first = what the leg rides before it. */
export function parseTransfer(b: any, first: { kind: 'bus'; staOrder: number } | { kind: 'subway'; name: string })
  : { ok: true; value: Transfer | null } | { ok: false; error: string } {
  if (b == null) return { ok: true, value: null };
  const bad = { ok: false as const, error: '갈아타는 정보가 올바르지 않아요.' };
  const o = b?.off, n = b?.next;
  if (!o || !n || !text(o.name, 40) || !inKorea(o.lng, o.lat)) return bad;
  if (first.kind === 'bus' ? !intIn(o.seq, first.staOrder + 1, 999) : o.seq != null || o.name === first.name) return { ok: false, error: '내리는 곳을 다시 골라 주세요.' };
  if (!intIn(b.walk, 1, 30)) return { ok: false, error: '갈아타러 걷는 시간은 1분에서 30분 사이로 정해 주세요.' };
  const off = { name: o.name, seq: first.kind === 'bus' ? o.seq : null, lng: o.lng, lat: o.lat };
  if (n.kind === 'bus') {
    if (!['gg', 'seoul'].includes(n.region) || !digits(n.stationId) || !text(n.stationName, 100) || !digits(n.routeId) || !text(n.routeName, 20)) return bad;
    return { ok: true, value: { off, walk: b.walk, next: { kind: 'bus', region: n.region, stationId: String(n.stationId), stationName: n.stationName,
      routeId: String(n.routeId), routeName: n.routeName } } };
  }
  if (n.kind !== 'subway' || !text(n.name, 30) || !Object.hasOwn(LINES, n.lineId) || !['상행', '하행', '내선', '외선'].includes(n.updn) || !text(n.heading, 30)) return bad;
  return { ok: true, value: { off, walk: b.walk, next: { kind: 'subway', name: n.name, lineId: n.lineId, updn: n.updn, heading: n.heading } } };
}

/** "당산역 2호선 홍대입구 방면", "염창역 6716번": what I change to. */
export const transferWhat = (n: TransferNext) =>
  n.kind === 'bus' ? `${n.stationName} ${n.routeName}번` : `${stationTitle(n.name)} ${LINES[n.lineId]?.name ?? ''} ${n.heading} 방면`;

/** Where the Worker reads the next ride's arrivals: the app's own cached APIs, shared with screens. */
export const nextUrl = (app: string, n: TransferNext) =>
  n.kind === 'bus' ? `${app}/api/stations/${n.region}/${n.stationId}/arrivals` : `${app}/api/subway/arrivals?name=${encodeURIComponent(n.name)}`;

/** Seconds from the 하차 알림 until I can stand at the next stop: the stops left before getting off, then the walk. */
export const readySec = (kind: 'bus' | 'subway', before: number, walk: number) => before * (kind === 'bus' ? PER_STOP_SEC : SUBWAY_PER_STOP_SEC) + walk * 60;

/** Arrival seconds of the next ride from its stop's arrivals (the app's /api/stations/…/arrivals or /api/subway/arrivals). */
export function nextSecs(n: TransferNext, data: { arrivals?: Arrival[]; lines?: SubwayLine[] } | null, now: number): number[] {
  if (n.kind === 'bus') return (data?.arrivals ?? []).filter(a => String(a.routeId) === n.routeId)
    .flatMap(a => [a.predictTimeSec1, a.predictTimeSec2]).filter((s): s is number => s !== null && s >= 0).sort((x, y) => x - y);
  return (data?.lines ?? []).filter(l => l.id === n.lineId).flatMap(l => l.directions).filter(d => d.updn === n.updn)
    .flatMap(d => d.trains).map(t => secondsLeft(t, now).sec).filter((s): s is number => s !== null).sort((x, y) => x - y);
}

const clock = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(11, 16); // KST HH:MM

/** The lines the 하차 알림 adds: what to change to, then the first bus/train I can make (a minute of slack, like leaveLine). */
export function transferText(t: Transfer, secs: number[], ready: number, now: number): string {
  const head = `🔁 갈아타기: ${transferWhat(t.next)} · 걸어서 ${t.walk}분`;
  if (!secs.length) return `${head}\n지금 오는 차 정보를 못 찾았어요`;
  const i = secs.findIndex(s => s >= ready - 60);
  if (i < 0) return `${head}\n지금 오는 차는 빠듯해요. 다음 차를 타세요`;
  const after = secs[i + 1];
  return `${head}\n${clock(now + secs[i] * 1000)} 차 타면 돼요 (${Math.max(1, Math.round(secs[i] / 60))}분 뒤)` + (after != null ? ` · 놓치면 ${clock(now + after * 1000)}` : '');
}
