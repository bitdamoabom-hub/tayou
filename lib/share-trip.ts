// 내 이동 공유: a link anyone can open to see my bus or train heading to where I get off. Plan: docs/superpowers/plans/2026-11-18-share-trip.md
// Pure: the receiver's view is computed on the server, so the plate and the sender never reach the page.
import type { BusPos } from './bus-position.ts';
import type { Graph } from './subway-graph.ts';
import { eta, type LiveTrain } from './subway-live.ts';
import type { Times } from './subway-segments.ts';

export type TripView = { state: 'moving' | 'arrived' | 'lost'; stopsLeft: number | null; sec: number | null };

/** 16 random bytes, base64url: unguessable, unlike a row id. */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const plateTail = (plate: string | null) => plate?.match(/(\d{4})$/)?.[1] ?? null;

/** Feeds write plates differently ("서울74사1234" vs "74사1234"): same if one ends with the other. */
const samePlate = (a: string, b: string) => a.length >= 4 && b.length >= 4 && (a === b || a.endsWith(b) || b.endsWith(a));

export function busTrip(destSeq: number, plate: string, buses: BusPos[] | null): TripView {
  const b = buses?.find(x => samePlate(x.plate, plate));
  if (!b) return { state: 'lost', stopsLeft: null, sec: null };
  const left = destSeq - b.seq;
  return left <= 0 ? { state: 'arrived', stopsLeft: 0, sec: null } : { state: 'moving', stopsLeft: left, sec: null };
}

export function subwayTrip(trainNo: string, updn: string, dest: string, trains: LiveTrain[] | null, g: Graph, times: Times): TripView {
  const tr = trains?.find(t => t.no === trainNo && t.updn === updn);
  if (!tr) return { state: 'lost', stopsLeft: null, sec: null };
  const e = eta(tr, dest, g, times); // null = left the destination or went past it
  return !e || e.stops === 0 ? { state: 'arrived', stopsLeft: 0, sec: null } : { state: 'moving', stopsLeft: e.stops, sec: e.sec };
}

export type ShareInput = { kind: 'subway' } | { kind: 'bus'; routeId: string; routeName: string; plate: string; destSeq: number };

/** POST /api/shares body. The subway share copies my 하차 알림, so it needs nothing else. */
export function parseShareInput(b: any): { ok: true; value: ShareInput } | { ok: false; error: string } {
  const fail = { ok: false as const, error: '잘못된 요청이에요.' };
  if (b?.kind === 'subway') return { ok: true, value: { kind: 'subway' } };
  if (b?.kind !== 'bus' || typeof b.routeId !== 'string' || !/^\d{6,12}$/.test(b.routeId)) return fail;
  if (typeof b.routeName !== 'string' || !/^[0-9A-Za-z가-힣()-]{1,16}$/.test(b.routeName)) return fail;
  if (typeof b.plate !== 'string' || !/^[0-9A-Za-z가-힣]{4,15}$/.test(b.plate)) return fail;
  if (!Number.isInteger(b.destSeq) || b.destSeq < 1 || b.destSeq > 400) return fail;
  return { ok: true, value: { kind: 'bus', routeId: b.routeId, routeName: b.routeName, plate: b.plate, destSeq: b.destSeq } };
}
