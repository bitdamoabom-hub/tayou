// Full 8-scene 2.5D cinema renderer for TAYOU ("From Tap to Stop" · 21.20s · 60fps · 16:9 & 9:16).
// Every scene connects seamlessly via ONE shared continuous light ribbon (drawLightRibbon).

import {
  KEY_CUES,
  activeVoKey,
  beatPulse,
  cameraFloat,
  cameraShake,
  clamp01,
  easeInCubic,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  easeOutQuint,
  getAspectLayout,
  lerp,
  mulberry32,
  range01,
  type AspectLayout,
  type AspectRatio,
} from './timeline.ts';
import { LANG_NAMES } from '../i18n/index.ts';
import {
  TAYOU_CYAN,
  TAYOU_WARM,
  drawCinemaBackdrop,
  drawCinemaPost,
  drawImpactSparks,
  drawLightRibbon,
  drawTayouWordmark,
  drawTitaniumPhone,
  roundRectPath,
  sampleCubic,
  samplePolyline,
  type Vec2,
} from './light-ribbon.ts';

export type PromoTranslate = (key: string) => string;

export interface PromoRenderOptions {
  t: number;
  aspect: AspectRatio;
  tr: PromoTranslate;
  showCaptions?: boolean;
}

const FONT_STACK = '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Malgun Gothic", sans-serif';

// Pre-seeded 3/4 night Seoul buildings for S4
interface CityBlock {
  gx: number;
  gz: number;
  bw: number;
  bd: number;
  bh: number;
  litSeed: number;
  accentCyan: boolean;
}

const CITY_BLOCKS: CityBlock[] = (() => {
  const rand = mulberry32(402116);
  const blocks: CityBlock[] = [];
  for (let gz = -7; gz <= 7; gz++) {
    for (let gx = -9; gx <= 9; gx++) {
      // Leave a curved avenue corridor open for the glowing transit route
      const roadCenter = Math.sin(gz * 0.42) * 2.1;
      if (Math.abs(gx - roadCenter) < 1.55) continue;
      if (rand() < 0.22) continue;
      blocks.push({
        gx: gx + (rand() - 0.5) * 0.25,
        gz: gz + (rand() - 0.5) * 0.25,
        bw: 0.52 + rand() * 0.34,
        bd: 0.52 + rand() * 0.34,
        bh: 0.5 + Math.pow(rand(), 1.6) * 3.1,
        litSeed: Math.floor(rand() * 10000),
        accentCyan: rand() > 0.72,
      });
    }
  }
  // Painter's algorithm sort: back to front
  blocks.sort((a, b) => a.gz - b.gz);
  return blocks;
})();

// Reusable offscreen buffer for S6 text-masked transit imagery (source-in compositing)
let maskCanvas: HTMLCanvasElement | null = null;
function getMaskCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!maskCanvas) maskCanvas = document.createElement('canvas');
  if (maskCanvas.width !== w || maskCanvas.height !== h) {
    maskCanvas.width = w;
    maskCanvas.height = h;
  }
  return maskCanvas;
}

/** Renders a single crisp 60fps frame at timestamp t in either 1920x1080 (16:9) or 1080x1920 (9:16). */
export function renderPromoFrame(ctx: CanvasRenderingContext2D, opts: PromoRenderOptions) {
  const { t, aspect, tr, showCaptions = true } = opts;
  const L = getAspectLayout(aspect);
  const { width: W, height: H, cx, cy, isPortrait } = L;

  const beat = beatPulse(t);
  const shake = cameraShake(t);
  const drift = cameraFloat(t);

  // Global energy curve drives backdrop brightness and bokeh scale
  const energy =
    (t >= KEY_CUES.dropBeat && t < KEY_CUES.musicPause ? 0.55 + beat * 0.45 : 0.22) +
    (t >= KEY_CUES.heroHit && t < 19.2 ? 0.45 * (1 - range01(t, KEY_CUES.heroHit, 19.2)) : 0);

  const warmBoost = t >= 7.2 && t < 13.3 ? 0.7 : t >= 13.3 && t < 16.5 ? 0.45 : 0.15;

  drawCinemaBackdrop(ctx, W, H, t, energy, warmBoost);

  // Camera rig transform (subtle float + impact shake + beat punch)
  const beatZoom = 1 + beat * 0.012;
  ctx.save();
  ctx.translate(cx + shake.x + drift.x, cy + shake.y + drift.y);
  ctx.rotate(shake.rot + drift.rot);
  ctx.scale(beatZoom, beatZoom);
  ctx.translate(-cx, -cy);

  // Seamless overlapping scene transitions (zero hard cuts — continuous one-take camera flow!)
  if (t < 2.25) drawScene1Slam(ctx, L, t);
  if (t >= 1.35 && t < 5.25) drawScene2Search(ctx, L, t, tr);
  if (t >= 4.55 && t < 7.55) drawScene3OneTap(ctx, L, t, tr);
  if (t >= 7.05 && t < 10.45) drawScene4NightRoute(ctx, L, t, tr, beat);
  if (t >= 9.75 && t < 13.7) drawScene5BusStop(ctx, L, t, tr, beat);
  if (t >= 13.1 && t < 16.95) drawScene6Typography(ctx, L, t, tr, beat);
  if (t >= 16.4 && t < 19.55) drawScene7Hero(ctx, L, t);
  if (t >= 19.0) drawScene8EndCard(ctx, L, t, tr);

  ctx.restore();

  // Cinema post-processing (impact bloom flash + vignette + film grain)
  drawCinemaPost(ctx, W, H, t, shake.flash);

  // Timed VO subtitle strip in safe margin (toggleable)
  if (showCaptions) {
    drawSubtitleBar(ctx, L, t, tr);
  }
}

/* ============================================================================
 * S1 (0.00–1.60s) · THE SLAM
 * Light charges across dark stage, slams under mark at 0.17s (shake + shockwave),
 * sweeps left→right igniting the station dot under O and revealing TAYOU logo.
 * ========================================================================== */
function drawScene1Slam(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const exitP = easeInOutCubic(range01(t, 1.35, 2.2));
  const alpha = 1 - exitP;
  if (alpha <= 0.01) return;

  const markW = isPortrait ? W * 0.72 : W * 0.48;
  const slamAge = t - KEY_CUES.slamHit;

  // Camera zoom-in settle after the 0.17s slam
  const slamScale = t < KEY_CUES.slamHit ? 1.18 : lerp(1.09, 1.0, easeOutExpo(range01(t, KEY_CUES.slamHit, 0.95)));
  const exitLiftY = exitP * (isPortrait ? -H * 0.26 : -H * 0.22);

  ctx.save();
  ctx.translate(cx, cy + exitLiftY);
  ctx.scale(slamScale * (1 - exitP * 0.14), slamScale * (1 - exitP * 0.14));
  ctx.translate(-cx, -cy);

  // Logo reveal synced to the light sweeping a→z (left→right) after 0.17s
  const revealP = easeOutCubic(range01(t, 0.22, 1.12));
  const { trackStart, trackNode, trackEnd } = drawTayouWordmark(ctx, {
    cx,
    cy: cy - (isPortrait ? 30 : 12),
    width: markW,
    alpha: alpha * clamp01(range01(t, 0.16, 0.32)),
    reveal: revealP,
    showTrack: false,
    glow: 0.9,
  });

  // Expanding shockwave ring on the 0.17s slam
  if (slamAge >= 0 && slamAge < 0.75) {
    const sp = easeOutExpo(slamAge / 0.75);
    const ringR = (isPortrait ? 360 : 480) * sp;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(61,220,255,${(1 - sp) * 0.65 * alpha})`;
    ctx.lineWidth = Math.max(1.5, (1 - sp) * 14);
    ctx.beginPath();
    ctx.ellipse(trackStart.x + (trackEnd.x - trackStart.x) * 0.45, trackStart.y, ringR, ringR * 0.22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawImpactSparks(ctx, trackStart.x + 30, trackStart.y, slamAge, 0.68, 28, 17);
  }

  // Continuous light ribbon:
  // 0.00–0.17s: dives aggressively from upper-left into trackStart
  // 0.17–1.45s: sweeps along the logo track, igniting the station node dot, then curls down into S2
  if (t < KEY_CUES.slamHit) {
    const p = easeInCubic(range01(t, 0, KEY_CUES.slamHit));
    const entryCurve = sampleCubic(
      { x: -W * 0.15, y: cy - H * 0.34 },
      { x: cx * 0.25, y: cy - H * 0.18 },
      { x: trackStart.x - 160, y: trackStart.y - 90 },
      trackStart,
      36,
    );
    drawLightRibbon(ctx, entryCurve, {
      width: isPortrait ? 13 : 11,
      intensity: 1.25,
      progress: p,
      tailFade: 0.45,
      headGlow: 1.4,
      motionBlur: 1.3,
    });
  } else {
    const sweepP = easeOutExpo(range01(t, KEY_CUES.slamHit, 1.18));
    // Inactive faint base track
    ctx.save();
    ctx.globalAlpha = alpha * 0.24 * revealP;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = isPortrait ? 10 : 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(trackStart.x, trackStart.y);
    ctx.lineTo(trackEnd.x, trackEnd.y);
    ctx.stroke();
    ctx.restore();

    // Shared glowing ribbon sweeping across the track and curving down toward S2 phone
    const tailExit = easeInOutCubic(range01(t, 1.32, 1.95));
    const trackCurve = sampleCubic(
      trackStart,
      { x: lerp(trackStart.x, trackEnd.x, 0.35), y: trackStart.y },
      { x: lerp(trackStart.x, trackEnd.x, 0.72), y: trackStart.y },
      {
        x: lerp(trackEnd.x, cx + (isPortrait ? 0 : W * 0.18), tailExit),
        y: lerp(trackEnd.y, cy + (isPortrait ? H * 0.26 : H * 0.24), tailExit),
      },
      44,
    );
    drawLightRibbon(ctx, trackCurve, {
      width: isPortrait ? 11 : 10,
      intensity: alpha * 1.1,
      progress: sweepP,
      tailFade: tailExit * 0.55,
      headGlow: 1.15,
      motionBlur: (1 - sweepP) * 0.9 + tailExit * 0.7,
    });

    // Iconic TAYOU station node dot under the O illuminates when the ribbon passes it
    const nodeHit = easeOutBack(range01(t, 0.48, 0.85));
    if (nodeHit > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const nr = (isPortrait ? 18 : 15) * nodeHit;
      const ng = ctx.createRadialGradient(trackNode.x, trackNode.y, 0, trackNode.x, trackNode.y, nr * 3.4);
      ng.addColorStop(0, `rgba(255,255,255,${alpha})`);
      ng.addColorStop(0.35, `rgba(61,220,255,${0.85 * alpha})`);
      ng.addColorStop(1, 'rgba(61,220,255,0)');
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(trackNode.x, trackNode.y, nr * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}

/* ============================================================================
 * S2 (1.60–4.80s) · SEARCH
 * Titanium iPhone enters (2.40s), light becomes search bar focus line,
 * realistic autocomplete typing ("명동 → 경복궁"), then 6 route cards fan out in 3D.
 * ========================================================================== */
function drawScene2Search(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number, tr: PromoTranslate) {
  const { width: W, height: H, cx, cy, isPortrait, phoneW, phoneH } = L;
  const enterP = easeOutExpo(range01(t, 1.85, 2.75));
  const exitP = easeInOutCubic(range01(t, 4.6, 5.2));
  const alpha = clamp01(range01(t, 1.6, 2.15)) * (1 - exitP);
  if (alpha <= 0.01 && t > 2.3) return;

  // Smooth transition from S1 light ribbon curving right into the phone's search bar
  // During exitP (4.60–5.20s), the phone glides smoothly to center (cx) so S3 takes over the exact same phone!
  const phoneRestX = isPortrait ? cx : cx - W * 0.19;
  const phoneTargetX = lerp(phoneRestX, cx, exitP);
  const phoneTargetY = lerp(isPortrait ? cy - H * 0.04 : cy + 16, cy + (isPortrait ? -10 : 12), exitP);
  const phoneX = lerp(phoneRestX + (isPortrait ? 0 : 280), phoneTargetX, enterP);
  const phoneY = lerp(H + phoneH * 0.45, phoneTargetY, enterP);
  const phoneTilt = lerp(isPortrait ? 0.14 : -0.18, isPortrait ? -0.02 : -0.04, enterP) * (1 - exitP);
  const phoneScale = lerp(0.84, 1.0, enterP) * lerp(1.0, isPortrait ? 1.06 : 1.12, exitP);

  // Typing progress (2.70s → 3.90s)
  const queryFull = tr('promo.search.query');
  const typeP = range01(t, KEY_CUES.typingStart, KEY_CUES.typingEnd);
  const typedLen = Math.floor(queryFull.length * easeOutCubic(typeP));
  const typedText = queryFull.slice(0, typedLen);
  const caretOn = Math.floor(t * 4) % 2 === 0 && t >= KEY_CUES.typingStart && t < 4.35;

  // 3D Fan-out 6 cards (4.00s → 4.80s)
  const fanP = easeOutBack(range01(t, KEY_CUES.cardsFan, 4.65), 1.15);
  const fanFade = 1 - exitP;

  // Draw rear fanned cards BEHIND phone for true 2.5D depth layering
  if (fanP > 0.01) {
    draw3DTransitCards(ctx, L, phoneX, phoneY, fanP, fanFade, tr, 'back');
  }

  // Draw Titanium iPhone with authentic dark-mode Tayou Search UI
  let searchLineY = phoneY - phoneH * 0.25;
  let searchLeftX = phoneX - phoneW * 0.4;
  let searchRightX = phoneX + phoneW * 0.4;

  drawTitaniumPhone(ctx, {
    cx: phoneX,
    cy: phoneY,
    w: phoneW,
    h: phoneH,
    tilt: phoneTilt,
    scale: phoneScale,
    alpha: clamp01(range01(t, 1.9, 2.5)) * (1 - exitP * 0.25),
    sheenPhase: range01(t, 2.1, 4.8),
    renderScreen: (sctx, sx, sy, sw, sh) => {
      // Top header: ta + cyan you wordmark
      sctx.font = `800 ${Math.round(sw * 0.068)}px ${FONT_STACK}`;
      sctx.textAlign = 'left';
      sctx.textBaseline = 'middle';
      sctx.fillStyle = '#eceef1';
      const headerY = sy + sw * 0.19;
      sctx.fillText('ta', sx + sw * 0.075, headerY);
      const taW = sctx.measureText('ta').width;
      sctx.fillStyle = '#3ddcff';
      sctx.fillText('you', sx + sw * 0.075 + taW, headerY);

      // Live dot chip
      roundRectPath(sctx, sx + sw * 0.67, headerY - 14, sw * 0.255, 28, 14);
      sctx.fillStyle = 'rgba(61,220,255,0.14)';
      sctx.fill();
      sctx.fillStyle = '#3ddcff';
      sctx.beginPath();
      sctx.arc(sx + sw * 0.72, headerY, 4, 0, Math.PI * 2);
      sctx.fill();
      sctx.font = `700 ${Math.round(sw * 0.032)}px ${FONT_STACK}`;
      sctx.fillText('LIVE', sx + sw * 0.755, headerY + 0.5);

      // Search input card
      const boxX = sx + sw * 0.065;
      const boxY = sy + sw * 0.27;
      const boxW = sw * 0.87;
      const boxH = sw * 0.145;
      roundRectPath(sctx, boxX, boxY, boxW, boxH, 16);
      sctx.fillStyle = '#16181d';
      sctx.fill();
      sctx.strokeStyle = t >= 2.45 ? 'rgba(61,220,255,0.68)' : '#262a31';
      sctx.lineWidth = 2;
      sctx.stroke();

      // Search icon
      sctx.strokeStyle = '#3ddcff';
      sctx.lineWidth = 2.4;
      sctx.beginPath();
      sctx.arc(boxX + 24, boxY + boxH * 0.5 - 1, 7, 0, Math.PI * 2);
      sctx.moveTo(boxX + 29, boxY + boxH * 0.5 + 4);
      sctx.lineTo(boxX + 35, boxY + boxH * 0.5 + 10);
      sctx.stroke();

      // Typed query or placeholder
      sctx.font = `700 ${Math.round(sw * 0.044)}px ${FONT_STACK}`;
      sctx.textAlign = 'left';
      const textX = boxX + 46;
      if (typedLen > 0) {
        sctx.fillStyle = '#ffffff';
        sctx.fillText(typedText, textX, boxY + boxH * 0.5 + 1);
        if (caretOn) {
          const tw = sctx.measureText(typedText).width;
          sctx.fillStyle = '#3ddcff';
          sctx.fillRect(textX + tw + 3, boxY + boxH * 0.24, 2.5, boxH * 0.52);
        }
      } else {
        sctx.fillStyle = '#5f6570';
        sctx.fillText(tr('promo.search.placeholder'), textX, boxY + boxH * 0.5 + 1);
      }

      // Glowing focus underline inside the search box
      const focusP = easeOutExpo(range01(t, 2.4, 3.05));
      if (focusP > 0.01) {
        sctx.save();
        sctx.strokeStyle = '#3ddcff';
        sctx.shadowColor = '#3ddcff';
        sctx.shadowBlur = 16;
        sctx.lineWidth = 3.5;
        sctx.beginPath();
        sctx.moveTo(boxX + 12, boxY + boxH - 2);
        sctx.lineTo(boxX + 12 + (boxW - 24) * focusP, boxY + boxH - 2);
        sctx.stroke();
        sctx.restore();
      }

      // Autocomplete dropdown rows appear as user types
      const sugP = easeOutCubic(range01(t, 3.05, 3.65));
      if (sugP > 0.01) {
        const sugs = [tr('promo.search.sug1'), tr('promo.search.sug2'), tr('promo.search.sug3')];
        const sugTop = boxY + boxH + 14;
        const rowH = sw * 0.135;
        roundRectPath(sctx, boxX, sugTop, boxW, rowH * 3 + 12, 16);
        sctx.fillStyle = `rgba(22,24,29,${0.96 * sugP})`;
        sctx.fill();
        sctx.strokeStyle = `rgba(38,42,49,${sugP})`;
        sctx.lineWidth = 1.2;
        sctx.stroke();

        sugs.forEach((label, idx) => {
          const rp = easeOutCubic(range01(t, 3.08 + idx * 0.14, 3.45 + idx * 0.14));
          const ry = sugTop + 6 + idx * rowH + (1 - rp) * 14;
          sctx.save();
          sctx.globalAlpha = rp;
          if (idx === 0) {
            roundRectPath(sctx, boxX + 8, ry + 3, boxW - 16, rowH - 6, 11);
            sctx.fillStyle = 'rgba(61,220,255,0.12)';
            sctx.fill();
          }
          sctx.fillStyle = idx === 0 ? '#3ddcff' : idx === 1 ? '#34d27b' : '#5b9dff';
          sctx.beginPath();
          sctx.arc(boxX + 26, ry + rowH * 0.5, 5, 0, Math.PI * 2);
          sctx.fill();
          sctx.fillStyle = idx === 0 ? '#ffffff' : '#c9ccd2';
          sctx.font = `${idx === 0 ? 700 : 600} ${Math.round(sw * 0.036)}px ${FONT_STACK}`;
          sctx.fillText(label, boxX + 42, ry + rowH * 0.5 + 1);
          sctx.restore();
        });
      }

      // Live transit quick-status cards at bottom of phone
      const miniTop = sy + sh * 0.65;
      const miniH = sh * 0.13;
      roundRectPath(sctx, boxX, miniTop, boxW, miniH, 16);
      sctx.fillStyle = '#171a20';
      sctx.fill();
      sctx.strokeStyle = 'rgba(61,220,255,0.26)';
      sctx.lineWidth = 1.4;
      sctx.stroke();

      sctx.fillStyle = '#34d27b';
      roundRectPath(sctx, boxX + 16, miniTop + 16, sw * 0.18, 24, 8);
      sctx.fill();
      sctx.fillStyle = '#04140b';
      sctx.font = `800 ${Math.round(sw * 0.032)}px ${FONT_STACK}`;
      sctx.textAlign = 'center';
      sctx.fillText(tr('promo.card.c1.badge'), boxX + 16 + sw * 0.09, miniTop + 28.5);

      sctx.textAlign = 'left';
      sctx.fillStyle = '#eceef1';
      sctx.font = `700 ${Math.round(sw * 0.04)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.card.c1.title'), boxX + 16, miniTop + miniH * 0.68);
      sctx.fillStyle = '#3ddcff';
      sctx.font = `600 ${Math.round(sw * 0.031)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.card.c1.sub'), boxX + 16, miniTop + miniH * 0.87);

      // Export world-space anchor coordinates for the shared continuous light line
      searchLineY = phoneY - phoneH * 0.5 + (boxY - sy + boxH) * phoneScale;
      searchLeftX = phoneX - phoneW * 0.41 * phoneScale;
      searchRightX = phoneX + phoneW * 0.41 * phoneScale;
    },
  });

  // Draw foreground 3D fanned cards IN FRONT of the phone for rich parallax depth
  if (fanP > 0.01) {
    draw3DTransitCards(ctx, L, phoneX, phoneY, fanP, fanFade, tr, 'front');
  }

  // Shared continuous light ribbon gliding from S1 right into the phone's search focus line
  if (t >= 1.5 && t < 4.95) {
    const glideP = easeOutExpo(range01(t, 1.55, 2.75));
    const ribbonOut = easeInOutCubic(range01(t, 4.35, 4.95));
    const leadCurve = sampleCubic(
      { x: cx + (isPortrait ? W * 0.12 : W * 0.16), y: cy - (isPortrait ? H * 0.04 : H * 0.02) },
      { x: cx + (isPortrait ? -W * 0.18 : 0), y: searchLineY + 120 },
      { x: searchLeftX - 70, y: searchLineY + 18 },
      { x: lerp(searchLeftX, searchRightX, easeOutCubic(range01(t, 2.35, 3.8))), y: searchLineY },
      44,
    );
    drawLightRibbon(ctx, leadCurve, {
      width: isPortrait ? 9 : 8,
      intensity: (1 - ribbonOut) * 0.95,
      progress: glideP,
      tailFade: 0.45 + range01(t, 2.4, 3.2) * 0.3,
      headGlow: 0.95,
      motionBlur: (1 - glideP) * 0.85,
    });
  }
}

/** Draws the 6 live Tayou route/arrival cards fanning out in 3D perspective (dedicated 16:9 vs 9:16 layouts!). */
function draw3DTransitCards(
  ctx: CanvasRenderingContext2D,
  L: AspectLayout,
  phoneX: number,
  phoneY: number,
  fanP: number,
  alpha: number,
  tr: PromoTranslate,
  layer: 'back' | 'front',
) {
  const { isPortrait, width: W, height: H } = L;
  const cards = [
    { key: 'c1', color: '#34d27b', layer: 'front' as const, depth: 1.0 },
    { key: 'c2', color: '#3ddcff', layer: 'front' as const, depth: 0.95 },
    { key: 'c3', color: '#5b9dff', layer: 'front' as const, depth: 0.9 },
    { key: 'c4', color: '#ff9a52', layer: 'back' as const, depth: 0.78 },
    { key: 'c5', color: '#ffbe50', layer: 'back' as const, depth: 0.74 },
    { key: 'c6', color: '#9d8cff', layer: 'back' as const, depth: 0.7 },
  ];

  // Dedicated non-cropped 16:9 horizontal fan vs 9:16 vertical cascade
  const targets16x9: [number, number, number][] = [
    [W * 0.62, H * 0.25, -0.05],
    [W * 0.67, H * 0.49, 0.02],
    [W * 0.61, H * 0.73, 0.06],
    [W * 0.82, H * 0.30, 0.08],
    [W * 0.84, H * 0.54, -0.04],
    [W * 0.80, H * 0.77, -0.07],
  ];

  const targets9x16: [number, number, number][] = [
    [W * 0.29, H * 0.73, -0.07],
    [W * 0.72, H * 0.75, 0.06],
    [W * 0.50, H * 0.84, -0.01],
    [W * 0.22, H * 0.22, -0.1],
    [W * 0.79, H * 0.24, 0.09],
    [W * 0.76, H * 0.58, 0.07],
  ];

  const cardW = isPortrait ? 380 : 340;
  const cardH = isPortrait ? 136 : 126;

  cards.forEach((c, idx) => {
    if (c.layer !== layer) return;
    const [tx, ty, trot] = isPortrait ? targets9x16[idx] : targets16x9[idx];
    const stagger = clamp01((fanP - idx * 0.055) / 0.72);
    if (stagger <= 0.01) return;

    const x = lerp(phoneX, tx, stagger);
    const y = lerp(phoneY + 40, ty, stagger);
    const rot = lerp(0, trot, stagger);
    const sc = lerp(0.45, c.depth, stagger);

    ctx.save();
    ctx.globalAlpha = alpha * stagger * (c.layer === 'back' ? 0.72 : 0.98);
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(sc, sc);

    // Soft depth shadow (simulates shallow DoF separation)
    ctx.shadowColor = 'rgba(0,0,0,0.62)';
    ctx.shadowBlur = c.layer === 'back' ? 42 : 28;
    ctx.shadowOffsetY = 18;

    roundRectPath(ctx, -cardW * 0.5, -cardH * 0.5, cardW, cardH, 22);
    ctx.fillStyle = c.layer === 'back' ? 'rgba(22,24,29,0.82)' : 'rgba(26,30,37,0.95)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = c.layer === 'front' ? 'rgba(61,220,255,0.38)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Accent badge pill
    const badge = tr(`promo.card.${c.key}.badge`);
    ctx.font = `800 18px ${FONT_STACK}`;
    const bw = Math.max(78, ctx.measureText(badge).width + 26);
    roundRectPath(ctx, -cardW * 0.5 + 20, -cardH * 0.5 + 18, bw, 30, 10);
    ctx.fillStyle = c.color;
    ctx.fill();
    ctx.fillStyle = '#070a0f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, -cardW * 0.5 + 20 + bw * 0.5, -cardH * 0.5 + 33.5);

    // Card title & live metadata
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5f8fc';
    ctx.font = `800 24px ${FONT_STACK}`;
    ctx.fillText(tr(`promo.card.${c.key}.title`), -cardW * 0.5 + 20, 8);
    ctx.fillStyle = '#959ba6';
    ctx.font = `600 17px ${FONT_STACK}`;
    ctx.fillText(tr(`promo.card.${c.key}.sub`), -cardW * 0.5 + 20, 38);

    ctx.restore();
  });
}

/* ============================================================================
 * S3 (4.80–7.20s) · ONE TAP
 * Route detail inside Titanium iPhone → light wraps & fills "탔어요 · 하차 알림"
 * button → tactile tap at 6.03s → "하차 알림 켜짐" → light pierces screen & flies out.
 * ========================================================================== */
function drawScene3OneTap(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number, tr: PromoTranslate) {
  const { width: W, height: H, cx, cy, isPortrait, phoneW, phoneH } = L;
  const enterP = easeOutCubic(range01(t, 4.7, 5.3));
  const flyP = easeInCubic(range01(t, KEY_CUES.flyThrough, 7.22));
  const alpha = enterP * (1 - clamp01(range01(t, 7.05, 7.45)));
  if (alpha <= 0.01) return;

  // Dramatic push-in zoom toward the phone screen as the light pierces forward at 6.55s–7.20s
  const baseScale = isPortrait ? 1.06 : 1.12;
  const zoom = baseScale * (1 + flyP * 1.45);
  const phoneX = cx;
  const phoneY = cy + (isPortrait ? -10 : 12);
  const tapAge = t - KEY_CUES.oneTap;
  const isTapped = tapAge >= 0;

  let btnWorldX = cx;
  let btnWorldY = cy + 120;
  let btnWorldW = phoneW * 0.78;

  drawTitaniumPhone(ctx, {
    cx: phoneX,
    cy: phoneY,
    w: phoneW,
    h: phoneH,
    tilt: lerp(-0.03, 0, enterP),
    scale: zoom,
    alpha: alpha * (1 - flyP * 0.72),
    sheenPhase: range01(t, 4.8, 7.1),
    renderScreen: (sctx, sx, sy, sw, sh) => {
      const pad = sw * 0.075;
      const cw = sw - pad * 2;

      // Top route badge + ETA hero
      roundRectPath(sctx, sx + pad, sy + sw * 0.17, cw, sh * 0.34, 22);
      const cardGrad = sctx.createLinearGradient(sx + pad, sy + sw * 0.17, sx + pad, sy + sw * 0.17 + sh * 0.34);
      cardGrad.addColorStop(0, '#18212b');
      cardGrad.addColorStop(1, '#12151b');
      sctx.fillStyle = cardGrad;
      sctx.fill();
      sctx.strokeStyle = 'rgba(61,220,255,0.34)';
      sctx.lineWidth = 1.6;
      sctx.stroke();

      // Bus 402 badge
      roundRectPath(sctx, sx + pad + 18, sy + sw * 0.21, sw * 0.22, 28, 9);
      sctx.fillStyle = '#34d27b';
      sctx.fill();
      sctx.fillStyle = '#04140b';
      sctx.font = `800 ${Math.round(sw * 0.036)}px ${FONT_STACK}`;
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText(tr('promo.card.c1.badge'), sx + pad + 18 + sw * 0.11, sy + sw * 0.21 + 14.5);

      // Giant ETA
      sctx.textAlign = 'left';
      sctx.fillStyle = '#ffffff';
      sctx.font = `900 ${Math.round(sw * 0.145)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.detail.eta'), sx + pad + 18, sy + sw * 0.39);

      sctx.fillStyle = '#3ddcff';
      sctx.font = `700 ${Math.round(sw * 0.04)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.detail.status'), sx + pad + 18, sy + sw * 0.51);

      sctx.fillStyle = '#959ba6';
      sctx.font = `600 ${Math.round(sw * 0.033)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.detail.route'), sx + pad + 18, sy + sw * 0.585);
      sctx.fillText(tr('promo.detail.meta'), sx + pad + 18, sy + sw * 0.645);

      // Mini stop rail visualization inside detail card
      const railY = sy + sh * 0.56;
      sctx.strokeStyle = '#262a31';
      sctx.lineWidth = 5;
      sctx.lineCap = 'round';
      sctx.beginPath();
      sctx.moveTo(sx + pad + 12, railY);
      sctx.lineTo(sx + sw - pad - 12, railY);
      sctx.stroke();

      const busRailP = range01(t, 4.8, 7.1);
      const busX = lerp(sx + pad + 40, sx + sw - pad - 56, 0.35 + busRailP * 0.35);
      sctx.strokeStyle = '#3ddcff';
      sctx.beginPath();
      sctx.moveTo(sx + pad + 12, railY);
      sctx.lineTo(busX, railY);
      sctx.stroke();

      for (let i = 0; i < 4; i++) {
        const dx = lerp(sx + pad + 12, sx + sw - pad - 12, i / 3);
        sctx.fillStyle = dx <= busX ? '#3ddcff' : '#16181d';
        sctx.strokeStyle = dx <= busX ? '#ffffff' : '#5f6570';
        sctx.lineWidth = 2.5;
        sctx.beginPath();
        sctx.arc(dx, railY, i === 3 ? 8 : 6, 0, Math.PI * 2);
        sctx.fill();
        sctx.stroke();
      }

      // PRIMARY ONE-TAP BUTTON ("탔어요 · 하차 알림")
      const btnY = sy + sh * 0.64;
      const btnH = sw * 0.165;
      const fillP = easeOutCubic(range01(t, 5.15, 5.95));
      const pressScale = tapAge >= 0 && tapAge < 0.22 ? 1 - Math.sin((tapAge / 0.22) * Math.PI) * 0.065 : 1;

      sctx.save();
      sctx.translate(sx + sw * 0.5, btnY + btnH * 0.5);
      sctx.scale(pressScale, pressScale);
      sctx.translate(-(sx + sw * 0.5), -(btnY + btnH * 0.5));

      // Button base
      roundRectPath(sctx, sx + pad, btnY, cw, btnH, 18);
      sctx.fillStyle = '#1e242d';
      sctx.fill();

      // Light fills the Buy-Now-style primary button from left to right
      sctx.save();
      roundRectPath(sctx, sx + pad, btnY, cw, btnH, 18);
      sctx.clip();
      const bGrad = sctx.createLinearGradient(sx + pad, btnY, sx + pad + cw, btnY);
      if (isTapped) {
        bGrad.addColorStop(0, '#34d27b');
        bGrad.addColorStop(1, '#3ddcff');
      } else {
        bGrad.addColorStop(0, '#3ddcff');
        bGrad.addColorStop(1, '#00b4e6');
      }
      sctx.fillStyle = bGrad;
      sctx.fillRect(sx + pad, btnY, cw * fillP, btnH);

      // Tap ripple wave inside button at 6.03s
      if (tapAge >= 0 && tapAge < 0.65) {
        const rp = easeOutExpo(tapAge / 0.65);
        sctx.fillStyle = `rgba(255,255,255,${(1 - rp) * 0.55})`;
        sctx.beginPath();
        sctx.arc(sx + sw * 0.5, btnY + btnH * 0.5, cw * 0.75 * rp, 0, Math.PI * 2);
        sctx.fill();
      }
      sctx.restore();

      // Button outline & label
      roundRectPath(sctx, sx + pad, btnY, cw, btnH, 18);
      sctx.strokeStyle = isTapped ? '#8ef5c0' : '#3ddcff';
      sctx.lineWidth = 2;
      sctx.stroke();

      sctx.fillStyle = fillP > 0.45 ? '#03151c' : '#eceef1';
      sctx.font = `800 ${Math.round(sw * 0.044)}px ${FONT_STACK}`;
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText(isTapped ? '✓  ' + tr('promo.route.step1') : tr('promo.detail.cta'), sx + sw * 0.5, btnY + btnH * 0.5 + 1);
      sctx.restore();

      // Secondary pill ("즐겨찾기 추가")
      const subBtnY = btnY + btnH + 14;
      roundRectPath(sctx, sx + pad, subBtnY, cw, btnH * 0.8, 16);
      sctx.fillStyle = 'rgba(255,255,255,0.06)';
      sctx.fill();
      sctx.strokeStyle = '#262a31';
      sctx.lineWidth = 1.2;
      sctx.stroke();
      sctx.fillStyle = '#c9ccd2';
      sctx.font = `700 ${Math.round(sw * 0.036)}px ${FONT_STACK}`;
      sctx.fillText(tr('promo.detail.subCta'), sx + sw * 0.5, subBtnY + btnH * 0.4);

      // Confirmation toast ("하차 알림 켜짐 · 내리기 전에 알려드릴게요") right after 6.03s tap
      if (tapAge >= 0.05) {
        const toastP = easeOutBack(range01(t, 6.08, 6.45), 1.25);
        const ty = lerp(sy + sh * 0.92, sy + sh * 0.84, toastP);
        roundRectPath(sctx, sx + pad, ty, cw, sw * 0.13, 14);
        sctx.fillStyle = 'rgba(12, 34, 42, 0.96)';
        sctx.fill();
        sctx.strokeStyle = '#3ddcff';
        sctx.lineWidth = 1.6;
        sctx.stroke();
        sctx.fillStyle = '#e8fbff';
        sctx.font = `700 ${Math.round(sw * 0.032)}px ${FONT_STACK}`;
        sctx.fillText(tr('promo.detail.done'), sx + sw * 0.5, ty + sw * 0.066);
      }

      // World-space button coordinates for the continuous light ribbon
      btnWorldX = phoneX;
      btnWorldY = phoneY + (btnY + btnH * 0.5 - (sy + sh * 0.5)) * zoom;
      btnWorldW = cw * zoom;
    },
  });

  // Tap impact sparks + expanding sonar ring at 6.03s
  if (tapAge >= 0 && tapAge < 0.7) {
    const rp = easeOutExpo(tapAge / 0.7);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(61,220,255,${(1 - rp) * 0.85})`;
    ctx.lineWidth = Math.max(2, (1 - rp) * 10);
    ctx.beginPath();
    ctx.arc(btnWorldX, btnWorldY, 260 * rp, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawImpactSparks(ctx, btnWorldX, btnWorldY, tapAge, 0.65, 24, 603);
  }

  // Continuous light ribbon:
  // 4.80–6.03s: wraps smoothly into & across the One-Tap button
  // 6.55–7.20s: pierces out of the screen straight toward the viewer into S4's drop beat!
  if (t < KEY_CUES.flyThrough) {
    const wrapP = easeOutCubic(range01(t, 4.75, 5.95));
    const wrapPts = sampleCubic(
      { x: btnWorldX - btnWorldW * 0.58, y: btnWorldY - 140 },
      { x: btnWorldX - btnWorldW * 0.52, y: btnWorldY + 12 },
      { x: btnWorldX + btnWorldW * 0.15, y: btnWorldY },
      { x: btnWorldX + btnWorldW * 0.52, y: btnWorldY },
      36,
    );
    drawLightRibbon(ctx, wrapPts, {
      width: isPortrait ? 10 : 9,
      intensity: (1 - range01(t, 6.1, 6.5)) * 1.15,
      progress: wrapP,
      tailFade: 0.35,
      headGlow: 1.2,
    });
  } else {
    // Piercing camera fly-through beam with strong directional motion blur streaks!
    const fp = easeInCubic(range01(t, KEY_CUES.flyThrough, 7.25));
    const beamPts = sampleCubic(
      { x: btnWorldX, y: btnWorldY },
      { x: cx + (isPortrait ? 40 : 120), y: lerp(btnWorldY, cy, 0.45) },
      { x: cx - (isPortrait ? 30 : 80), y: cy + (isPortrait ? 120 : 60) },
      { x: cx, y: lerp(cy, H * 0.88, fp) },
      32,
    );
    drawLightRibbon(ctx, beamPts, {
      width: lerp(12, 34, fp),
      intensity: 1.35,
      progress: clamp01(fp * 1.15),
      tailFade: 0.4,
      headGlow: 1.8,
      motionBlur: 1.6,
    });

    // High-speed radial motion-blur tunnel streaks as light breaks through glass
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + fp * 0.25;
      const r0 = 140 + fp * 260;
      const r1 = r0 + 180 + fp * 420;
      ctx.strokeStyle = `rgba(61,220,255,${0.28 * fp})`;
      ctx.lineWidth = 2 + fp * 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/* ============================================================================
 * S4 (7.20–10.00s) · THE ROUTE
 * 7.20s Drop Beat bursts into 3/4 Night Seoul Cityscape; cyan light traces the
 * glowing city avenue to the destination pin (9.60s) + 4-step live tracker card.
 * ========================================================================== */
function drawScene4NightRoute(
  ctx: CanvasRenderingContext2D,
  L: AspectLayout,
  t: number,
  tr: PromoTranslate,
  beat: number,
) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const enterP = easeOutExpo(range01(t, 7.12, 7.65));
  const exitP = easeInOutCubic(range01(t, 9.75, 10.4));
  const alpha = enterP * (1 - exitP);
  if (alpha <= 0.01) return;

  // Isometric / 3/4 perspective projector for Night Seoul
  const horizonY = isPortrait ? H * 0.24 : H * 0.22;
  const camTravel = range01(t, 7.2, 10.0);
  const camZ = lerp(-2.2, 2.0, easeInOutCubic(camTravel));
  const fov = isPortrait ? 640 : 880;
  const proj = (gx: number, gy: number, gz: number): Vec2 & { s: number } => {
    const rz = gz - camZ + 7.2;
    const clampedZ = Math.max(1.2, rz);
    const s = fov / clampedZ;
    return {
      x: cx + gx * s * 0.92,
      y: horizonY + (2.8 - gy) * s * 0.56 + clampedZ * (isPortrait ? 32 : 24),
      s,
    };
  };

  ctx.save();
  ctx.globalAlpha = alpha;

  // Distant Namsan Seoul Tower skyline silhouette glow on the horizon
  const skyG = ctx.createLinearGradient(0, horizonY - 160, 0, horizonY + 140);
  skyG.addColorStop(0, 'rgba(7,7,7,0)');
  skyG.addColorStop(0.55, `rgba(28, 48, 68, ${0.42 + beat * 0.14})`);
  skyG.addColorStop(1, 'rgba(7,7,7,0)');
  ctx.fillStyle = skyG;
  ctx.fillRect(0, horizonY - 160, W, 300);

  // Subtle illuminated city street grid
  ctx.strokeStyle = 'rgba(61,220,255,0.08)';
  ctx.lineWidth = 1.2;
  for (let gx = -9; gx <= 9; gx++) {
    const a = proj(gx, 0, -6.5);
    const b = proj(gx, 0, 7.5);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (let gz = -6; gz <= 7; gz++) {
    const a = proj(-9, 0, gz);
    const b = proj(9, 0, gz);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Extruded 3/4 night buildings with Squid Ink (#232F3E) bevels & warm city windows
  for (const b of CITY_BLOCKS) {
    const base = proj(b.gx, 0, b.gz);
    const top = proj(b.gx, b.bh, b.gz);
    const wPx = b.bw * base.s * 0.85;
    const hPx = Math.max(8, base.y - top.y);
    if (base.x < -120 || base.x > W + 120 || base.y < horizonY - 40 || base.y > H + 120) continue;

    // Left / front face
    ctx.fillStyle = '#0e131a';
    ctx.fillRect(base.x - wPx * 0.5, top.y, wPx, hPx);

    // Side bevel
    ctx.fillStyle = '#18212d';
    ctx.fillRect(base.x + wPx * 0.18, top.y, wPx * 0.32, hPx);

    // Rooftop rim highlight (Squid Ink + subtle cyan beat pulse)
    ctx.fillStyle = b.accentCyan ? `rgba(61,220,255,${0.26 + beat * 0.2})` : '#232f3e';
    ctx.fillRect(base.x - wPx * 0.5, top.y, wPx, Math.max(2.5, base.s * 0.04));

    // Tiny illuminated night windows
    const rows = Math.min(6, Math.max(1, Math.floor(hPx / 18)));
    for (let r = 0; r < rows; r++) {
      if ((b.litSeed + r * 7) % 3 === 0) continue;
      const wy = top.y + 8 + r * 15;
      if (wy > base.y - 6) break;
      ctx.fillStyle = (b.litSeed + r) % 4 === 0 ? 'rgba(61,220,255,0.45)' : 'rgba(255,204,132,0.34)';
      ctx.fillRect(base.x - wPx * 0.36, wy, wPx * 0.24, 3.5);
    }
  }

  // Glowing curved transit avenue spine
  const roadPts: Vec2[] = [];
  const roadSteps = 46;
  for (let i = 0; i <= roadSteps; i++) {
    const u = i / roadSteps;
    const gz = lerp(6.8, -4.4, u);
    const gx = Math.sin(gz * 0.42) * 2.1;
    const p = proj(gx, 0.04, gz);
    roadPts.push({ x: p.x, y: p.y });
  }

  // Subtle dark asphalt avenue base + dashed lane markings
  ctx.save();
  ctx.strokeStyle = 'rgba(35,47,62,0.85)';
  ctx.lineWidth = isPortrait ? 44 : 52;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  roadPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([16, 20]);
  ctx.stroke();
  ctx.restore();

  // Intermediate transit stop dots along the avenue
  [0.24, 0.52, 0.78].forEach((u, idx) => {
    const sp = samplePolyline(roadPts, u);
    const passed = range01(t, 7.25, KEY_CUES.pinLock) >= u;
    ctx.save();
    ctx.fillStyle = passed ? '#3ddcff' : '#263242';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, passed ? 8 + beat * 3 : 6, 0, Math.PI * 2);
    ctx.fill();
    if (passed) {
      ctx.strokeStyle = 'rgba(61,220,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 16 + ((t * 2 + idx) % 1) * 18, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  });

  // ONE shared continuous light ribbon racing along the night Seoul avenue to the pin (9.60s)!
  const routeProgress = easeInOutCubic(range01(t, 7.2, KEY_CUES.pinLock));
  drawLightRibbon(ctx, roadPts, {
    width: isPortrait ? 12 : 11,
    intensity: 1.2 + beat * 0.25,
    progress: routeProgress,
    tailFade: 0.14,
    headGlow: 1.35 + beat * 0.35,
    motionBlur: 0.75,
    warmBloom: 0.3,
  });

  // Destination Stop Pin at the end of the avenue (locks & pulses at 9.60s!)
  const destPt = roadPts[roadPts.length - 1];
  const pinLockAge = t - KEY_CUES.pinLock;
  const pinPop = easeOutBack(range01(t, 8.85, 9.55), 1.4);

  if (pinPop > 0.01) {
    ctx.save();
    ctx.translate(destPt.x, destPt.y);
    ctx.scale(pinPop, pinPop);

    // Expanding cyan sonar pulse when locked at 9.60s
    if (pinLockAge >= 0) {
      for (let k = 0; k < 2; k++) {
        const ringP = ((pinLockAge * 1.4 + k * 0.45) % 1);
        ctx.strokeStyle = `rgba(61,220,255,${(1 - ringP) * 0.85})`;
        ctx.lineWidth = 3 * (1 - ringP) + 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, 120 * ringP, 42 * ringP, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Glowing teardrop map pin
    ctx.shadowColor = 'rgba(61,220,255,0.75)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#3ddcff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-24, -22, -28, -56, 0, -60);
    ctx.bezierCurveTo(28, -56, 24, -22, 0, 0);
    ctx.fill();
    ctx.fillStyle = '#070a0f';
    ctx.beginPath();
    ctx.arc(0, -37, 9, 0, Math.PI * 2);
    ctx.fill();

    // Floating pin label pill
    const pinLabel = tr('promo.route.pin');
    ctx.font = `800 20px ${FONT_STACK}`;
    const lw = ctx.measureText(pinLabel).width + 32;
    ctx.shadowBlur = 16;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    roundRectPath(ctx, -lw * 0.5, -104, lw, 36, 18);
    ctx.fillStyle = 'rgba(11,12,15,0.92)';
    ctx.fill();
    ctx.strokeStyle = '#3ddcff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pinLabel, 0, -85.5);
    ctx.restore();
  }

  // Floating 4-Step Live Tracker Card (dedicated placement for 16:9 vs 9:16)
  drawTrackerCard(ctx, L, t, tr, routeProgress, beat);

  ctx.restore();
}

function drawTrackerCard(
  ctx: CanvasRenderingContext2D,
  L: AspectLayout,
  t: number,
  tr: PromoTranslate,
  progress: number,
  beat: number,
) {
  const { width: W, height: H, isPortrait } = L;
  const cardP = easeOutBack(range01(t, 7.45, 8.05), 1.15);
  if (cardP <= 0.01) return;

  const cw = isPortrait ? W - 120 : 540;
  const ch = isPortrait ? 210 : 190;
  const x = isPortrait ? 60 : W - cw - 86;
  const y = isPortrait ? H - ch - 270 : H - ch - 135;

  ctx.save();
  ctx.translate(x + cw * 0.5, y + ch * 0.5);
  ctx.scale(lerp(0.88, 1, cardP), lerp(0.88, 1, cardP));
  ctx.globalAlpha = cardP;
  ctx.translate(-cw * 0.5, -ch * 0.5);

  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 36;
  roundRectPath(ctx, 0, 0, cw, ch, 26);
  ctx.fillStyle = 'rgba(17, 21, 28, 0.90)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(61,220,255,${0.32 + beat * 0.22})`;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#3ddcff';
  ctx.beginPath();
  ctx.arc(34, 42, 6 + beat * 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tr('promo.route.live'), 50, 42);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${isPortrait ? 30 : 28}px ${FONT_STACK}`;
  ctx.fillText(tr('promo.route.title'), 28, 84);

  // 4-Step progress bar
  const steps = [
    tr('promo.route.step1'),
    tr('promo.route.step2'),
    tr('promo.route.step3'),
    tr('promo.route.step4'),
  ];
  const barLeft = 44;
  const barRight = cw - 44;
  const barY = ch - 62;

  ctx.strokeStyle = '#28303d';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(barLeft, barY);
  ctx.lineTo(barRight, barY);
  ctx.stroke();

  ctx.strokeStyle = '#3ddcff';
  ctx.shadowColor = '#3ddcff';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(barLeft, barY);
  ctx.lineTo(lerp(barLeft, barRight, progress), barY);
  ctx.stroke();
  ctx.shadowBlur = 0;

  steps.forEach((label, idx) => {
    const u = idx / 3;
    const sx = lerp(barLeft, barRight, u);
    const active = progress >= u - 0.04;
    ctx.fillStyle = active ? '#3ddcff' : '#1b2028';
    ctx.strokeStyle = active ? '#ffffff' : '#535b68';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, barY, active ? 9 : 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = active ? '#eef8ff' : '#7b8391';
    ctx.font = `${active ? 700 : 600} ${isPortrait ? 19 : 17}px ${FONT_STACK}`;
    ctx.textAlign = idx === 0 ? 'left' : idx === 3 ? 'right' : 'center';
    ctx.fillText(label, sx, barY + 28);
  });

  ctx.restore();
}

/* ============================================================================
 * S5 (10.00–13.30s) · THE STOP (homage to S5 "The door")
 * Night Seoul floating bus stop sign hovered in 2.5D depth; cyan light coils
 * around it & etches bold "경복궁" badge at 10.83s → lands with thud at 12.00s
 * → authentic frosted-glass iOS Lock-Screen Notification drops from top!
 * ========================================================================== */
function drawScene5BusStop(
  ctx: CanvasRenderingContext2D,
  L: AspectLayout,
  t: number,
  tr: PromoTranslate,
  beat: number,
) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const enterP = easeOutExpo(range01(t, 9.85, 10.45));
  const exitP = easeInOutCubic(range01(t, 13.0, 13.6));
  const alpha = enterP * (1 - exitP);
  if (alpha <= 0.01) return;

  // Floating levitation before 12.00s → crisp weighted landing at 12.00s!
  const landP = easeOutExpo(range01(t, 11.72, KEY_CUES.signLand));
  const landAge = t - KEY_CUES.signLand;
  const hoverOffset = (1 - landP) * (Math.sin(t * 3.8) * 16 - 46);
  const landBounce = landAge >= 0 && landAge < 0.35 ? Math.sin((landAge / 0.35) * Math.PI) * 10 : 0;

  const signW = isPortrait ? 620 : 640;
  const signH = isPortrait ? 430 : 390;
  const signCx = cx;
  const signCy = cy + (isPortrait ? 70 : 52) + hoverOffset + landBounce;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Moody night street wet-asphalt reflection plane below the stop
  const floorY = cy + (isPortrait ? 390 : 300);
  const floorG = ctx.createRadialGradient(cx, floorY, 10, cx, floorY, signW * 0.85);
  floorG.addColorStop(0, `rgba(61,220,255,${0.16 + (landAge >= 0 ? 0.14 : 0)})`);
  floorG.addColorStop(0.55, 'rgba(20,30,44,0.22)');
  floorG.addColorStop(1, 'rgba(7,7,7,0)');
  ctx.fillStyle = floorG;
  ctx.beginPath();
  ctx.ellipse(cx, floorY, signW * 0.85, 90, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dynamic soft contact shadow (tightens & darkens as the sign lands at 12.00s)
  const shadowScale = lerp(0.75, 1.0, landP);
  ctx.fillStyle = `rgba(0,0,0,${lerp(0.35, 0.78, landP)})`;
  ctx.beginPath();
  ctx.ellipse(cx, floorY, signW * 0.44 * shadowScale, 26 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Floor cyan impact ring when landing hits at 12.00s
  if (landAge >= 0 && landAge < 0.85) {
    const rp = easeOutExpo(landAge / 0.85);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(61,220,255,${(1 - rp) * 0.8})`;
    ctx.lineWidth = Math.max(2, (1 - rp) * 9);
    ctx.beginPath();
    ctx.ellipse(cx, floorY, signW * 0.9 * rp, 68 * rp, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawImpactSparks(ctx, cx, floorY - 12, landAge, 0.7, 26, 1200);
  }

  // BACK half of the 3D coiling light ribbon (passes BEHIND the floating sign)
  const coilP = easeInOutCubic(range01(t, 10.0, 11.45));
  const backCoil = sampleCubic(
    { x: signCx - signW * 0.72, y: signCy + 140 },
    { x: signCx - signW * 0.56, y: signCy - signH * 0.58 },
    { x: signCx + signW * 0.56, y: signCy - signH * 0.52 },
    { x: signCx + signW * 0.64, y: signCy - 24 },
    34,
  );
  drawLightRibbon(ctx, backCoil, {
    width: 9,
    intensity: 0.75 * (1 - range01(t, 12.4, 13.2)),
    progress: clamp01(coilP * 1.35),
    tailFade: 0.3,
    headGlow: 0.6,
    defocus: 0.45,
  });

  // Metallic transit sign pole extending down to street plane
  const poleGrad = ctx.createLinearGradient(signCx - 16, 0, signCx + 16, 0);
  poleGrad.addColorStop(0, '#1c2129');
  poleGrad.addColorStop(0.35, '#596372');
  poleGrad.addColorStop(0.65, '#2b323d');
  poleGrad.addColorStop(1, '#12151a');
  ctx.fillStyle = poleGrad;
  ctx.fillRect(signCx - 14, signCy + signH * 0.45, 28, Math.max(20, floorY - (signCy + signH * 0.45)));

  // Detailed 2.5D Seoul Night Bus Stop Housing (bevels, metallic rim, blue transit header, LED ticker)
  const sx = signCx - signW * 0.5;
  const sy = signCy - signH * 0.5;

  // Outer gunmetal bevel
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 24;
  roundRectPath(ctx, sx - 10, sy - 10, signW + 20, signH + 20, 34);
  const frameGrad = ctx.createLinearGradient(sx, sy, sx + signW, sy + signH);
  frameGrad.addColorStop(0, '#4f5866');
  frameGrad.addColorStop(0.25, '#222832');
  frameGrad.addColorStop(0.65, '#3a4250');
  frameGrad.addColorStop(1, '#181c24');
  ctx.fillStyle = frameGrad;
  ctx.fill();
  ctx.restore();

  // Inner dark sign panel
  roundRectPath(ctx, sx, sy, signW, signH, 26);
  ctx.fillStyle = '#0d1118';
  ctx.fill();

  // Top authentic Seoul Blue Transit Header bar
  ctx.save();
  roundRectPath(ctx, sx, sy, signW, signH, 26);
  ctx.clip();
  const topH = 82;
  const blueGrad = ctx.createLinearGradient(sx, sy, sx + signW, sy + topH);
  blueGrad.addColorStop(0, '#164596');
  blueGrad.addColorStop(1, '#0e2d66');
  ctx.fillStyle = blueGrad;
  ctx.fillRect(sx, sy, signW, topH);

  // Subtle bus icon + header text
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `700 22px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('🚌  ' + tr('promo.stop.header'), sx + 32, sy + topH * 0.52);

  // 402 route badge in header
  roundRectPath(ctx, sx + signW - 134, sy + 20, 102, 42, 12);
  ctx.fillStyle = '#34d27b';
  ctx.fill();
  ctx.fillStyle = '#04140b';
  ctx.font = `900 22px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('402', sx + signW - 83, sy + 42);

  // Etched bold Korean stop name ("경복궁") illuminated by the light sweep at 10.83s!
  const etchP = easeOutExpo(range01(t, KEY_CUES.signEtch, 11.65));
  ctx.save();
  ctx.globalAlpha = 0.14 + etchP * 0.86;
  if (etchP > 0.1) {
    ctx.shadowColor = `rgba(61,220,255,${0.65 * etchP})`;
    ctx.shadowBlur = 24 * etchP;
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${isPortrait ? 92 : 88}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tr('promo.stop.name'), signCx, signCy + 2);
  ctx.restore();

  // Sub-label (English / stop ID)
  ctx.fillStyle = '#9aa7b8';
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(tr('promo.stop.sub'), signCx, signCy + 68);

  // Glowing LED dot-matrix ticker strip at bottom of sign
  const ledY = sy + signH - 68;
  roundRectPath(ctx, sx + 26, ledY, signW - 52, 46, 12);
  ctx.fillStyle = '#06090e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(61,220,255,0.28)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = landAge >= 0 ? '#3ddcff' : '#ffbe50';
  ctx.font = `800 21px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(tr('promo.stop.led'), signCx, ledY + 24);

  // Subtle diagonal night-glass reflection streak across the sign housing
  const glassG = ctx.createLinearGradient(sx, sy, sx + signW * 0.8, sy + signH);
  glassG.addColorStop(0, 'rgba(255,255,255,0.09)');
  glassG.addColorStop(0.32, 'rgba(255,255,255,0.02)');
  glassG.addColorStop(0.5, 'rgba(255,255,255,0)');
  glassG.addColorStop(1, 'rgba(61,220,255,0.06)');
  ctx.fillStyle = glassG;
  ctx.fillRect(sx, sy, signW, signH);
  ctx.restore();

  // FRONT half of the coiling light ribbon sweeping across the front of the sign at 10.83s (printing the mark!)
  const frontP = easeOutExpo(range01(t, 10.65, 11.7));
  const frontCoil = sampleCubic(
    { x: signCx + signW * 0.64, y: signCy - 24 },
    { x: signCx + signW * 0.24, y: signCy + 115 },
    { x: signCx - signW * 0.24, y: signCy + 115 },
    { x: signCx - signW * 0.56, y: signCy + 54 },
    36,
  );
  if (frontP > 0.01) {
    drawLightRibbon(ctx, frontCoil, {
      width: 10,
      intensity: 1.2 * (1 - range01(t, 12.6, 13.35)),
      progress: frontP,
      tailFade: 0.25,
      headGlow: 1.25 + beat * 0.2,
      motionBlur: (1 - frontP) * 0.9,
    });
  }

  // Authentic Frosted-Glass iOS Lock-Screen Notification drops in right on the 12.00s thud!
  if (landAge >= -0.02) {
    const notiP = easeOutBack(range01(t, KEY_CUES.signLand, 12.52), 1.35);
    const notiW = isPortrait ? W - 96 : 680;
    const notiH = isPortrait ? 148 : 124;
    const notiX = cx - notiW * 0.5;
    const notiY = lerp(-notiH - 30, isPortrait ? 190 : 88, notiP);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 16;
    roundRectPath(ctx, notiX, notiY, notiW, notiH, 30);
    ctx.fillStyle = 'rgba(26, 31, 40, 0.92)';
    ctx.fill();
    ctx.shadowBlur = 0;

    // Hairline iOS glass highlight rim
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Official cyan TAYOU badge icon inside notification
    drawTayouWordmark(ctx, {
      cx: notiX + 64,
      cy: notiY + notiH * 0.5,
      width: isPortrait ? 78 : 70,
      asBadge: true,
      showTrack: true,
    });

    // Notification copy
    const tx = notiX + 122;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3ddcff';
    ctx.font = `700 ${isPortrait ? 21 : 18}px ${FONT_STACK}`;
    ctx.fillText(tr('promo.noti.app'), tx, notiY + notiH * 0.27);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#8b95a5';
    ctx.font = `600 ${isPortrait ? 20 : 17}px ${FONT_STACK}`;
    ctx.fillText(tr('promo.noti.now'), notiX + notiW - 28, notiY + notiH * 0.27);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${isPortrait ? 29 : 25}px ${FONT_STACK}`;
    ctx.fillText(tr('promo.noti.title'), tx, notiY + notiH * 0.54);

    ctx.fillStyle = '#d3dbe6';
    ctx.font = `600 ${isPortrait ? 23 : 20}px ${FONT_STACK}`;
    ctx.fillText(tr('promo.noti.body'), tx, notiY + notiH * 0.78);
    ctx.restore();
  }

  ctx.restore();
}

/* ============================================================================
 * S6 (13.30–16.50s) · TAP TO STOP (homage to S6 "A to Z")
 * Phase A (13.30–14.80s): "기다림 없이, 놓침 없이." — animated Seoul transit light
 * imagery plays INSIDE the masked glyphs, then snaps to crisp white + electric cyan!
 * Phase B (14.80–16.50s): Reassembles smoothly into "탈 때부터 내릴 때까지." while
 * ONE shared light ribbon draws the signature route line & station dot underneath.
 * ========================================================================== */
function drawScene6Typography(
  ctx: CanvasRenderingContext2D,
  L: AspectLayout,
  t: number,
  tr: PromoTranslate,
  beat: number,
) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const enterP = easeOutExpo(range01(t, 13.25, 13.75));
  const exitP = easeInCubic(range01(t, 16.45, 16.82));
  const alpha = enterP * (1 - exitP);
  if (alpha <= 0.01) return;

  const morphP = easeInOutCubic(range01(t, KEY_CUES.typoMorph, 15.35));
  // Fill-to-clean transition: 13.30–14.25 shows rich animated imagery inside the glyphs, then snaps clean!
  const cleanP = easeOutCubic(range01(t, 14.05, 14.55));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Phase A: "기다림 없이, 놓침 없이."
  if (morphP < 0.99) {
    const aAlpha = 1 - morphP;
    const scaleA = lerp(1.16, 1.0, enterP) * (1 - morphP * 0.14);
    const line1a = tr('promo.typo.line1a');
    const line1b = tr('promo.typo.line1b');
    const fontSize = isPortrait ? 116 : 138;

    ctx.save();
    ctx.globalAlpha = alpha * aAlpha;
    ctx.translate(cx, cy - morphP * 60);
    ctx.scale(scaleA, scaleA);
    ctx.translate(-cx, -cy);

    // Render animated transit imagery MASKED INSIDE the typography glyphs via offscreen source-in buffer!
    const mc = getMaskCanvas(W, H);
    if (mc && cleanP < 0.98) {
      const mctx = mc.getContext('2d');
      if (mctx) {
        mctx.clearRect(0, 0, W, H);
        mctx.font = `900 ${fontSize}px ${FONT_STACK}`;
        mctx.textAlign = 'center';
        mctx.textBaseline = 'middle';
        mctx.fillStyle = '#ffffff';
        const gap = fontSize * 1.18;
        mctx.fillText(line1a, cx, cy - gap * 0.5);
        mctx.fillText(line1b, cx, cy + gap * 0.5);

        mctx.globalCompositeOperation = 'source-in';
        // Animated high-speed Seoul night transit light-trails inside the letters
        const bgGrad = mctx.createLinearGradient(0, cy - 220, W, cy + 220);
        bgGrad.addColorStop(0, '#0c233a');
        bgGrad.addColorStop(0.35, '#1d8fb5');
        bgGrad.addColorStop(0.62, '#ff9a52');
        bgGrad.addColorStop(1, '#3ddcff');
        mctx.fillStyle = bgGrad;
        mctx.fillRect(0, 0, W, H);

        // Sweeping glowing subway/bus light streaks inside the letterforms
        for (let i = 0; i < 18; i++) {
          const sx = ((t * (380 + i * 35) + i * 190) % (W + 500)) - 250;
          const sy = cy - 220 + (i / 17) * 440;
          const sg = mctx.createLinearGradient(sx - 240, sy, sx + 120, sy);
          sg.addColorStop(0, 'rgba(61,220,255,0)');
          sg.addColorStop(0.65, i % 3 === 0 ? 'rgba(255,190,80,0.95)' : 'rgba(61,220,255,0.95)');
          sg.addColorStop(1, 'rgba(255,255,255,0.95)');
          mctx.strokeStyle = sg;
          mctx.lineWidth = 10 + (i % 4) * 5;
          mctx.beginPath();
          mctx.moveTo(sx - 240, sy);
          mctx.lineTo(sx + 120, sy);
          mctx.stroke();
        }
        mctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(mc, 0, 0);
      }
    }

    // Crisp clean typography snaps over the photo-filled mask: Line 1a pure white, Line 1b electric cyan!
    if (cleanP > 0.01) {
      const gap = fontSize * 1.18;
      ctx.save();
      ctx.globalAlpha = alpha * aAlpha * cleanP;
      ctx.font = `900 ${fontSize}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line1a, cx, cy - gap * 0.5);

      ctx.shadowColor = `rgba(61,220,255,${0.72 + beat * 0.25})`;
      ctx.shadowBlur = 30;
      ctx.fillStyle = '#3ddcff';
      ctx.fillText(line1b, cx, cy + gap * 0.5);
      ctx.restore();
    }

    // Continuous light ribbon sweeps across Phase A text to "wipe" transit imagery into clean typography
    const wipeP = easeInOutCubic(range01(t, 13.55, 14.9));
    if (wipeP > 0.01 && wipeP < 0.99) {
      const span = isPortrait ? W * 0.78 : W * 0.62;
      const wipePts = sampleCubic(
        { x: cx - span * 0.56, y: cy + 32 },
        { x: cx - span * 0.18, y: cy - 70 },
        { x: cx + span * 0.2, y: cy + 70 },
        { x: cx + span * 0.56, y: cy + 28 },
        36,
      );
      drawLightRibbon(ctx, wipePts, {
        width: isPortrait ? 10 : 9,
        intensity: (1 - morphP) * 1.15,
        progress: wipeP,
        tailFade: 0.48,
        headGlow: 1.25,
        motionBlur: 0.8,
      });
    }

    ctx.restore();
  }

  // Phase B (14.80–16.50s): Reassembles into "탈 때부터 내릴 때까지." + route arrow drawn by ONE shared ribbon!
  if (morphP > 0.05) {
    const bP = easeOutExpo(range01(t, 14.95, 15.55));
    const line2 = tr('promo.typo.line2');
    const size2 = isPortrait ? 86 : 112;
    // Slight inward pull right before 16.80s hero slam (16.50–16.80s reverse swell!)
    const swellPull = easeInCubic(range01(t, KEY_CUES.musicPause, KEY_CUES.heroHit));
    const sc = lerp(0.88, 1.0, bP) * (1 - swellPull * 0.12);

    ctx.save();
    ctx.globalAlpha = alpha * bP;
    ctx.translate(cx, cy - 26);
    ctx.scale(sc, sc);
    ctx.font = `900 ${size2}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line2, 0, 0);
    ctx.restore();

    // Shared continuous light ribbon draws the signature route underline + station dot beneath the line!
    const lineSpan = isPortrait ? W * 0.72 : Math.min(W * 0.56, 980);
    const barY = cy + (isPortrait ? 78 : 88);
    const drawP = easeOutExpo(range01(t, 15.1, 16.3));

    // Gently curves into a sleek subtle arc like the Amazon A→Z smile, then flattens into the TAYOU route bar!
    const curveSag = (1 - swellPull) * (isPortrait ? 36 : 42);
    const underlinePts = sampleCubic(
      { x: cx - lineSpan * 0.5, y: barY },
      { x: cx - lineSpan * 0.16, y: barY + curveSag },
      { x: cx + lineSpan * 0.18, y: barY + curveSag },
      { x: cx + lineSpan * 0.5, y: barY },
      44,
    );
    drawLightRibbon(ctx, underlinePts, {
      width: isPortrait ? 12 : 11,
      intensity: 1.25 + swellPull * 0.5,
      progress: drawP,
      tailFade: 0.08,
      headGlow: 1.3 + swellPull * 0.9,
      motionBlur: (1 - drawP) * 0.7,
    });

    // Station node dot snaps onto the underline
    const dotPos = samplePolyline(underlinePts, 0.72);
    if (drawP > 0.72) {
      const dp = easeOutBack(range01(drawP, 0.72, 0.95));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#3ddcff';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(dotPos.x, dotPos.y, 13 * dp, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}

/* ============================================================================
 * S7 (16.50–19.20s) · HERO
 * 16.50s music pause & reverse visual implosion → 16.80s massive hero slam snaps
 * light line into official TAYOU wordmark → tip light softly defocuses into a bokeh orb!
 * ========================================================================== */
function drawScene7Hero(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const exitP = easeInOutCubic(range01(t, 18.95, 19.5));
  const alpha = 1 - exitP;
  if (alpha <= 0.01) return;

  // Reverse swell implosion rays (16.50–16.80s) pulling light energy into center!
  if (t >= KEY_CUES.musicPause && t < KEY_CUES.heroHit) {
    const sw = range01(t, KEY_CUES.musicPause, KEY_CUES.heroHit);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const rOuter = lerp(520, 40, easeInCubic(sw));
      const rInner = Math.max(0, rOuter - 160);
      ctx.strokeStyle = `rgba(61,220,255,${sw * 0.55})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
      ctx.lineTo(cx + Math.cos(ang) * rInner, cy + Math.sin(ang) * rInner);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (t < KEY_CUES.heroHit) return;

  const hitAge = t - KEY_CUES.heroHit;
  const settleScale = lerp(1.14, 1.0, easeOutExpo(range01(t, KEY_CUES.heroHit, 17.6)));
  const defocusP = easeInOutCubic(range01(t, KEY_CUES.defocusStart, 19.15));
  const markW = isPortrait ? W * 0.78 : W * 0.54;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(settleScale, settleScale);
  ctx.translate(-cx, -cy);

  // Wordmark fades smoothly as final tip bokeh racks out of focus (17.90–19.20s)
  const wordAlpha = alpha * (1 - defocusP * 0.72);
  const { trackStart, trackNode, trackEnd } = drawTayouWordmark(ctx, {
    cx,
    cy: cy - (isPortrait ? 32 : 16),
    width: markW,
    alpha: wordAlpha,
    reveal: 1,
    showTrack: false,
    glow: 1.0,
  });

  // Hero impact shockwave & sparks at 16.80s
  if (hitAge < 0.9) {
    const sp = easeOutExpo(hitAge / 0.9);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(61,220,255,${(1 - sp) * 0.75 * alpha})`;
    ctx.lineWidth = Math.max(1.5, (1 - sp) * 14);
    ctx.beginPath();
    ctx.arc(trackNode.x, trackNode.y, (isPortrait ? 440 : 560) * sp, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawImpactSparks(ctx, trackNode.x, trackNode.y, hitAge, 0.82, 32, 1680);
  }

  // Inactive faint base track
  ctx.save();
  ctx.globalAlpha = wordAlpha * 0.24;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = isPortrait ? 11 : 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(trackStart.x, trackStart.y);
  ctx.lineTo(trackEnd.x, trackEnd.y);
  ctx.stroke();
  ctx.restore();

  // ONE shared continuous light ribbon locked into the official active segment (O → U)
  // As defocusP rises (17.90–19.20s), the ribbon softens and its tip expands into a single cinema bokeh dot!
  const heroTrackPts = [trackNode, { x: lerp(trackNode.x, trackEnd.x, 0.5), y: trackNode.y }, trackEnd];
  drawLightRibbon(ctx, heroTrackPts, {
    width: isPortrait ? 12 : 11,
    intensity: alpha * (1 - defocusP * 0.55) * 1.18,
    progress: easeOutExpo(range01(t, KEY_CUES.heroHit, 17.25)),
    headGlow: 1.3 + defocusP * 2.2,
    defocus: defocusP * 2.4,
    warmBloom: 0.22,
  });

  // Shallow-DoF final luminous dot defocus expansion at the tip (homage to S7 defocus!)
  if (defocusP > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const orbX = lerp(trackEnd.x, cx, defocusP * 0.65);
    const orbY = lerp(trackEnd.y, cy, defocusP * 0.65);
    const orbR = lerp(24, isPortrait ? 210 : 240, defocusP);
    const g = ctx.createRadialGradient(orbX, orbY, 0, orbX, orbY, orbR);
    g.addColorStop(0, `rgba(255,255,255,${0.55 * (1 - defocusP * 0.5) * alpha})`);
    g.addColorStop(0.32, `rgba(61,220,255,${0.48 * (1 - defocusP * 0.25) * alpha})`);
    g.addColorStop(0.75, `rgba(61,220,255,${0.18 * alpha})`);
    g.addColorStop(1, 'rgba(61,220,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(orbX, orbY, orbR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle URL reveal under hero mark
  const urlP = easeOutCubic(range01(t, 17.35, 17.95)) * (1 - defocusP * 0.85);
  if (urlP > 0.01) {
    ctx.save();
    ctx.globalAlpha = alpha * urlP;
    ctx.fillStyle = '#c9d7e6';
    ctx.font = `700 ${isPortrait ? 38 : 34}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('tayou.co.kr', cx, trackNode.y + (isPortrait ? 92 : 76));
    ctx.restore();
  }

  ctx.restore();
}

/* ============================================================================
 * S8 (19.20–21.20s) · END CARD
 * Clean obsidian end card with official TAYOU badge, tayou.co.kr,
 * 4-language chips (한국어 · EN · 日本語 · 中文), tagline, & pure-code credit.
 * ========================================================================== */
function drawScene8EndCard(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number, tr: PromoTranslate) {
  const { width: W, height: H, cx, cy, isPortrait } = L;
  const p = easeOutQuint(range01(t, 19.15, 19.9));
  if (p <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = p;

  // Official cyan rounded TAYOU icon badge
  const badgeSize = isPortrait ? 186 : 156;
  const badgeY = cy - (isPortrait ? 190 : 138);
  ctx.save();
  ctx.shadowColor = 'rgba(61,220,255,0.42)';
  ctx.shadowBlur = 46;
  drawTayouWordmark(ctx, {
    cx,
    cy: badgeY,
    width: badgeSize,
    asBadge: true,
    showTrack: true,
  });
  ctx.restore();

  // Brand URL
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${isPortrait ? 70 : 62}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('tayou.co.kr', cx, cy + (isPortrait ? 8 : 16));

  // Tagline
  ctx.fillStyle = '#9aa8b8';
  ctx.font = `600 ${isPortrait ? 32 : 28}px ${FONT_STACK}`;
  ctx.fillText(tr('promo.end.tagline'), cx, cy + (isPortrait ? 78 : 74));

  // Language chips row (KO · EN · JA · ZH)
  const chips = [LANG_NAMES.ko, 'EN', LANG_NAMES.ja, LANG_NAMES.zh];
  const chipW = isPortrait ? 148 : 126;
  const chipH = isPortrait ? 52 : 44;
  const chipGap = 16;
  const totalW = chips.length * chipW + (chips.length - 1) * chipGap;
  const startX = cx - totalW * 0.5;
  const chipY = cy + (isPortrait ? 144 : 126);

  chips.forEach((label, idx) => {
    const x = startX + idx * (chipW + chipGap);
    roundRectPath(ctx, x, chipY, chipW, chipH, chipH * 0.5);
    ctx.fillStyle = idx === 0 ? 'rgba(61,220,255,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = idx === 0 ? 'rgba(61,220,255,0.65)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = idx === 0 ? '#3ddcff' : '#dbe3ec';
    ctx.font = `700 ${isPortrait ? 23 : 20}px ${FONT_STACK}`;
    ctx.fillText(label, x + chipW * 0.5, chipY + chipH * 0.5 + 1);
  });

  // Subtle ribbon flourish underneath
  const flW = isPortrait ? 260 : 280;
  drawLightRibbon(
    ctx,
    [
      { x: cx - flW * 0.5, y: chipY + chipH + 46 },
      { x: cx + flW * 0.5, y: chipY + chipH + 46 },
    ],
    { width: 5, intensity: 0.72 * p, progress: p, headGlow: 0.85 },
  );

  // Subtle creator / spec credit
  ctx.fillStyle = 'rgba(149,155,166,0.62)';
  ctx.font = `600 ${isPortrait ? 20 : 17}px ${FONT_STACK}`;
  ctx.fillText(tr('promo.end.credit'), cx, H - (isPortrait ? 260 : 96));

  ctx.restore();
}

/** Crisp cinema subtitle strip synced to the 8 VO beats in the safe zone. */
function drawSubtitleBar(ctx: CanvasRenderingContext2D, L: AspectLayout, t: number, tr: PromoTranslate) {
  const key = activeVoKey(t);
  if (!key) return;
  const text = tr(key);
  if (!text) return;

  const { width: W, height: H, cx, isPortrait } = L;
  const fontSize = isPortrait ? 36 : 30;
  ctx.save();
  ctx.font = `700 ${fontSize}px ${FONT_STACK}`;
  const maxTextW = W - L.safeSide * 2 - 48;
  const tw = Math.min(maxTextW, ctx.measureText(text).width);
  const pillW = tw + 56;
  const pillH = isPortrait ? 74 : 60;
  const pillY = H - (isPortrait ? 210 : 116);

  roundRectPath(ctx, cx - pillW * 0.5, pillY - pillH * 0.5, pillW, pillH, pillH * 0.5);
  ctx.fillStyle = 'rgba(7, 9, 13, 0.74)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(61, 220, 255, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#f2f6fa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, pillY + 1, maxTextW);
  ctx.restore();
}
