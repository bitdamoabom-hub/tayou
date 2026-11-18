// "다음 차가 나아요": when this bus is packed (or nearly out of seats) and the next one, soon after, is roomier. Pure.
// Plan: docs/superpowers/plans/2026-11-18-crowd-advice.md.

export type BusLoad = { eta: number; crowd: number | null; seats: number | null }; // eta s; crowd 1 여유 · 2 보통 · 3 혼잡 · 4 매우혼잡

const MAX_WAIT_SEC = 600; // never suggest waiting more than 10 min extra
const FEW_SEATS = 3, MANY_SEATS = 10;
const PACKED: Record<number, string> = { 3: '혼잡해요', 4: '매우 혼잡해요' };
const ROOMY: Record<number, string> = { 1: '여유 있어요', 2: '덜 붐벼요' };

/** walkSec null = no walk time set (then reach isn't judged). */
export function crowdAdvice(first: BusLoad, second: BusLoad | null, walkSec: number | null): { kind: 'crowd' | 'seats'; text: string } | null {
  if (!second || second.eta - first.eta > MAX_WAIT_SEC) return null;
  if (walkSec !== null && first.eta < walkSec) return null;
  const when = `다음 차(${Math.max(1, Math.round(second.eta / 60))}분)`;
  if (first.crowd !== null && PACKED[first.crowd] && second.crowd !== null && ROOMY[second.crowd]) {
    return { kind: 'crowd', text: `이번 차는 ${PACKED[first.crowd]} · ${when}는 ${ROOMY[second.crowd]}` };
  }
  if (first.seats !== null && first.seats >= 0 && first.seats <= FEW_SEATS && second.seats !== null && second.seats >= MANY_SEATS) {
    return { kind: 'seats', text: `이번 차 ${first.seats}석 · ${when} ${second.seats}석` };
  }
  return null;
}
