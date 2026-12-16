// Shared visual primitives for the TAYOU 60fps 2.5D cinema renderer.
// Core rule: ONE shared function (drawLightRibbon) draws the continuous cyan light line across ALL scenes.

import { clamp01, mulberry32 } from './timeline.ts';

export interface Vec2 {
  x: number;
  y: number;
}

export interface RibbonOptions {
  /** Base core stroke width in logical canvas px. */
  width?: number;
  /** 0..1 overall brightness multiplier. */
  intensity?: number;
  /** 0..1 fraction of polyline drawn from start (default 1). */
  progress?: number;
  /** 0..1 tail fade start along drawn path (0 = full solid line, 0.6 = comet tail). */
  tailFade?: number;
  /** Draw glowing head orb + anamorphic flare at the tip. */
  headGlow?: number;
  /** Extra directional motion-blur echoes (0..4). */
  motionBlur?: number;
  /** Primary hue RGB (defaults to TAYOU Electric Cyan #3DDCFF). */
  rgb?: readonly [number, number, number];
  /** Warm amber secondary ambient tint for cinema contrast. */
  warmBloom?: number;
  /** Soft defocus radius multiplier for shallow DoF transitions (0 = crisp). */
  defocus?: number;
}

export const TAYOU_CYAN: readonly [number, number, number] = [61, 220, 255];
export const TAYOU_WARM: readonly [number, number, number] = [255, 176, 86];

/** Sample a polyline at normalized arc-length fraction u in [0, 1]. */
export function samplePolyline(pts: readonly Vec2[], u: number): { x: number; y: number; angle: number } {
  if (pts.length === 0) return { x: 0, y: 0, angle: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, angle: 0 };
  const clamped = clamp01(u);
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLens.push(d);
    total += d;
  }
  if (total < 1e-4) return { x: pts[0].x, y: pts[0].y, angle: 0 };
  let target = clamped * total;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (target <= len || i === segLens.length - 1) {
      const f = len > 1e-4 ? clamp01(target / len) : 0;
      const a = pts[i];
      const b = pts[i + 1];
      return {
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    target -= len;
  }
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  return { x: last.x, y: last.y, angle: Math.atan2(last.y - prev.y, last.x - prev.x) };
}

/** Trim a polyline to the sub-segment [startU, endU]. */
export function slicePolyline(pts: readonly Vec2[], startU: number, endU: number): Vec2[] {
  if (pts.length < 2) return [...pts];
  const s = clamp01(startU);
  const e = clamp01(endU);
  if (e <= s) return [];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLens.push(d);
    total += d;
  }
  if (total < 1e-4) return [pts[0], pts[pts.length - 1]];
  const startDist = s * total;
  const endDist = e * total;
  const out: Vec2[] = [];
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    const nextAcc = acc + len;
    const a = pts[i];
    const b = pts[i + 1];
    if (nextAcc >= startDist && acc <= endDist) {
      if (out.length === 0) {
        const f0 = len > 1e-4 ? clamp01((startDist - acc) / len) : 0;
        out.push({ x: a.x + (b.x - a.x) * f0, y: a.y + (b.y - a.y) * f0 });
      }
      if (nextAcc >= endDist) {
        const f1 = len > 1e-4 ? clamp01((endDist - acc) / len) : 1;
        out.push({ x: a.x + (b.x - a.x) * f1, y: a.y + (b.y - a.y) * f1 });
        break;
      } else {
        out.push({ x: b.x, y: b.y });
      }
    }
    acc = nextAcc;
  }
  return out;
}

/** Evaluate a cubic Bezier into N points for smooth organic ribbons. */
export function sampleCubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, steps = 40): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x;
    const y = mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * ONE shared function that draws the continuous TAYOU light line across all 8 scenes.
 * Uses multi-pass additive bloom, tapered energy core, optional motion-blur ghost trails,
 * and an anamorphic cyan head flare so every scene shares an identical signature optical look.
 */
export function drawLightRibbon(ctx: CanvasRenderingContext2D, rawPoints: readonly Vec2[], opts: RibbonOptions = {}): Vec2 | null {
  const {
    width = 9,
    intensity = 1,
    progress = 1,
    tailFade = 0,
    headGlow = 1,
    motionBlur = 0,
    rgb = TAYOU_CYAN,
    warmBloom = 0.14,
    defocus = 0,
  } = opts;

  if (intensity <= 0.005 || rawPoints.length < 2) return null;

  const endU = clamp01(progress);
  const startU = tailFade > 0 ? Math.max(0, endU - (1 - tailFade)) : 0;
  const pts = slicePolyline(rawPoints, startU, endU);
  if (pts.length < 2) return null;

  const [r, g, b] = rgb;
  const head = pts[pts.length - 1];
  const prev = pts[Math.max(0, pts.length - 2)];
  const headAngle = Math.atan2(head.y - prev.y, head.x - prev.x);

  const tracePath = (offsetX = 0, offsetY = 0) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x + offsetX, pts[0].y + offsetY);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5 + offsetX;
      const my = (pts[i].y + pts[i + 1].y) * 0.5 + offsetY;
      ctx.quadraticCurveTo(pts[i].x + offsetX, pts[i].y + offsetY, mx, my);
    }
    ctx.lineTo(head.x + offsetX, head.y + offsetY);
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';

  // Directional motion-blur ghost streaks during fast sweeps
  if (motionBlur > 0.05) {
    const ghosts = Math.min(4, Math.ceil(motionBlur * 3.5));
    const dx = -Math.cos(headAngle) * 14 * motionBlur;
    const dy = -Math.sin(headAngle) * 14 * motionBlur;
    for (let k = ghosts; k >= 1; k--) {
      const frac = k / (ghosts + 1);
      tracePath(dx * frac, dy * frac);
      ctx.strokeStyle = `rgba(${r},${g},${b},${0.08 * intensity * (1 - frac * 0.6)})`;
      ctx.lineWidth = width * (3.2 + defocus * 2.5);
      ctx.stroke();
    }
  }

  // Optional warm cinema amber under-halo for contrast against obsidian #070707
  if (warmBloom > 0.01) {
    tracePath();
    ctx.strokeStyle = `rgba(${TAYOU_WARM[0]},${TAYOU_WARM[1]},${TAYOU_WARM[2]},${0.045 * intensity * warmBloom})`;
    ctx.lineWidth = width * (10 + defocus * 8);
    ctx.stroke();
  }

  // Pass 1: Wide atmospheric cyan bloom
  tracePath();
  ctx.strokeStyle = `rgba(${r},${g},${b},${0.11 * intensity})`;
  ctx.lineWidth = width * (7.2 + defocus * 6.5);
  ctx.stroke();

  // Pass 2: Medium electric halo
  tracePath();
  ctx.strokeStyle = `rgba(${r},${g},${b},${0.28 * intensity})`;
  ctx.lineWidth = width * (3.3 + defocus * 3.2);
  ctx.stroke();

  // Pass 3: Tapered saturated ribbon (gradient from tail to head when tailFade > 0)
  const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, head.x, head.y);
  const tailAlpha = tailFade > 0 ? 0.04 : 0.72;
  grad.addColorStop(0, `rgba(${r},${g},${b},${tailAlpha * intensity})`);
  grad.addColorStop(0.65, `rgba(${r},${g},${b},${0.92 * intensity})`);
  grad.addColorStop(1, `rgba(215,248,255,${0.98 * intensity})`);
  tracePath();
  ctx.strokeStyle = grad;
  ctx.lineWidth = width * (1.35 + defocus * 1.4);
  ctx.stroke();

  // Pass 4: Hot white-cyan core filament
  if (defocus < 1.2) {
    const coreAlpha = Math.max(0, 1 - defocus * 0.75) * 0.96 * intensity;
    const coreGrad = ctx.createLinearGradient(pts[0].x, pts[0].y, head.x, head.y);
    coreGrad.addColorStop(0, `rgba(255,255,255,${(tailFade > 0 ? 0 : 0.55) * coreAlpha})`);
    coreGrad.addColorStop(0.75, `rgba(240,253,255,${0.88 * coreAlpha})`);
    coreGrad.addColorStop(1, `rgba(255,255,255,${coreAlpha})`);
    tracePath();
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = Math.max(1.5, width * 0.48);
    ctx.stroke();
  }

  // Head luminous orb + subtle horizontal anamorphic lens flare
  if (headGlow > 0.02) {
    const orbR = width * (4.6 + defocus * 6.5) * headGlow;
    const rad = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, orbR);
    rad.addColorStop(0, `rgba(255,255,255,${0.95 * intensity * headGlow})`);
    rad.addColorStop(0.24, `rgba(${r},${g},${b},${0.62 * intensity * headGlow})`);
    rad.addColorStop(0.6, `rgba(${r},${g},${b},${0.16 * intensity * headGlow})`);
    rad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(head.x, head.y, orbR, 0, Math.PI * 2);
    ctx.fill();

    // Anamorphic streak
    const streakW = orbR * 3.1;
    const streakH = Math.max(2, width * 0.65);
    const sGrad = ctx.createLinearGradient(head.x - streakW, head.y, head.x + streakW, head.y);
    sGrad.addColorStop(0, `rgba(${r},${g},${b},0)`);
    sGrad.addColorStop(0.45, `rgba(${r},${g},${b},${0.35 * intensity * headGlow})`);
    sGrad.addColorStop(0.5, `rgba(255,255,255,${0.72 * intensity * headGlow})`);
    sGrad.addColorStop(0.55, `rgba(${r},${g},${b},${0.35 * intensity * headGlow})`);
    sGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = sGrad;
    ctx.fillRect(head.x - streakW, head.y - streakH * 0.5, streakW * 2, streakH);
  }

  ctx.restore();
  return head;
}

// Exact official TAYOU vector paths extracted from public/icon.svg (512x512 coordinate system).
// Preserves exact brand letterforms and geometry without distortion.
const PATH_TAYU_D =
  'M60.04 292L60.04 208.93L81.16 208.93L81.16 292L60.04 292ZM34.43 226.51L34.43 208.34L106.76 208.34L106.76 226.51L34.43 226.51ZM107.19 292L139.63 208.34L160.05 208.34L192.14 292L170.08 292L145.89 221.67L153.56 221.67L128.78 292L107.19 292ZM126.89 277.37L126.89 260.61L173.03 260.61L173.03 277.37L126.89 277.37ZM257.48 262.03L225.5 208.34L249.69 208.34L274.12 251.88L257.13 251.88L281.55 208.34L305.27 208.34L273.06 262.03L257.48 262.03ZM255 292L255 253.41L276.13 253.41L276.13 292L255 292ZM438.04 293.3Q427.42 293.3 419.34 288.88Q411.25 284.45 406.77 276.54Q402.29 268.64 402.29 258.61L402.29 208.34L423.29 208.34L423.29 260.14Q423.29 264.62 425.24 267.87Q427.19 271.11 430.55 272.83Q433.91 274.54 438.04 274.54Q442.29 274.54 445.48 272.83Q448.66 271.11 450.55 267.93Q452.44 264.74 452.44 260.26L452.44 208.34L473.68 208.34L473.68 258.72Q473.68 268.75 469.19 276.6Q464.71 284.45 456.75 288.88Q448.78 293.3 438.04 293.3Z';

const PATH_O_D =
  'M351.48 293.53Q341.8 293.53 333.66 290.23Q325.52 286.93 319.44 281.03Q313.36 275.13 309.94 267.16Q306.52 259.2 306.52 249.99Q306.52 240.79 309.88 232.94Q313.25 225.09 319.26 219.19Q325.28 213.29 333.42 210.05Q341.57 206.8 351.24 206.8Q360.92 206.8 369.06 210.05Q377.2 213.29 383.22 219.19Q389.24 225.09 392.6 233Q395.96 240.91 395.96 250.11Q395.96 259.31 392.6 267.22Q389.24 275.13 383.22 281.09Q377.2 287.04 369.12 290.28Q361.04 293.53 351.48 293.53ZM351.24 274.65Q358.32 274.65 363.51 271.58Q368.71 268.52 371.54 262.98Q374.37 257.43 374.37 249.99Q374.37 244.56 372.77 240.08Q371.18 235.6 368.12 232.36Q365.05 229.11 360.8 227.34Q356.55 225.57 351.24 225.57Q344.16 225.57 338.97 228.57Q333.78 231.58 330.94 237.13Q328.11 242.68 328.11 249.99Q328.11 255.66 329.71 260.2Q331.3 264.74 334.37 267.99Q337.44 271.23 341.69 272.94Q345.93 274.65 351.24 274.65Z';

let cachedPathTayu: Path2D | null = null;
let cachedPathO: Path2D | null = null;

function getLogoPaths() {
  if (!cachedPathTayu && typeof Path2D !== 'undefined') {
    cachedPathTayu = new Path2D(PATH_TAYU_D);
    cachedPathO = new Path2D(PATH_O_D);
  }
  return { tayu: cachedPathTayu, o: cachedPathO };
}

export interface WordmarkOptions {
  cx: number;
  cy: number;
  width: number;
  alpha?: number;
  /** 0..1 left-to-right clip reveal synced with the light sweep. */
  reveal?: number;
  /** Render the official cyan rounded icon badge instead of bare dark-stage wordmark. */
  asBadge?: boolean;
  /** Draw the built-in route bar & station dot under the wordmark. */
  showTrack?: boolean;
  /** Glow intensity on the O and active route segment (0..1). */
  glow?: number;
}

/**
 * Draws the official TAYOU brand mark from public/icon.svg's exact path definitions.
 * Returns the world coordinates of the track endpoints and station node dot so the
 * shared drawLightRibbon can lock onto the mark seamlessly.
 */
export function drawTayouWordmark(ctx: CanvasRenderingContext2D, opts: WordmarkOptions) {
  const { cx, cy, width, alpha = 1, reveal = 1, asBadge = false, showTrack = true, glow = 0.7 } = opts;
  const s = width / 512;
  const left = cx - 256 * s;
  const top = cy - 256 * s;

  // Compute exact world positions of the logo's track line (inside the SVG's inner transform)
  const mapPt = (px: number, py: number): Vec2 => {
    const gx = 256 + (px - 256) * 0.85;
    const gy = 256 + (py - 287) * 0.85;
    return { x: left + gx * s, y: top + gy * s };
  };

  const trackStart = mapPt(32.31, 356);
  const trackNode = mapPt(351.24, 356);
  const trackEnd = mapPt(479.69, 356);

  if (alpha <= 0.005) return { trackStart, trackNode, trackEnd };

  const { tayu, o } = getLogoPaths();
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  if (reveal < 0.999) {
    ctx.beginPath();
    ctx.rect(left - 40, top - 40, (width + 80) * clamp01(reveal), width + 80);
    ctx.clip();
  }

  ctx.translate(left, top);
  ctx.scale(s, s);

  if (asBadge) {
    roundRectPath(ctx, 0, 0, 512, 512, 120);
    ctx.fillStyle = '#3ddcff';
    ctx.fill();
  }

  ctx.save();
  ctx.translate(256, 256);
  ctx.scale(0.85, 0.85);
  ctx.translate(-256, -287);

  if (tayu && o) {
    if (asBadge) {
      ctx.fillStyle = '#0b0c0f';
      ctx.fill(tayu);
      ctx.fillStyle = '#ffffff';
      ctx.fill(o);
    } else {
      // Dark cinema stage hero variant: crisp pure white TAYU + electric cyan glowing O
      ctx.fillStyle = '#f4f8fc';
      ctx.fill(tayu);
      if (glow > 0.05) {
        ctx.save();
        ctx.shadowColor = `rgba(61, 220, 255, ${0.85 * glow})`;
        ctx.shadowBlur = 32 * glow;
        ctx.fillStyle = '#3ddcff';
        ctx.fill(o);
        ctx.restore();
      } else {
        ctx.fillStyle = '#3ddcff';
        ctx.fill(o);
      }
    }
  }

  if (showTrack) {
    ctx.lineCap = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = asBadge ? 'rgba(11,12,15,0.25)' : 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.moveTo(32.31, 356);
    ctx.lineTo(479.69, 356);
    ctx.stroke();

    ctx.strokeStyle = asBadge ? '#0b0c0f' : '#3ddcff';
    ctx.beginPath();
    ctx.moveTo(351.24, 356);
    ctx.lineTo(479.69, 356);
    ctx.stroke();

    ctx.fillStyle = asBadge ? '#0b0c0f' : '#3ddcff';
    ctx.beginPath();
    ctx.arc(351.24, 356, 13, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();

  return { trackStart, trackNode, trackEnd };
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export interface PhoneFrameSpec {
  cx: number;
  cy: number;
  w: number;
  h: number;
  tilt?: number;
  scale?: number;
  alpha?: number;
  sheenPhase?: number;
  renderScreen: (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number) => void;
}

/**
 * Detailed brushed Titanium iPhone frame with specular bevels, physical side buttons,
 * Dynamic Island, screen clipping, glass sheen, and layered ambient occlusion shadow.
 */
export function drawTitaniumPhone(ctx: CanvasRenderingContext2D, spec: PhoneFrameSpec) {
  const { cx, cy, w, h, tilt = 0, scale = 1, alpha = 1, sheenPhase = 0.35, renderScreen } = spec;
  if (alpha <= 0.005 || scale <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);

  const x = -w * 0.5;
  const y = -h * 0.5;
  const outerR = w * 0.145;
  const bezel = w * 0.036;
  const innerR = outerR - bezel * 0.72;

  // Deep cinema drop shadow + subtle cyan bounce underlight
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 72;
  ctx.shadowOffsetY = 34;
  roundRectPath(ctx, x, y, w, h, outerR);
  ctx.fillStyle = '#08090c';
  ctx.fill();
  ctx.restore();

  // Physical side buttons (Natural Titanium)
  ctx.fillStyle = '#5f656e';
  roundRectPath(ctx, x - 4, y + h * 0.21, 5, h * 0.065, 2.5);
  ctx.fill();
  roundRectPath(ctx, x - 4, y + h * 0.30, 5, h * 0.065, 2.5);
  ctx.fill();
  roundRectPath(ctx, x + w - 1, y + h * 0.26, 5, h * 0.11, 2.5);
  ctx.fill();

  // Outer Brushed Titanium chassis
  const tiGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  tiGrad.addColorStop(0, '#8d939d');
  tiGrad.addColorStop(0.22, '#51565e');
  tiGrad.addColorStop(0.48, '#a6acb7');
  tiGrad.addColorStop(0.75, '#464b54');
  tiGrad.addColorStop(1, '#777d87');
  roundRectPath(ctx, x, y, w, h, outerR);
  ctx.fillStyle = tiGrad;
  ctx.fill();

  // Metallic rim highlight
  roundRectPath(ctx, x + 1.5, y + 1.5, w - 3, h - 3, outerR - 1.5);
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Inner matte black OLED bezel
  const bx = x + bezel * 0.48;
  const by = y + bezel * 0.48;
  const bw = w - bezel * 0.96;
  const bh = h - bezel * 0.96;
  roundRectPath(ctx, bx, by, bw, bh, innerR + 3);
  ctx.fillStyle = '#050608';
  ctx.fill();

  // OLED screen viewport
  const sx = x + bezel;
  const sy = y + bezel;
  const sw = w - bezel * 2;
  const sh = h - bezel * 2;

  ctx.save();
  roundRectPath(ctx, sx, sy, sw, sh, innerR);
  ctx.clip();

  // Tayou dark background
  ctx.fillStyle = '#0b0c0f';
  ctx.fillRect(sx, sy, sw, sh);

  // Screen content callback
  renderScreen(ctx, sx, sy, sw, sh);

  // Status bar clock & signal icons
  ctx.fillStyle = 'rgba(236,238,241,0.9)';
  ctx.font = `700 ${Math.round(sw * 0.036)}px "Pretendard Variable", -apple-system, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('9:41', sx + sw * 0.09, sy + sw * 0.068);

  // Battery & signal bars on right
  const rx = sx + sw * 0.83;
  const ry = sy + sw * 0.068;
  ctx.strokeStyle = 'rgba(236,238,241,0.75)';
  ctx.lineWidth = 1.4;
  roundRectPath(ctx, rx, ry - 5, 22, 10, 3);
  ctx.stroke();
  ctx.fillStyle = '#34d27b';
  roundRectPath(ctx, rx + 2, ry - 3, 15, 6, 1.5);
  ctx.fill();

  // Dynamic Island pill
  const diW = sw * 0.30;
  const diH = sw * 0.072;
  roundRectPath(ctx, -diW * 0.5, sy + sw * 0.032, diW, diH, diH * 0.5);
  ctx.fillStyle = '#030406';
  ctx.fill();
  // Camera lens gleam inside Dynamic Island
  ctx.fillStyle = '#182438';
  ctx.beginPath();
  ctx.arc(diW * 0.28, sy + sw * 0.032 + diH * 0.5, diH * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(61,220,255,0.45)';
  ctx.beginPath();
  ctx.arc(diW * 0.27, sy + sw * 0.032 + diH * 0.45, diH * 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Home indicator bar
  roundRectPath(ctx, -sw * 0.18, sy + sh - 14, sw * 0.36, 4.5, 2.25);
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fill();

  // Subtle diagonal glass specular reflection sweep
  const gx = sx + sw * (-0.4 + sheenPhase * 1.6);
  const glassGrad = ctx.createLinearGradient(gx, sy, gx + sw * 0.45, sy + sh * 0.7);
  glassGrad.addColorStop(0, 'rgba(255,255,255,0)');
  glassGrad.addColorStop(0.45, 'rgba(255,255,255,0.045)');
  glassGrad.addColorStop(0.5, 'rgba(255,255,255,0.09)');
  glassGrad.addColorStop(0.55, 'rgba(255,255,255,0.02)');
  glassGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glassGrad;
  ctx.fillRect(sx, sy, sw, sh);

  ctx.restore();

  // Inner glass edge highlight
  roundRectPath(ctx, sx, sy, sw, sh, innerR);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

// Pre-seeded floating bokeh orbs for shallow depth-of-field ambiance
interface BokehOrb {
  x: number;
  y: number;
  r: number;
  speedX: number;
  speedY: number;
  warm: boolean;
  alpha: number;
  depth: number;
}

const BOKEH_ORBS: BokehOrb[] = (() => {
  const rand = mulberry32(20261206);
  return Array.from({ length: 24 }, () => ({
    x: rand(),
    y: rand(),
    r: 18 + rand() * 88,
    speedX: (rand() - 0.5) * 0.018,
    speedY: -0.008 - rand() * 0.015,
    warm: rand() > 0.68,
    alpha: 0.03 + rand() * 0.085,
    depth: 0.35 + rand() * 0.9,
  }));
})();

/** Renders shallow-DoF background bokeh orbs + obsidian ambient glow stage. */
export function drawCinemaBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  energy: number,
  warmBoost = 0,
) {
  // Pure dark obsidian stage (#070707)
  ctx.fillStyle = '#070707';
  ctx.fillRect(0, 0, w, h);

  // Subtle Squid Ink (#232F3E) + Electric Cyan radial depth glow
  const g1 = ctx.createRadialGradient(
    w * (0.5 + Math.sin(t * 0.35) * 0.08),
    h * (0.48 + Math.cos(t * 0.28) * 0.06),
    w * 0.02,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72,
  );
  g1.addColorStop(0, `rgba(26, 46, 64, ${0.42 + energy * 0.22})`);
  g1.addColorStop(0.38, `rgba(18, 28, 40, ${0.34 + energy * 0.12})`);
  g1.addColorStop(0.72, 'rgba(9, 11, 15, 0.25)');
  g1.addColorStop(1, 'rgba(7, 7, 7, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  // Warm amber cinema rim accent (homage to the spec's subtle amber atmosphere)
  const gWarm = ctx.createRadialGradient(
    w * (0.25 + Math.cos(t * 0.22) * 0.1),
    h * 0.78,
    10,
    w * 0.25,
    h * 0.78,
    Math.max(w, h) * 0.52,
  );
  gWarm.addColorStop(0, `rgba(255, 162, 68, ${0.055 + warmBoost * 0.09})`);
  gWarm.addColorStop(0.5, `rgba(61, 220, 255, ${0.035 + energy * 0.04})`);
  gWarm.addColorStop(1, 'rgba(7, 7, 7, 0)');
  ctx.fillStyle = gWarm;
  ctx.fillRect(0, 0, w, h);

  // Floating shallow-DoF bokeh spheres
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const orb of BOKEH_ORBS) {
    const ox = ((orb.x + orb.speedX * t) % 1 + 1) % 1;
    const oy = ((orb.y + orb.speedY * t) % 1 + 1) % 1;
    const x = ox * w;
    const y = oy * h;
    const rad = orb.r * (0.85 + energy * 0.28);
    const [r, g, b] = orb.warm ? TAYOU_WARM : TAYOU_CYAN;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, `rgba(${r},${g},${b},${orb.alpha * (0.65 + energy * 0.7)})`);
    grad.addColorStop(0.55, `rgba(${r},${g},${b},${orb.alpha * 0.3})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Cached procedural film-grain tile (generated once for 60fps zero-GC performance)
let grainTile: HTMLCanvasElement | null = null;

function getGrainTile(): HTMLCanvasElement | null {
  if (grainTile) return grainTile;
  if (typeof document === 'undefined') return null;
  const size = 180;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(size, size);
  const rand = mulberry32(99173);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(rand() * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 20;
  }
  g.putImageData(img, 0, 0);
  grainTile = c;
  return grainTile;
}

/** Organic cinema vignette + fine animated film grain overlay. */
export function drawCinemaPost(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, flash = 0) {
  // Impact exposure bloom flash
  if (flash > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const fg = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
    fg.addColorStop(0, `rgba(180, 245, 255, ${0.22 * flash})`);
    fg.addColorStop(0.5, `rgba(61, 220, 255, ${0.09 * flash})`);
    fg.addColorStop(1, 'rgba(61, 220, 255, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Soft optical vignette
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.32, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.75, 'rgba(0,0,0,0.28)');
  vig.addColorStop(1, 'rgba(0,0,0,0.72)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle film grain shifted deterministically every frame
  const tile = getGrainTile();
  if (tile) {
    const frame = Math.floor(t * 24);
    const ox = (frame * 53) % tile.width;
    const oy = (frame * 37) % tile.height;
    ctx.save();
    ctx.globalAlpha = 0.55;
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pat;
      ctx.fillRect(ox, oy, w + tile.width, h + tile.height);
    }
    ctx.restore();
  }
}

/** Deterministic spark burst radiating from an impact point. */
export function drawImpactSparks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  age: number,
  duration: number,
  count = 22,
  seed = 101,
) {
  if (age < 0 || age > duration) return;
  const p = clamp01(age / duration);
  const rand = mulberry32(seed);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = 120 + rand() * 520;
    const dist = speed * Math.pow(p, 0.55);
    const px = x + Math.cos(angle) * dist;
    const py = y + Math.sin(angle) * dist + p * p * 55;
    const tailLen = (1 - p) * (18 + rand() * 26);
    const alpha = Math.pow(1 - p, 1.7) * (0.55 + rand() * 0.45);
    ctx.strokeStyle = i % 4 === 0 ? `rgba(255,210,140,${alpha})` : `rgba(110,234,255,${alpha})`;
    ctx.lineWidth = 1.6 + (1 - p) * 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - Math.cos(angle) * tailLen, py - Math.sin(angle) * tailLen);
    ctx.stroke();
  }
  ctx.restore();
}
