import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BAR_SEC,
  BEAT_SEC,
  BPM,
  FPS,
  KEY_CUES,
  MAIN_DURATION_SEC,
  SCENES,
  TOTAL_DURATION_SEC,
  TOTAL_FRAMES,
  activeVoKey,
  beatPulse,
  cameraShake,
  easeInOutCubic,
  easeOutBack,
  easeOutExpo,
  getAspectLayout,
  mulberry32,
  range01,
  sceneAt,
  timeToFrame,
} from '../lib/promo/timeline.ts';
import { sampleCubic, samplePolyline, slicePolyline } from '../lib/promo/light-ribbon.ts';
import { dictFor, LANGS } from '../lib/i18n/index.ts';

test('promo timeline covers 21.20s at 60fps with 8 contiguous scenes and no gaps', () => {
  assert.equal(FPS, 60);
  assert.equal(MAIN_DURATION_SEC, 19.2);
  assert.equal(TOTAL_DURATION_SEC, 21.2);
  assert.equal(TOTAL_FRAMES, 1272);
  assert.equal(SCENES.length, 8);
  assert.equal(SCENES[0].start, 0);
  for (let i = 1; i < SCENES.length; i++) {
    assert.equal(SCENES[i].start, SCENES[i - 1].end, `gap between ${SCENES[i - 1].id} and ${SCENES[i].id}`);
  }
  assert.equal(SCENES[SCENES.length - 1].end, TOTAL_DURATION_SEC);
});

test('100 BPM beat grid aligns exactly with 7.20s drop beat (bar 3) and 16.50s pause', () => {
  assert.equal(BPM, 100);
  assert.ok(Math.abs(BEAT_SEC - 0.6) < 1e-9);
  assert.ok(Math.abs(BAR_SEC - 2.4) < 1e-9);
  assert.ok(Math.abs(KEY_CUES.dropBeat / BAR_SEC - 3) < 1e-9);
  assert.equal(beatPulse(7.19), 0);
  assert.ok(beatPulse(7.2) > 0.95);
  assert.equal(beatPulse(16.5), 0);
});

test('key impact timestamps trigger camera shake and sceneAt resolves boundaries', () => {
  assert.equal(sceneAt(0).id, 's1');
  assert.equal(sceneAt(2.4).id, 's2');
  assert.equal(sceneAt(6.03).id, 's3');
  assert.equal(sceneAt(7.2).id, 's4');
  assert.equal(sceneAt(12.0).id, 's5');
  assert.equal(sceneAt(14.8).id, 's6');
  assert.equal(sceneAt(16.8).id, 's7');
  assert.equal(sceneAt(20.5).id, 's8');
  assert.equal(timeToFrame(21.2), 1272);

  const slam = cameraShake(KEY_CUES.slamHit + 0.02);
  assert.ok(Math.hypot(slam.x, slam.y) > 5);
  assert.ok(slam.flash > 0.5);
  const calm = cameraShake(3.5);
  assert.equal(calm.x, 0);
  assert.equal(calm.y, 0);
});

test('dedicated 16:9 and 9:16 layouts have distinct non-cropped dimensions', () => {
  const wide = getAspectLayout('16:9');
  const tall = getAspectLayout('9:16');
  assert.equal(wide.width, 1920);
  assert.equal(wide.height, 1080);
  assert.equal(wide.isPortrait, false);
  assert.equal(tall.width, 1080);
  assert.equal(tall.height, 1920);
  assert.equal(tall.isPortrait, true);
  assert.notEqual(wide.phoneW, tall.phoneW);
});

test('easing, polyline slicing, PRNG determinism, and VO captions', () => {
  assert.equal(easeOutExpo(0), 0);
  assert.equal(easeOutExpo(1), 1);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.ok(easeOutBack(0.6) > 0.8);
  assert.equal(range01(5, 4, 6), 0.5);

  const curve = sampleCubic({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }, 10);
  const mid = samplePolyline(curve, 0.5);
  assert.ok(Math.abs(mid.x - 15) < 0.01);
  const sliced = slicePolyline(curve, 0.25, 0.75);
  assert.ok(sliced.length >= 2);
  assert.ok(Math.abs(sliced[0].x - 7.5) < 0.1);
  assert.ok(Math.abs(sliced[sliced.length - 1].x - 22.5) < 0.1);

  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  assert.equal(r1(), r2());
  assert.equal(activeVoKey(0.6), 'promo.vo.s1');
  assert.equal(activeVoKey(17.6), 'promo.vo.s7');
});

test('all four languages provide every promo dictionary key without missing entries', () => {
  const koKeys = Object.keys(dictFor('ko')).filter(k => k.startsWith('promo.'));
  assert.ok(koKeys.length >= 50);
  for (const l of LANGS) {
    const d = dictFor(l);
    for (const k of koKeys) {
      assert.ok(typeof d[k] === 'string' && d[k].length > 0, `${l} missing ${k}`);
    }
  }
});
