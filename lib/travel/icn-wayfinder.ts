// 3-Layer Hybrid Incheon Airport Indoor Gate-to-Transit Wayfinder:
// Layer 1: Project GPS onto T1/T2 1F East-West terminal axis when indoor GPS accuracy is usable.
// Layer 2: Exact 1-tap Landmark Anchor (Arrival Hall A-F / Exit 1-14 at T1; Hall A/Center/B / Exit 1-10 at T2).
// Layer 3: Naver Map indoor deep-link backup for full 2D floorplan + Wi-Fi/beacon indoor positioning.
import type { LatLng } from '../geo.ts';
import type { TerminalId } from './geo-zone.ts';

export type GateAnchorId =
  | 'T1_A' | 'T1_B' | 'T1_C' | 'T1_D' | 'T1_E' | 'T1_F'
  | 'T2_A' | 'T2_CENTER' | 'T2_B';

export type WayfindTarget = 'arex_express' | 'arex_allstop' | 'bus_6001' | 'bus_6702' | 'bus_n6701' | 'taxi';

export type GateAnchor = {
  id: GateAnchorId;
  terminal: TerminalId;
  hall: string;       // e.g. 'A' .. 'F'
  exits: string;      // e.g. '1–2'
  posM: number;       // linear position along 1F East(0m) -> West(maxM) axis
  repExit: number;    // representative exit door number
};

// T1 1F Arrival Hall spans ~600 m from East (Exit 1 / Hall A = 0 m) to West (Exit 14 / Hall F = 600 m).
// Facing outside (looking South toward the curb/road): East (lower exits) is LEFT, West (higher exits) is RIGHT!
// Facing inside from arrival doors (coming out of customs looking South toward exits):
//   A is East (left when facing South / right when facing North from outside). Let's state direction cleanly via exit numbers & East/West!
export const T1_ANCHORS: readonly GateAnchor[] = [
  { id: 'T1_A', terminal: 'T1', hall: 'A', exits: '1–2', posM: 45, repExit: 2 },
  { id: 'T1_B', terminal: 'T1', hall: 'B', exits: '3–4', posM: 155, repExit: 4 },
  { id: 'T1_C', terminal: 'T1', hall: 'C', exits: '5–6', posM: 255, repExit: 5 },
  { id: 'T1_D', terminal: 'T1', hall: 'D', exits: '7–8', posM: 345, repExit: 7 },
  { id: 'T1_E', terminal: 'T1', hall: 'E', exits: '9–10', posM: 450, repExit: 9 },
  { id: 'T1_F', terminal: 'T1', hall: 'F', exits: '11–14', posM: 555, repExit: 12 },
];

// T2 1F Arrival Hall spans ~380 m from East (Hall A / Exits 1–5) to West (Hall B / Exits 6–10),
// with the central escalator/elevator straight down to B1 Transportation Center (AREX + Bus Terminal) at Exits 4–5 (~190 m).
export const T2_ANCHORS: readonly GateAnchor[] = [
  { id: 'T2_A', terminal: 'T2', hall: 'A', exits: '1–3', posM: 70, repExit: 2 },
  { id: 'T2_CENTER', terminal: 'T2', hall: 'Center', exits: '4–5', posM: 190, repExit: 5 },
  { id: 'T2_B', terminal: 'T2', hall: 'B', exits: '6–10', posM: 310, repExit: 7 },
];

export const anchorsFor = (t: TerminalId): readonly GateAnchor[] => (t === 'T1' ? T1_ANCHORS : T2_ANCHORS);

// Terminal 1F East->West endpoints in WGS84 for Layer-1 GPS axis projection.
const AXIS: Record<TerminalId, { east: LatLng; west: LatLng; spanM: number }> = {
  T1: { east: { lat: 37.4504, lng: 126.4547 }, west: { lat: 37.4474, lng: 126.4485 }, spanM: 600 },
  T2: { east: { lat: 37.4694, lng: 126.4362 }, west: { lat: 37.4671, lng: 126.4321 }, spanM: 380 },
};

export const GPS_INDOOR_MAX_ACCURACY_M = 120;

/**
 * Layer 1: Project user's GPS coordinate onto the terminal's East-West 1F corridor.
 * Returns null if accuracy is too poor (>120 m) or point is far (>500 m) off the 1F terminal line.
 */
export function estimateAnchorFromGps(
  terminal: TerminalId,
  pos: LatLng | null | undefined,
  accuracyM: number | null | undefined,
): { anchor: GateAnchor; source: 'gps' } | null {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return null;
  if (Math.abs(pos.lat) > 90 || Math.abs(pos.lng) > 180) return null;
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM < 0 || accuracyM > GPS_INDOOR_MAX_ACCURACY_M) return null;

  const { east, west, spanM } = AXIS[terminal];
  const cosLat = Math.cos(((east.lat + west.lat) / 2) * (Math.PI / 180));
  const vx = (west.lng - east.lng) * cosLat * 111_320;
  const vy = (west.lat - east.lat) * 111_320;
  const len2 = vx * vx + vy * vy;
  if (len2 <= 0) return null;

  const px = (pos.lng - east.lng) * cosLat * 111_320;
  const py = (pos.lat - east.lat) * 111_320;
  const tRaw = (px * vx + py * vy) / len2;

  // Reject points way outside the terminal building (>450 m perpendicular or way beyond ends)
  const projX = tRaw * vx;
  const projY = tRaw * vy;
  const perpM = Math.hypot(px - projX, py - projY);
  if (perpM > 450 || tRaw < -0.35 || tRaw > 1.35) return null;

  const posM = Math.max(0, Math.min(1, tRaw)) * spanM;
  const list = anchorsFor(terminal);
  let best = list[0];
  let bestD = Infinity;
  for (const a of list) {
    const d = Math.abs(a.posM - posM);
    if (d < bestD) { bestD = d; best = a; }
  }
  return { anchor: best, source: 'gps' };
}

export type IndoorDirection = 'here' | 'lower_exit' | 'higher_exit';

export type IndoorWayfindPlan = {
  terminal: TerminalId;
  from: GateAnchor;
  target: WayfindTarget;
  /** Target exit/door number on 1F to head to (e.g. Exit 5 for 6001, Exits 7-8 Central for AREX). */
  useExit: string;
  /** Final floor & boarding platform/gate. */
  finalPlatform: string;
  finalFloor: '1F' | 'B1';
  /** Direction along 1F hallway when walking from customs facing the exits. */
  hallDirection: IndoorDirection;
  /** Estimated indoor walk distance (m) & minutes including B1 moving walkway where applicable. */
  walkM: number;
  walkMin: number;
  /** Whether the user goes outside at 1F or goes DOWN to B1 inside the terminal. */
  goDownToB1: boolean;
  /** Ticket kiosk exit hint (e.g. 'Exit 4 / 9' or 'B1 Center'). */
  ticketHint: string;
  /** Normalized 0..100 positions on the 1D terminal strip for visual mini-map rendering. */
  fromPct: number;
  destPct: number;
  /** Layer 3 Naver Map indoor deep-link. */
  naverUrl: string;
};

type TargetGeo = { posM: number; useExit: string; platform: string; floor: '1F' | 'B1'; extraWalkM: number; ticket: string; naverQ: string };

const TARGETS: Record<TerminalId, Record<WayfindTarget, TargetGeo>> = {
  T1: {
    arex_express: { posM: 300, useExit: '6–8 (Center)', platform: 'B1 Orange Gate', floor: 'B1', extraWalkM: 280, ticket: 'B1 AREX Kiosk (QR)', naverQ: 'Incheon Airport T1 AREX' },
    arex_allstop: { posM: 300, useExit: '6–8 (Center)', platform: 'B1 Blue Gate', floor: 'B1', extraWalkM: 280, ticket: 'T-money / B1 Kiosk', naverQ: 'Incheon Airport T1 AREX' },
    bus_6001: { posM: 230, useExit: '5', platform: '1F Stop 5B', floor: '1F', extraWalkM: 45, ticket: '1F Exit 4 or 9 Kiosk', naverQ: 'Incheon Airport T1 Exit 5' },
    bus_6702: { posM: 155, useExit: '3–4', platform: '1F Stop 3B / 4A', floor: '1F', extraWalkM: 45, ticket: '1F Exit 4 Kiosk', naverQ: 'Incheon Airport T1 Exit 4' },
    bus_n6701: { posM: 155, useExit: '3–4', platform: '1F Stop 3B / 4A', floor: '1F', extraWalkM: 45, ticket: '1F Exit 4 Kiosk / T-money', naverQ: 'Incheon Airport T1 Exit 4' },
    taxi: { posM: 270, useExit: '5–6', platform: '1F Stand 5C / 6C', floor: '1F', extraWalkM: 40, ticket: 'Official Stand / k.ride / Uber', naverQ: 'Incheon Airport T1 Exit 6' },
  },
  T2: {
    arex_express: { posM: 190, useExit: '4–5 (Center B1)', platform: 'B1 Orange Gate', floor: 'B1', extraWalkM: 180, ticket: 'B1 AREX Kiosk (QR)', naverQ: 'Incheon Airport T2 AREX' },
    arex_allstop: { posM: 190, useExit: '4–5 (Center B1)', platform: 'B1 Blue Gate', floor: 'B1', extraWalkM: 180, ticket: 'T-money / B1 Kiosk', naverQ: 'Incheon Airport T2 AREX' },
    bus_6001: { posM: 190, useExit: '4–5 (Center B1)', platform: 'B1 Gate 29', floor: 'B1', extraWalkM: 140, ticket: 'B1 Bus Terminal Kiosk', naverQ: 'Incheon Airport T2 Bus Terminal' },
    bus_6702: { posM: 190, useExit: '4–5 (Center B1)', platform: 'B1 Gate 20', floor: 'B1', extraWalkM: 130, ticket: 'B1 Bus Terminal Kiosk', naverQ: 'Incheon Airport T2 Bus Terminal' },
    bus_n6701: { posM: 190, useExit: '4–5 (Center B1)', platform: 'B1 Gate 18', floor: 'B1', extraWalkM: 130, ticket: 'B1 Bus Terminal Kiosk', naverQ: 'Incheon Airport T2 Bus Terminal' },
    taxi: { posM: 280, useExit: '7', platform: '1F Stand 7C', floor: '1F', extraWalkM: 40, ticket: 'Official Stand / k.ride / Uber', naverQ: 'Incheon Airport T2 Exit 7' },
  },
};

export function guideFromGate(terminal: TerminalId, anchorId: GateAnchorId, target: WayfindTarget): IndoorWayfindPlan {
  const list = anchorsFor(terminal);
  const from = list.find(a => a.id === anchorId) ?? list[Math.floor(list.length / 2)];
  const spec = TARGETS[terminal][target];
  const delta = spec.posM - from.posM;
  const hallWalkM = Math.abs(delta);
  const hallDirection: IndoorDirection = hallWalkM <= 55 ? 'here' : delta < 0 ? 'lower_exit' : 'higher_exit';
  const walkM = Math.round((hallWalkM + spec.extraWalkM) / 10) * 10;
  const walkMin = Math.max(1, Math.round(walkM / 68)); // ~68 m/min pulling luggage
  const spanM = AXIS[terminal].spanM;

  return {
    terminal,
    from,
    target,
    useExit: spec.useExit,
    finalPlatform: spec.platform,
    finalFloor: spec.floor,
    hallDirection,
    walkM,
    walkMin,
    goDownToB1: spec.floor === 'B1',
    ticketHint: spec.ticket,
    fromPct: Math.round((from.posM / spanM) * 100),
    destPct: Math.round((spec.posM / spanM) * 100),
    naverUrl: `https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(spec.naverQ)}`,
  };
}
