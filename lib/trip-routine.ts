// 길찾기 결과(TripOption) → 출퇴근 루틴 만들기(RoutineBuilder) 초기값 변환. 순수 로직.
import { MAX_ALSO } from './alert-logic.ts';
import type { SetLeg } from './routine-set.ts';
import type { Transfer } from './routine-transfer.ts';
import type { TripOption } from './trip-options.ts';

export type BusLegSeqs = {
  boardSeq: number;
  offSeq: number | null;
  also?: { routeId: string; routeName: string; staOrder: number }[];
};

const clampWalk = (sec: number) => Math.min(30, Math.max(1, Math.round(sec / 60)));

/** Routines support straight rides (1 leg) and single-transfer commutes (2 legs). */
export const canPrefillRoutine = (o: TripOption) => o.rides.length === 1 || o.rides.length === 2;

/** Builds a 'go' SetLeg prefill from a 1–2 leg TripOption; busSeqs holds each bus leg's resolved stop orders. */
export function tripToRoutinePrefill(o: TripOption, busSeqs: Map<number, BusLegSeqs>): SetLeg | null {
  if (!canPrefillRoutine(o)) return null;
  const r0 = o.rides[0], r1 = o.rides[1] ?? null;
  const walkIn = o.kind === 'direct' ? o.o.walkIn : o.trip.walkIn;
  const walkMin = clampWalk(walkIn);

  let transfer: Transfer | null = null;
  if (r1) {
    const offSeq0 = r0.board.kind === 'bus' ? (busSeqs.get(0)?.offSeq ?? null) : null;
    if (r0.board.kind === 'bus') {
      const s0 = busSeqs.get(0);
      if (!s0 || offSeq0 === null || offSeq0 <= s0.boardSeq) return null;
    }
    const offSeq1 = r1.board.kind === 'bus' ? (busSeqs.get(1)?.offSeq ?? null) : null;
    const walkAfter = o.kind === 'trip' ? o.trip.legs[0].walkAfter : 0;
    transfer = {
      off: { name: r0.off.name, seq: offSeq0, lng: r0.off.lng, lat: r0.off.lat },
      walk: Math.min(30, Math.max(1, Math.ceil(walkAfter / 60))),
      next: r1.board,
      dest: { name: r1.off.name, seq: offSeq1 },
    };
  }

  const base = {
    id: 'prefill',
    setNo: 0,
    leg: 'go' as const,
    label: '',
    days: 31,
    startTime: '07:30',
    endTime: '09:00',
    skipHolidays: true,
    pausedOn: null,
    walkMin,
    transfer,
  };

  if (r0.board.kind === 'subway') {
    return {
      ...base,
      kind: 'subway',
      target: r0.board.name,
      region: null,
      stationId: null,
      stationName: null,
      routeId: null,
      routeName: null,
      staOrder: null,
      lineId: r0.board.lineId,
      updn: r0.board.updn,
      heading: r0.board.heading,
      dest: r1 ? null : { name: r0.off.name, seq: null },
    };
  }

  const b0 = r0.board;
  const s0 = busSeqs.get(0);
  if (!s0 || !(s0.boardSeq > 0)) return null;
  const alsoRoutes = (s0.also ?? [])
    .filter(a => a.routeId !== b0.routeId && a.staOrder > 0)
    .slice(0, MAX_ALSO)
    .map(a => ({ routeId: Number(a.routeId), routeName: a.routeName, staOrder: a.staOrder }));

  return {
    ...base,
    kind: 'bus',
    target: `${b0.region}:${b0.stationId}`,
    region: b0.region,
    stationId: b0.stationId,
    stationName: b0.stationName,
    routeId: b0.routeId,
    routeName: b0.routeName,
    staOrder: s0.boardSeq,
    alsoRoutes,
    lineId: null,
    updn: null,
    heading: null,
    dest: r1 ? null : { name: r0.off.name, seq: s0.offSeq },
  };
}
