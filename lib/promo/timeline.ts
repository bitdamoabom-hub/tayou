// Pure timeline, easing, camera shake, beat-sync, and dual-aspect layout math for the TAYOU 60fps promo.
// Beat sheet mirrors the 21.20s (19.20s main + 2.00s end card), 100 BPM (1 bar = 2.40s) F-major spec.

export const FPS = 60;
export const MAIN_DURATION_SEC = 19.2;
export const END_CARD_SEC = 2.0;
export const TOTAL_DURATION_SEC = 21.2;
export const TOTAL_FRAMES = Math.round(TOTAL_DURATION_SEC * FPS); // 1272 frames
export const BPM = 100;
export const BEAT_SEC = 60 / BPM; // 0.60s
export const BAR_SEC = BEAT_SEC * 4; // 2.40s

export type AspectRatio = '16:9' | '9:16';
export type SceneId = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7' | 's8';

export interface SceneDef {
  id: SceneId;
  start: number;
  end: number;
  voStart: number;
  voEnd: number;
}

export const SCENES: readonly SceneDef[] = [
  { id: 's1', start: 0.0, end: 1.6, voStart: 0.5, voEnd: 1.55 },
  { id: 's2', start: 1.6, end: 4.8, voStart: 2.1, voEnd: 4.65 },
  { id: 's3', start: 4.8, end: 7.2, voStart: 5.1, voEnd: 7.05 },
  { id: 's4', start: 7.2, end: 10.0, voStart: 7.5, voEnd: 9.85 },
  { id: 's5', start: 10.0, end: 13.3, voStart: 10.4, voEnd: 13.1 },
  { id: 's6', start: 13.3, end: 16.5, voStart: 13.5, voEnd: 16.3 },
  { id: 's7', start: 16.5, end: 19.2, voStart: 17.5, voEnd: 19.0 },
  { id: 's8', start: 19.2, end: 21.2, voStart: 19.4, voEnd: 21.1 },
] as const;

export const KEY_CUES = {
  slamHit: 0.17,
  phoneEnter: 2.4,
  typingStart: 2.7,
  typingEnd: 3.9,
  cardsFan: 4.0,
  oneTap: 6.03,
  flyThrough: 6.55,
  dropBeat: 7.2,
  pinLock: 9.6,
  signEtch: 10.83,
  signLand: 12.0,
  typoMorph: 14.8,
  musicPause: 16.5,
  heroHit: 16.8,
  defocusStart: 17.9,
} as const;

export interface AspectLayout {
  aspect: AspectRatio;
  width: number;
  height: number;
  isPortrait: boolean;
  cx: number;
  cy: number;
  scale: number;
  safeTop: number;
  safeBottom: number;
  safeSide: number;
  phoneW: number;
  phoneH: number;
}

export function getAspectLayout(aspect: AspectRatio): AspectLayout {
  if (aspect === '9:16') {
    return {
      aspect,
      width: 1080,
      height: 1920,
      isPortrait: true,
      cx: 540,
      cy: 960,
      scale: 1,
      safeTop: 180,
      safeBottom: 240,
      safeSide: 72,
      phoneW: 540,
      phoneH: 1120,
    };
  }
  return {
    aspect,
    width: 1920,
    height: 1080,
    isPortrait: false,
    cx: 960,
    cy: 540,
    scale: 1,
    safeTop: 72,
    safeBottom: 110,
    safeSide: 110,
    phoneW: 390,
    phoneH: 810,
  };
}

export const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Normalized 0..1 progress of time t inside [start, end]. */
export function range01(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

export const easeOutCubic = (x: number): number => {
  const c = clamp01(x);
  return 1 - Math.pow(1 - c, 3);
};

export const easeInCubic = (x: number): number => {
  const c = clamp01(x);
  return c * c * c;
};

export const easeInOutCubic = (x: number): number => {
  const c = clamp01(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};

export const easeOutExpo = (x: number): number => {
  const c = clamp01(x);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
};

export const easeOutQuint = (x: number): number => {
  const c = clamp01(x);
  return 1 - Math.pow(1 - c, 5);
};

export const easeOutBack = (x: number, overshoot = 1.55): number => {
  const c = clamp01(x);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + overshoot * Math.pow(c - 1, 2);
};

export function sceneAt(t: number): SceneDef {
  const clamped = Math.max(0, Math.min(TOTAL_DURATION_SEC - 0.0001, t));
  for (const s of SCENES) {
    if (clamped >= s.start && clamped < s.end) return s;
  }
  return SCENES[SCENES.length - 1];
}

export function timeToFrame(t: number): number {
  return Math.max(0, Math.min(TOTAL_FRAMES, Math.round(t * FPS)));
}

/** 0..1 kick pulse synced to 100 BPM starting at the 7.20s drop and stopping at 16.50s pause. */
export function beatPulse(t: number): number {
  if (t < KEY_CUES.dropBeat || t >= KEY_CUES.musicPause) return 0;
  const elapsed = t - KEY_CUES.dropBeat;
  const inBeat = (elapsed % BEAT_SEC) / BEAT_SEC;
  return Math.pow(Math.max(0, 1 - inBeat * 3.4), 2.2);
}

/** Deterministic damped camera shake from the major impact timestamps. */
export function cameraShake(t: number): { x: number; y: number; rot: number; flash: number } {
  const impacts: readonly [number, number, number][] = [
    [KEY_CUES.slamHit, 26, 0.34],
    [KEY_CUES.oneTap, 10, 0.22],
    [KEY_CUES.dropBeat, 22, 0.36],
    [KEY_CUES.signLand, 18, 0.32],
    [KEY_CUES.heroHit, 24, 0.42],
  ];
  let x = 0;
  let y = 0;
  let rot = 0;
  let flash = 0;
  for (const [hitT, amp, dur] of impacts) {
    const dt = t - hitT;
    if (dt >= 0 && dt < dur) {
      const env = Math.pow(1 - dt / dur, 2.2);
      const w = dt * 68;
      x += Math.sin(w * 1.13 + hitT * 11) * amp * env;
      y += Math.cos(w * 1.47 + hitT * 17) * amp * env;
      rot += Math.sin(w * 0.85) * 0.012 * (amp / 24) * env;
      flash = Math.max(flash, Math.pow(1 - Math.min(1, dt / 0.22), 2) * (amp / 26));
    }
  }
  return { x, y, rot, flash };
}

/** Continuous subtle handheld/cinema drift so the camera never feels static. */
export function cameraFloat(t: number): { x: number; y: number; rot: number } {
  return {
    x: Math.sin(t * 0.72) * 8 + Math.cos(t * 1.31) * 3.5,
    y: Math.cos(t * 0.58) * 6 + Math.sin(t * 1.17) * 2.5,
    rot: Math.sin(t * 0.43) * 0.0045,
  };
}

/** Deterministic PRNG (Mulberry32) so bokeh, buildings, and sparks are identical across frames & exports. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Active VO caption key at timestamp t, or null during silent breaths. */
export function activeVoKey(t: number): `promo.vo.${SceneId}` | null {
  for (const s of SCENES) {
    if (t >= s.voStart && t <= s.voEnd) return `promo.vo.${s.id}`;
  }
  return null;
}
