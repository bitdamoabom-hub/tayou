// Realistic North-Up 2D architectural floorplan geometry & curved path builder for Incheon Airport T1 & T2.
// Matches official Incheon Airport signage orientation (North-Up):
//  - T1: Iconic sweeping crescent terminal — West (Exits 14..8 / Halls F, E, D) on LEFT, East (Exits 7..1 / Halls C, B, A) on RIGHT.
//  - T2: Swept-wing modern terminal — West (Exits 10..6 / Hall B) on LEFT, Center (4..5), East (Exits 3..1 / Hall A) on RIGHT.
import type { TerminalId } from './geo-zone.ts';
import type { GateAnchorId, WayfindTarget } from './icn-wayfinder.ts';

export type AirportFloor = '1F' | 'B1';
export type MapPoiCategory = 'transit' | 'service';
export type AirportPoiId =
  | WayfindTarget
  | 'sim'
  | 'atm'
  | 'card'
  | 'store'
  | 'bag'
  | 'rest';

export type Point2D = { x: number; y: number };

export type AnchorPin = {
  id: GateAnchorId;
  hall: string;
  exits: string;
  x: number;
  y: number;
  /** Physical position along East(0m) -> West(spanM) for accurate walking distance. */
  posM: number;
};

export type TerminalPoi = {
  id: AirportPoiId;
  category: MapPoiCategory;
  floor: AirportFloor;
  icon: string;
  x: number;
  y: number;
  /** Corridor entry X on 1F (along the curved arrival hall) where the user exits or descends to B1. */
  corridorX: number;
  /** Physical position along East(0m) -> West(spanM) for accurate walking distance. */
  posM: number;
  /** True when the traveler exits the building across the 1F zebra crossing. */
  outside: boolean;
  color: string;
  extraWalkM: number;
  exitLabel: string;
  naverQ: string;
};

export type ExitTick = { n: string; x: number; y: number; angle: number };

export type TerminalMapSpec = {
  terminal: TerminalId;
  width: number;
  height: number;
  spanM: number;
  /** Helper evaluating the Y coordinate along the 1F curved indoor corridor at x. */
  corridorYAt: (x: number) => number;
  /** Central B1 escalator/walkway hub coordinate on 1F and on B1. */
  hub1F: Point2D;
  hubB1: Point2D;
  exitTicks: readonly ExitTick[];
  anchors: readonly AnchorPin[];
  pois: readonly TerminalPoi[];
};

/** Gentle parabolic crescent curve matching real Incheon T1 (center bows north/up, wings dip gently south/down). */
const t1Curve = (x: number, centerY: number, archDepth: number): number => {
  const u = (x - 320) / 250; // -1 at west end .. 0 at center .. +1 at east end
  return Math.round(centerY + archDepth * u * u);
};

/** Subtle swept-wing curve for T2 (straighter modern facade with gently angled outer wings). */
const t2Curve = (x: number, centerY: number, archDepth: number): number => {
  const u = (x - 320) / 245;
  return Math.round(centerY + archDepth * Math.pow(Math.abs(u), 2.4));
};

const T1_EXIT_NUMS: readonly [string, number][] = [
  ['14', 102], ['13', 136], ['12', 170], ['11', 204], ['10', 238], ['9', 270], ['8', 302],
  ['7', 338], ['6', 370], ['5', 402], ['4', 436], ['3', 470], ['2', 504], ['1', 538],
];

const T2_EXIT_NUMS: readonly [string, number][] = [
  ['10', 112], ['9', 158], ['8', 204], ['7', 250], ['6', 292],
  ['5', 348], ['4', 390], ['3', 436], ['2', 482], ['1', 528],
];

const T1_SPEC: TerminalMapSpec = {
  terminal: 'T1',
  width: 640,
  height: 380,
  spanM: 600,
  corridorYAt: x => t1Curve(x, 198, 42),
  hub1F: { x: 320, y: 222 },
  hubB1: { x: 320, y: 122 },
  exitTicks: T1_EXIT_NUMS.map(([n, x]) => ({
    n,
    x,
    y: t1Curve(x, 250, 48),
    angle: Math.round(((x - 320) / 250) * 14),
  })),
  // North-Up: F (West, 11-14) on LEFT -> A (East, 1-2) on RIGHT (matches official airport diagram!)
  anchors: [
    { id: 'T1_F', hall: 'F', exits: '11–14', x: 132, y: t1Curve(132, 162, 38), posM: 555 },
    { id: 'T1_E', hall: 'E', exits: '9–10', x: 206, y: t1Curve(206, 162, 38), posM: 450 },
    { id: 'T1_D', hall: 'D', exits: '7–8', x: 278, y: t1Curve(278, 162, 38), posM: 345 },
    { id: 'T1_C', hall: 'C', exits: '5–6', x: 362, y: t1Curve(362, 162, 38), posM: 255 },
    { id: 'T1_B', hall: 'B', exits: '3–4', x: 436, y: t1Curve(436, 162, 38), posM: 155 },
    { id: 'T1_A', hall: 'A', exits: '1–2', x: 510, y: t1Curve(510, 162, 38), posM: 45 },
  ],
  pois: [
    // Transit: B1 Transportation Center (south oval dome) & 1F Curved Outside Bus/Taxi Island
    { id: 'arex_express', category: 'transit', floor: 'B1', icon: '⚡', x: 215, y: 276, corridorX: 320, posM: 300, outside: false, color: '#f26522', extraWalkM: 280, exitLabel: '6–8', naverQ: 'Incheon Airport T1 AREX' },
    { id: 'arex_allstop', category: 'transit', floor: 'B1', icon: '🚆', x: 425, y: 276, corridorX: 320, posM: 300, outside: false, color: '#0090D2', extraWalkM: 280, exitLabel: '6–8', naverQ: 'Incheon Airport T1 AREX' },
    { id: 'bus_6001', category: 'transit', floor: '1F', icon: '🚌', x: 406, y: t1Curve(406, 296, 50), corridorX: 406, posM: 230, outside: true, color: '#2563eb', extraWalkM: 45, exitLabel: '5B', naverQ: 'Incheon Airport T1 Exit 5' },
    { id: 'bus_6702', category: 'transit', floor: '1F', icon: '🚌', x: 494, y: t1Curve(494, 296, 50), corridorX: 472, posM: 155, outside: true, color: '#0891b2', extraWalkM: 45, exitLabel: '3B', naverQ: 'Incheon Airport T1 Exit 4' },
    { id: 'bus_n6701', category: 'transit', floor: '1F', icon: '🌙', x: 494, y: t1Curve(494, 296, 50), corridorX: 472, posM: 155, outside: true, color: '#5b5ce6', extraWalkM: 45, exitLabel: '3B·4A', naverQ: 'Incheon Airport T1 Exit 4' },
    { id: 'taxi', category: 'transit', floor: '1F', icon: '🚕', x: 320, y: t1Curve(320, 296, 50), corridorX: 356, posM: 270, outside: true, color: '#d97706', extraWalkM: 40, exitLabel: '5C·6C', naverQ: 'Incheon Airport T1 Exit 6' },
    // Essential Services along the 1F Arrival Hall & B1 East / AREX Station
    { id: 'sim', category: 'service', floor: '1F', icon: '📶', x: 248, y: t1Curve(248, 212, 42), corridorX: 248, posM: 380, outside: false, color: '#16a34a', extraWalkM: 20, exitLabel: '6–7 · 10', naverQ: 'Incheon Airport T1 Roaming Center' },
    { id: 'atm', category: 'service', floor: '1F', icon: '💱', x: 392, y: t1Curve(392, 212, 42), corridorX: 392, posM: 210, outside: false, color: '#059669', extraWalkM: 20, exitLabel: '5 · 10', naverQ: 'Incheon Airport T1 Exchange' },
    { id: 'card', category: 'service', floor: 'B1', icon: '💳', x: 320, y: 274, corridorX: 320, posM: 300, outside: false, color: '#0ea5e9', extraWalkM: 270, exitLabel: 'AREX ₩15k', naverQ: 'Incheon Airport T1 AREX' },
    { id: 'store', category: 'service', floor: '1F', icon: '🏪', x: 486, y: t1Curve(486, 212, 42), corridorX: 486, posM: 90, outside: false, color: '#7c3aed', extraWalkM: 25, exitLabel: '3 · 12', naverQ: 'Incheon Airport T1 CU' },
    { id: 'bag', category: 'service', floor: '1F', icon: '🧳', x: 152, y: t1Curve(152, 212, 42), corridorX: 152, posM: 530, outside: false, color: '#db2777', extraWalkM: 30, exitLabel: '14', naverQ: 'Incheon Airport T1 Hanjin' },
    { id: 'rest', category: 'service', floor: 'B1', icon: '🛏️', x: 500, y: 174, corridorX: 320, posM: 180, outside: false, color: '#6366f1', extraWalkM: 240, exitLabel: 'East', naverQ: 'Incheon Airport T1 Darakhyu' },
  ],
};

const T2_SPEC: TerminalMapSpec = {
  terminal: 'T2',
  width: 640,
  height: 380,
  spanM: 380,
  corridorYAt: x => t2Curve(x, 204, 18),
  hub1F: { x: 320, y: 226 },
  hubB1: { x: 320, y: 176 },
  exitTicks: T2_EXIT_NUMS.map(([n, x]) => ({
    n,
    x,
    y: t2Curve(x, 252, 20),
    angle: 0,
  })),
  // North-Up: B (West, 6-10) on LEFT -> Center (4-5) -> A (East, 1-3) on RIGHT
  anchors: [
    { id: 'T2_B', hall: 'B', exits: '6–10', x: 170, y: t2Curve(170, 164, 16), posM: 310 },
    { id: 'T2_CENTER', hall: 'Center', exits: '4–5', x: 320, y: t2Curve(320, 164, 16), posM: 190 },
    { id: 'T2_A', hall: 'A', exits: '1–3', x: 470, y: t2Curve(470, 164, 16), posM: 70 },
  ],
  pois: [
    // Transit (T2 buses & AREX are all indoors inside B1 Transit Center; only Taxi is 1F outside!)
    { id: 'arex_express', category: 'transit', floor: 'B1', icon: '⚡', x: 215, y: 286, corridorX: 320, posM: 190, outside: false, color: '#f26522', extraWalkM: 180, exitLabel: '4–5', naverQ: 'Incheon Airport T2 AREX' },
    { id: 'arex_allstop', category: 'transit', floor: 'B1', icon: '🚆', x: 425, y: 286, corridorX: 320, posM: 190, outside: false, color: '#0090D2', extraWalkM: 180, exitLabel: '4–5', naverQ: 'Incheon Airport T2 AREX' },
    { id: 'bus_6001', category: 'transit', floor: 'B1', icon: '🚌', x: 176, y: 108, corridorX: 320, posM: 190, outside: false, color: '#2563eb', extraWalkM: 140, exitLabel: 'Gate 29', naverQ: 'Incheon Airport T2 Bus Terminal' },
    { id: 'bus_6702', category: 'transit', floor: 'B1', icon: '🚌', x: 464, y: 108, corridorX: 320, posM: 190, outside: false, color: '#0891b2', extraWalkM: 130, exitLabel: 'Gate 18', naverQ: 'Incheon Airport T2 Bus Terminal' },
    { id: 'bus_n6701', category: 'transit', floor: 'B1', icon: '🌙', x: 464, y: 108, corridorX: 320, posM: 190, outside: false, color: '#5b5ce6', extraWalkM: 130, exitLabel: 'Gate 18', naverQ: 'Incheon Airport T2 Bus Terminal' },
    { id: 'taxi', category: 'transit', floor: '1F', icon: '🚕', x: 248, y: t2Curve(248, 304, 22), corridorX: 248, posM: 280, outside: true, color: '#d97706', extraWalkM: 40, exitLabel: '7C', naverQ: 'Incheon Airport T2 Exit 7' },
    // Essential Services
    { id: 'sim', category: 'service', floor: '1F', icon: '📶', x: 392, y: t2Curve(392, 214, 18), corridorX: 392, posM: 140, outside: false, color: '#16a34a', extraWalkM: 20, exitLabel: '2–5', naverQ: 'Incheon Airport T2 Roaming Center' },
    { id: 'atm', category: 'service', floor: '1F', icon: '💱', x: 246, y: t2Curve(246, 214, 18), corridorX: 246, posM: 240, outside: false, color: '#059669', extraWalkM: 20, exitLabel: '3 · 6', naverQ: 'Incheon Airport T2 Exchange' },
    { id: 'card', category: 'service', floor: 'B1', icon: '💳', x: 320, y: 282, corridorX: 320, posM: 190, outside: false, color: '#0ea5e9', extraWalkM: 175, exitLabel: 'AREX ₩15k', naverQ: 'Incheon Airport T2 AREX' },
    { id: 'store', category: 'service', floor: 'B1', icon: '🏪', x: 320, y: 108, corridorX: 320, posM: 190, outside: false, color: '#7c3aed', extraWalkM: 110, exitLabel: 'Center', naverQ: 'Incheon Airport T2 CU' },
    { id: 'bag', category: 'service', floor: '1F', icon: '🧳', x: 516, y: t2Curve(516, 214, 18), corridorX: 516, posM: 45, outside: false, color: '#db2777', extraWalkM: 25, exitLabel: '1', naverQ: 'Incheon Airport T2 Hanjin' },
    { id: 'rest', category: 'service', floor: 'B1', icon: '🛏️', x: 518, y: 214, corridorX: 320, posM: 190, outside: false, color: '#6366f1', extraWalkM: 170, exitLabel: 'East', naverQ: 'Incheon Airport T2 Darakhyu' },
  ],
};

export const terminalMapSpec = (terminal: TerminalId): TerminalMapSpec => (terminal === 'T1' ? T1_SPEC : T2_SPEC);

export type MapRouteResult = {
  poi: TerminalPoi;
  anchor: AnchorPin;
  points: Point2D[];
  svgPath: string;
  needsB1: boolean;
  walkM: number;
  walkMin: number;
  naverUrl: string;
};

/** Build smooth curved hallway points along the 1F terminal curve from x0 to x1. */
function sampleCorridor(spec: TerminalMapSpec, x0: number, x1: number): Point2D[] {
  const dx = x1 - x0;
  const steps = Math.max(2, Math.min(8, Math.ceil(Math.abs(dx) / 48)));
  const out: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + (dx * i) / steps);
    out.push({ x, y: spec.corridorYAt(x) });
  }
  return out;
}

/** Compute realistic curved indoor walking path + distance from a 1F arrival anchor to any POI on 1F or B1. */
export function buildMapRoute(
  terminal: TerminalId,
  fromAnchorId: GateAnchorId,
  poiId: AirportPoiId,
  viewFloor: AirportFloor,
): MapRouteResult {
  const spec = terminalMapSpec(terminal);
  const anchor = spec.anchors.find(a => a.id === fromAnchorId) ?? spec.anchors[Math.floor(spec.anchors.length / 2)];
  const poi = spec.pois.find(p => p.id === poiId) ?? spec.pois[0];
  const needsB1 = poi.floor === 'B1';

  const targetPosM = needsB1 ? spec.spanM / 2 : poi.posM;
  const hallWalkM = Math.abs(targetPosM - anchor.posM);
  const walkM = Math.max(20, Math.round((hallWalkM + poi.extraWalkM) / 10) * 10);
  const walkMin = Math.max(1, Math.round(walkM / 68));

  let points: Point2D[];
  if (viewFloor === '1F') {
    if (needsB1) {
      points = [
        { x: anchor.x, y: anchor.y + 15 },
        ...sampleCorridor(spec, anchor.x, spec.hub1F.x),
        { x: spec.hub1F.x, y: spec.hub1F.y - 16 },
      ];
    } else if (poi.outside) {
      points = [
        { x: anchor.x, y: anchor.y + 15 },
        ...sampleCorridor(spec, anchor.x, poi.corridorX),
        { x: poi.x, y: poi.y - 18 },
      ];
    } else {
      points = [
        { x: anchor.x, y: anchor.y + 15 },
        ...sampleCorridor(spec, anchor.x, poi.x),
        { x: poi.x, y: poi.y - 16 },
      ];
    }
  } else {
    if (needsB1) {
      const startY = poi.y < spec.hubB1.y ? spec.hubB1.y - 16 : spec.hubB1.y + 16;
      const endY = poi.y < spec.hubB1.y ? poi.y + 18 : poi.y - 18;
      const midY = Math.abs(poi.y - spec.hubB1.y) < 42 ? poi.y : Math.round((startY + endY) / 2);
      points = [
        { x: spec.hubB1.x, y: startY },
        { x: spec.hubB1.x, y: midY },
        { x: poi.x, y: midY },
        { x: poi.x, y: endY },
      ];
    } else {
      points = [spec.hubB1];
    }
  }

  // Deduplicate adjacent equal points
  const clean: Point2D[] = [];
  for (const pt of points) {
    const prev = clean[clean.length - 1];
    if (!prev || prev.x !== pt.x || prev.y !== pt.y) clean.push(pt);
  }
  const svgPath = clean.length >= 2
    ? `M ${clean[0].x} ${clean[0].y} ` + clean.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ')
    : '';

  return {
    poi,
    anchor,
    points: clean,
    svgPath,
    needsB1,
    walkM,
    walkMin,
    naverUrl: `https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(poi.naverQ)}`,
  };
}
