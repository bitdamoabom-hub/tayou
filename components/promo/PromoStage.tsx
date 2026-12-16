'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Captions,
  Download,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { LANGS, LANG_NAMES, type Lang } from '@/lib/i18n/index.ts';
import {
  FPS,
  SCENES,
  TOTAL_DURATION_SEC,
  TOTAL_FRAMES,
  getAspectLayout,
  sceneAt,
  timeToFrame,
  type AspectRatio,
} from '@/lib/promo/timeline.ts';
import { renderPromoFrame } from '@/lib/promo/renderer.ts';
import { PromoAudioEngine } from '@/lib/promo/audio.ts';
import styles from './promo.module.css';

export default function PromoStage() {
  const tr = useT();
  const lang = useLang();
  const router = useRouter();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<PromoAudioEngine | null>(null);
  const rafRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);
  const timeRef = useRef<number>(0);
  const lastWallRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [aspect, setAspect] = useState<AspectRatio>('16:9');
  const [playing, setPlaying] = useState<boolean>(true);
  const [time, setTime] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(false);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);

  // Pick portrait 9:16 automatically on narrow portrait phones (unless ?capture=1 overrides)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const forced = params.get('aspect');
    if (forced === '16:9' || forced === '9:16') {
      setAspect(forced);
    } else if (window.innerHeight > window.innerWidth * 1.15) {
      setAspect('9:16');
    }
    if (params.get('capture') === '1') {
      playingRef.current = false;
      setPlaying(false);
    }
  }, []);

  // Initialize audio engine once
  useEffect(() => {
    const engine = new PromoAudioEngine();
    audioRef.current = engine;
    return () => {
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  // Sync mute state
  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Draw a specific frame synchronously onto the logical 1920x1080 or 1080x1920 canvas
  const drawAt = useCallback(
    (tSec: number, curAspect: AspectRatio, captions: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const layout = getAspectLayout(curAspect);
      if (canvas.width !== layout.width || canvas.height !== layout.height) {
        canvas.width = layout.width;
        canvas.height = layout.height;
      }
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      renderPromoFrame(ctx, {
        t: tSec,
        aspect: curAspect,
        tr: k => tr(k as Parameters<typeof tr>[0]),
        showCaptions: captions,
      });
    },
    [tr],
  );

  // Start / restart procedural 100 BPM soundtrack from timestamp t
  const startAudioFrom = useCallback(async (tSec: number) => {
    const engine = audioRef.current;
    if (!engine) return false;
    const ok = await engine.playFrom(tSec);
    if (ok) setAudioUnlocked(true);
    return ok;
  }, []);

  // Expose deterministic frame renderer for headless 60fps MP4 capture (?capture=1)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const w = window as unknown as {
      __promoRenderFrame?: (tSec: number, asp: AspectRatio, captions?: boolean) => string;
      __promoReady?: boolean;
    };
    w.__promoRenderFrame = (tSec: number, asp: AspectRatio, captions = true) => {
      playingRef.current = false;
      drawAt(tSec, asp, captions);
      return canvasRef.current ? canvasRef.current.toDataURL('image/jpeg', 0.96) : '';
    };
    w.__promoReady = true;
    return () => {
      delete w.__promoRenderFrame;
      delete w.__promoReady;
    };
  }, [drawAt]);

  // Main 60fps animation loop
  useEffect(() => {
    let active = true;
    lastWallRef.current = performance.now();

    const tick = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, Math.max(0, (now - lastWallRef.current) / 1000));
      lastWallRef.current = now;

      if (playingRef.current) {
        let next = timeRef.current + dt;
        if (next >= TOTAL_DURATION_SEC) {
          // Stop recorder cleanly if we were exporting
          if (recorderRef.current && recorderRef.current.state === 'recording') {
            recorderRef.current.stop();
            recorderRef.current = null;
            next = TOTAL_DURATION_SEC;
            playingRef.current = false;
            setPlaying(false);
            audioRef.current?.stopAll();
          } else {
            // Loop smoothly from 0.00s
            next = 0;
            if (audioUnlocked) {
              void startAudioFrom(0);
            }
          }
        }
        timeRef.current = next;
        setTime(next);
      }

      drawAt(timeRef.current, aspect, showCaptions);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [aspect, showCaptions, drawAt, audioUnlocked, startAudioFrom]);

  const seekTo = useCallback(
    (nextTime: number) => {
      const clamped = Math.max(0, Math.min(TOTAL_DURATION_SEC, nextTime));
      timeRef.current = clamped;
      setTime(clamped);
      drawAt(clamped, aspect, showCaptions);
      if (playingRef.current && audioUnlocked) {
        void startAudioFrom(clamped);
      }
    },
    [aspect, showCaptions, drawAt, audioUnlocked, startAudioFrom],
  );

  const togglePlay = useCallback(async () => {
    if (exporting) return;
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      audioRef.current?.stopAll();
    } else {
      if (timeRef.current >= TOTAL_DURATION_SEC - 0.05) {
        timeRef.current = 0;
        setTime(0);
      }
      playingRef.current = true;
      setPlaying(true);
      lastWallRef.current = performance.now();
      await startAudioFrom(timeRef.current);
    }
  }, [exporting, startAudioFrom]);

  const replay = useCallback(async () => {
    if (exporting) return;
    timeRef.current = 0;
    setTime(0);
    playingRef.current = true;
    setPlaying(true);
    lastWallRef.current = performance.now();
    await startAudioFrom(0);
  }, [exporting, startAudioFrom]);

  const toggleSound = useCallback(async () => {
    if (!audioUnlocked) {
      setMuted(false);
      audioRef.current?.setMuted(false);
      await startAudioFrom(timeRef.current);
      return;
    }
    setMuted(prev => !prev);
  }, [audioUnlocked, startAudioFrom]);

  // Keyboard shortcuts: Space (play/pause), R (replay), ArrowLeft/Right (frame-step when paused)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void replay();
      } else if (e.code === 'ArrowRight' && !playingRef.current) {
        e.preventDefault();
        seekTo(timeRef.current + 1 / FPS);
      } else if (e.code === 'ArrowLeft' && !playingRef.current) {
        e.preventDefault();
        seekTo(timeRef.current - 1 / FPS);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, replay, seekTo]);

  // Export 60fps WebM video (canvas + WebAudio 100 BPM synth & SFX) right from the browser!
  const exportVideo = useCallback(async () => {
    const canvas = canvasRef.current;
    const engine = audioRef.current;
    if (!canvas || !engine || exporting || typeof MediaRecorder === 'undefined') return;

    setExporting(true);
    setMuted(false);
    engine.setMuted(false);

    const videoStream = canvas.captureStream(FPS);
    const audioStream = engine.getCaptureStream();
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (audioStream) tracks.push(...audioStream.getAudioTracks());
    const combined = new MediaStream(tracks);

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) ?? '';

    try {
      const chunks: BlobPart[] = [];
      const rec = new MediaRecorder(combined, mimeType ? { mimeType, videoBitsPerSecond: 10_000_000 } : undefined);
      recorderRef.current = rec;

      rec.ondataavailable = ev => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tayou-promo-${aspect.replace(':', 'x')}-${lang}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setExporting(false);
      };

      timeRef.current = 0;
      setTime(0);
      playingRef.current = true;
      setPlaying(true);
      lastWallRef.current = performance.now();
      await startAudioFrom(0);
      rec.start(100);
    } catch {
      recorderRef.current = null;
      setExporting(false);
    }
  }, [aspect, exporting, lang, startAudioFrom]);

  const switchLang = (next: Lang) => {
    router.push(next === 'ko' ? '/promo' : `/${next}/promo`);
  };

  const curScene = sceneAt(time);
  const frameNum = timeToFrame(time);
  const layout = getAspectLayout(aspect);

  return (
    <div className={styles.stage} data-promo-aspect={aspect}>
      <header className={styles.topBar}>
        <div className={styles.brandGroup}>
          <span className={styles.brandMark}>
            ta<em>you</em>
          </span>
          <span className={styles.specPill}>
            {layout.width}×{layout.height} · 60fps · 100 BPM
          </span>
        </div>

        <div className={styles.topActions}>
          <div className={styles.aspectToggle} role="group" aria-label="Aspect ratio">
            <button
              type="button"
              className={`${styles.aspectBtn} ${aspect === '16:9' ? styles.aspectBtnActive : ''}`}
              onClick={() => setAspect('16:9')}
              disabled={exporting}
            >
              16:9
            </button>
            <button
              type="button"
              className={`${styles.aspectBtn} ${aspect === '9:16' ? styles.aspectBtnActive : ''}`}
              onClick={() => setAspect('9:16')}
              disabled={exporting}
            >
              9:16
            </button>
          </div>

          <div className={styles.langGroup} role="group" aria-label="Language">
            {LANGS.map(l => (
              <button
                key={l}
                type="button"
                className={`${styles.langBtn} ${lang === l ? styles.langBtnActive : ''}`}
                onClick={() => switchLang(l)}
                disabled={exporting}
              >
                {l === 'ko' ? LANG_NAMES.ko : l.toUpperCase()}
              </button>
            ))}
          </div>

          <Link href={lang === 'ko' ? '/' : `/${lang}`} className={styles.openAppBtn}>
            {tr('promo.hud.openApp')}
            <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      <div className={styles.viewport}>
        <div
          className={`${styles.canvasShell} ${
            aspect === '16:9' ? styles.canvasShellWide : styles.canvasShellTall
          }`}
        >
          <canvas
            ref={canvasRef}
            width={layout.width}
            height={layout.height}
            className={styles.canvas}
            onClick={() => {
              if (!audioUnlocked && playingRef.current) {
                void toggleSound();
              } else {
                void togglePlay();
              }
            }}
          />

          {exporting && (
            <div className={styles.recBadge}>
              <span className={styles.recDot} />
              REC · {time.toFixed(2)}s / {TOTAL_DURATION_SEC.toFixed(2)}s
            </div>
          )}

          {!audioUnlocked && !exporting && (
            <button type="button" className={styles.soundHint} onClick={() => void toggleSound()}>
              <Volume2 size={14} />
              {tr('promo.hud.tapSound')}
            </button>
          )}
        </div>
      </div>

      <footer className={styles.hud}>
        <div className={styles.sceneStrip}>
          {SCENES.map(s => (
            <button
              key={s.id}
              type="button"
              className={`${styles.sceneChip} ${curScene.id === s.id ? styles.sceneChipActive : ''}`}
              onClick={() => seekTo(s.start)}
              disabled={exporting}
            >
              {tr(`promo.scene.${s.id}` as Parameters<typeof tr>[0])}
            </button>
          ))}
        </div>

        <div className={styles.scrubberWrap}>
          <input
            type="range"
            min={0}
            max={TOTAL_DURATION_SEC}
            step={1 / FPS}
            value={time}
            onChange={e => seekTo(Number(e.target.value))}
            className={styles.scrubber}
            disabled={exporting}
            aria-label="Timeline"
          />
          <span className={styles.timecode}>
            {time.toFixed(2)}s / {TOTAL_DURATION_SEC.toFixed(2)}s · F {String(frameNum).padStart(4, '0')}/{TOTAL_FRAMES}
          </span>
        </div>

        <div className={styles.controlsRow}>
          <div className={styles.controlGroup}>
            <button
              type="button"
              className={`${styles.ctrlBtn} ${styles.ctrlBtnPrimary}`}
              onClick={() => void togglePlay()}
              disabled={exporting}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              {playing ? tr('promo.hud.pause') : tr('promo.hud.play')}
            </button>

            <button
              type="button"
              className={styles.ctrlBtn}
              onClick={() => void replay()}
              disabled={exporting}
            >
              <RotateCcw size={14} />
              {tr('promo.hud.replay')}
            </button>

            <button
              type="button"
              className={`${styles.ctrlBtn} ${audioUnlocked && !muted ? styles.ctrlBtnActive : ''}`}
              onClick={() => void toggleSound()}
              disabled={exporting}
            >
              {audioUnlocked && !muted ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {audioUnlocked && !muted ? tr('promo.hud.soundOn') : tr('promo.hud.soundOff')}
            </button>

            <button
              type="button"
              className={`${styles.ctrlBtn} ${showCaptions ? styles.ctrlBtnActive : ''}`}
              onClick={() => setShowCaptions(v => !v)}
              disabled={exporting}
            >
              <Captions size={14} />
              {tr('promo.hud.captions')}
            </button>
          </div>

          <div className={styles.controlGroup}>
            <button
              type="button"
              className={styles.ctrlBtn}
              onClick={() => void exportVideo()}
              disabled={exporting}
            >
              <Download size={14} />
              {exporting ? tr('promo.hud.exporting') : tr('promo.hud.export')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
