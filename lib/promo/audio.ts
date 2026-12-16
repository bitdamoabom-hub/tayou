// Procedural 100 BPM (1 bar = 2.40s) F-Major soundtrack + synced SFX synthesizer via Web Audio API.
// Zero external audio files required; supports starting from any timeline offset and MediaStream capture.

import { BEAT_SEC, KEY_CUES, TOTAL_DURATION_SEC } from './timeline.ts';

// Frequencies (Hz) in F Major
const NOTE = {
  Bb1: 58.27,
  C2: 65.41,
  D2: 73.42,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  Bb2: 116.54,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  Bb3: 233.08,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
  E6: 1318.51,
  A6: 1760.0,
} as const;

export class PromoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private activeNodes = new Set<AudioScheduledSourceNode>();
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.72;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      master.connect(comp);
      comp.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.limiter = comp;
      this.noiseBuf = this.buildNoiseBuffer(ctx);
    }
    return this.ctx;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 1337;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 1073741823.5) - 1;
    }
    return buf;
  }

  public getCaptureStream(): MediaStream | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.limiter) return null;
    if (!this.streamDest) {
      this.streamDest = ctx.createMediaStreamDestination();
      this.limiter.connect(this.streamDest);
    }
    return this.streamDest.stream;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.025);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public stopAll() {
    for (const node of this.activeNodes) {
      try {
        node.stop();
      } catch {
        // already stopped
      }
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes.clear();
  }

  public async playFrom(offsetSec: number): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;
    this.stopAll();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state !== 'running') return false;

    const baseWall = ctx.currentTime + 0.02;
    const at = (timelineSec: number) => baseWall + (timelineSec - offsetSec);

    // 1) Atmospheric F-Major Pads (Bars 0–2: 0.00–7.20s, Bars 3–6: 7.20–16.50s)
    const chords: readonly [number, number, readonly number[], number][] = [
      [0.15, 2.35, [NOTE.F3, NOTE.A3, NOTE.C4, NOTE.E4], 0.12],
      [2.4, 2.35, [NOTE.D3, NOTE.F3, NOTE.A3, NOTE.C4], 0.11],
      [4.8, 2.35, [NOTE.Bb2, NOTE.D3, NOTE.F3, NOTE.A3], 0.13],
      [7.2, 2.35, [NOTE.F3, NOTE.A3, NOTE.C4, NOTE.G4], 0.15],
      [9.6, 2.35, [NOTE.D3, NOTE.A3, NOTE.C4, NOTE.E4], 0.15],
      [12.0, 2.35, [NOTE.Bb2, NOTE.F3, NOTE.A3, NOTE.D4], 0.15],
      [14.4, 2.08, [NOTE.C3, NOTE.G3, NOTE.Bb3, NOTE.E4], 0.16],
    ];
    for (const [start, dur, notes, vol] of chords) {
      if (start + dur < offsetSec) continue;
      const wStart = Math.max(baseWall, at(start));
      const remDur = start + dur - Math.max(start, offsetSec);
      if (remDur > 0.05) this.schedulePad(ctx, wStart, remDur, notes, vol);
    }

    // 2) 100 BPM Drop Beat Section (7.20s → 16.50s)
    const bassRoots = [NOTE.F2, NOTE.D2, NOTE.Bb1, NOTE.C2];
    const arpNotes = [NOTE.F4, NOTE.A4, NOTE.C5, NOTE.D5, NOTE.F5, NOTE.C5, NOTE.A4, NOTE.G4];
    let step = 0;
    for (let bt = KEY_CUES.dropBeat; bt < KEY_CUES.musicPause - 0.02; bt += BEAT_SEC * 0.25) {
      if (bt >= offsetSec - 0.01) {
        const wt = at(bt);
        const sixteenth = step % 16;
        const barIdx = Math.floor((bt - KEY_CUES.dropBeat) / (BEAT_SEC * 4)) % bassRoots.length;

        // Kick on 1, 2, 3, 4 + energetic ghost on 14
        if (sixteenth % 4 === 0 || sixteenth === 14) {
          this.scheduleKick(ctx, wt, sixteenth % 4 === 0 ? 0.56 : 0.34);
        }
        // Crisp layered clap on beats 2 & 4
        if (sixteenth === 4 || sixteenth === 12) {
          this.scheduleClap(ctx, wt, 0.28);
        }
        // Swung 16th hi-hats
        if (sixteenth % 2 === 0 || sixteenth === 7 || sixteenth === 15) {
          this.scheduleHat(ctx, wt, sixteenth % 4 === 2 ? 0.12 : 0.065);
        }
        // Punchy F-major bassline
        if (sixteenth === 0 || sixteenth === 6 || sixteenth === 10) {
          this.scheduleBass(ctx, wt, bassRoots[barIdx], 0.32, 0.26);
        }
        // Shimmering electric pluck arp
        if (sixteenth % 2 === 0) {
          const note = arpNotes[(step / 2 + barIdx * 2) % arpNotes.length];
          this.schedulePluck(ctx, wt, note, 0.095);
        }
      }
      step++;
    }

    // 3) 16.50s Reverse Swell → 16.80s Hero Fmaj9 Chord + Sub-Bass Boom
    if (KEY_CUES.heroHit > offsetSec) {
      this.scheduleReverseSwell(ctx, Math.max(baseWall, at(KEY_CUES.musicPause)), at(KEY_CUES.heroHit));
    }
    if (KEY_CUES.heroHit >= offsetSec - 0.05) {
      const wt = Math.max(baseWall, at(KEY_CUES.heroHit));
      this.scheduleSubHit(ctx, wt, 58, 0.65, 1.35);
      this.schedulePad(ctx, wt, 3.6, [NOTE.F2, NOTE.C3, NOTE.F3, NOTE.A3, NOTE.C4, NOTE.E4, NOTE.G4], 0.22);
      this.scheduleBell(ctx, wt, NOTE.F5, 0.22, 2.2);
      this.scheduleBell(ctx, wt + 0.04, NOTE.C6, 0.14, 1.9);
    }

    // 4) Precision Synced SFX Cues
    if (KEY_CUES.slamHit >= offsetSec - 0.02) {
      const wt = at(KEY_CUES.slamHit);
      this.scheduleWhoosh(ctx, Math.max(baseWall, wt - 0.16), 0.18, 280, 1400, 0.24);
      this.scheduleSubHit(ctx, wt, 52, 0.68, 0.9);
      this.scheduleBell(ctx, wt + 0.02, NOTE.F4, 0.14, 0.8);
    }

    if (KEY_CUES.phoneEnter >= offsetSec) {
      this.scheduleWhoosh(ctx, at(KEY_CUES.phoneEnter - 0.25), 0.42, 220, 960, 0.18);
    }

    // Mechanical search typing ticks (2.70–3.90s)
    for (let i = 0; i < 10; i++) {
      const tt = KEY_CUES.typingStart + i * 0.115;
      if (tt >= offsetSec) this.scheduleTick(ctx, at(tt), 1600 + (i % 3) * 260, 0.11);
    }

    // 3D Card fan swoosh
    if (KEY_CUES.cardsFan >= offsetSec) {
      this.scheduleWhoosh(ctx, at(KEY_CUES.cardsFan), 0.36, 420, 1900, 0.18);
    }

    // One-Tap button click + bright confirmation chime at 6.03s
    if (KEY_CUES.oneTap >= offsetSec) {
      const wt = at(KEY_CUES.oneTap);
      this.scheduleTick(ctx, wt, 2100, 0.26);
      this.scheduleSubHit(ctx, wt, 90, 0.26, 0.18);
      this.scheduleBell(ctx, wt + 0.02, NOTE.A5, 0.18, 0.55);
      this.scheduleBell(ctx, wt + 0.11, NOTE.C6, 0.2, 0.7);
    }

    // Fly-through riser into 7.20s drop
    if (KEY_CUES.dropBeat >= offsetSec) {
      this.scheduleWhoosh(ctx, Math.max(baseWall, at(KEY_CUES.flyThrough)), 0.64, 240, 2600, 0.28);
      this.scheduleSubHit(ctx, at(KEY_CUES.dropBeat), 55, 0.62, 0.65);
    }

    // Pin lock sonar ping at 9.60s
    if (KEY_CUES.pinLock >= offsetSec) {
      const wt = at(KEY_CUES.pinLock);
      this.scheduleBell(ctx, wt, NOTE.F5, 0.18, 0.6);
      this.scheduleBell(ctx, wt + 0.09, NOTE.C6, 0.16, 0.75);
    }

    // Sign etch shimmer at 10.83s
    if (KEY_CUES.signEtch >= offsetSec) {
      this.scheduleWhoosh(ctx, at(KEY_CUES.signEtch), 0.55, 650, 2800, 0.16);
    }

    // Sign landing thud + authentic iOS lock-screen notification glass chime at 12.00s
    if (KEY_CUES.signLand >= offsetSec) {
      const wt = at(KEY_CUES.signLand);
      this.scheduleSubHit(ctx, wt, 64, 0.52, 0.35);
      this.scheduleBell(ctx, wt + 0.06, NOTE.E6, 0.16, 0.42);
      this.scheduleBell(ctx, wt + 0.16, NOTE.A6, 0.18, 0.7);
    }

    // S6 typography morph swoosh at 14.80s
    if (KEY_CUES.typoMorph >= offsetSec) {
      this.scheduleWhoosh(ctx, at(KEY_CUES.typoMorph), 0.42, 340, 1750, 0.2);
    }

    // Gentle end-card fade-out at 21.20s
    if (TOTAL_DURATION_SEC > offsetSec && this.masterGain) {
      const endWall = at(TOTAL_DURATION_SEC);
      this.masterGain.gain.cancelScheduledValues(baseWall);
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.72, baseWall);
      if (endWall > baseWall + 0.4 && !this.muted) {
        this.masterGain.gain.setValueAtTime(0.72, Math.max(baseWall, endWall - 0.65));
        this.masterGain.gain.linearRampToValueAtTime(0.001, endWall);
      }
    }

    return true;
  }

  private track(node: AudioScheduledSourceNode) {
    this.activeNodes.add(node);
    node.onended = () => this.activeNodes.delete(node);
  }

  private schedulePad(ctx: AudioContext, start: number, dur: number, freqs: readonly number[], vol: number) {
    if (!this.masterGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, start);
    filter.frequency.linearRampToValueAtTime(1650, start + dur * 0.45);
    filter.frequency.linearRampToValueAtTime(780, start + dur);

    const g = ctx.createGain();
    const atk = Math.min(0.28, dur * 0.3);
    const rel = Math.min(0.45, dur * 0.4);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol / Math.sqrt(freqs.length), start + atk);
    g.gain.setValueAtTime(vol / Math.sqrt(freqs.length), Math.max(start + atk, start + dur - rel));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    filter.connect(g);
    g.connect(this.masterGain);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);
      osc.connect(filter);
      this.track(osc);
      osc.start(start);
      osc.stop(start + dur + 0.04);
    }
  }

  private scheduleKick(ctx: AudioContext, start: number, vol: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, start);
    osc.frequency.exponentialRampToValueAtTime(42, start + 0.11);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + 0.26);
  }

  private scheduleClap(ctx: AudioContext, start: number, vol: number) {
    if (!this.masterGain || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    this.track(src);
    src.start(start);
    src.stop(start + 0.16);
  }

  private scheduleHat(ctx: AudioContext, start: number, vol: number) {
    if (!this.masterGain || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.045);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    this.track(src);
    src.start(start);
    src.stop(start + 0.06);
  }

  private scheduleBass(ctx: AudioContext, start: number, freq: number, dur: number, vol: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, start);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, start);
    lp.frequency.exponentialRampToValueAtTime(160, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  private schedulePluck(ctx: AudioContext, start: number, freq: number, vol: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, start + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + 0.24);
  }

  private scheduleSubHit(ctx: AudioContext, start: number, freq: number, vol: number, dur: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.9, start);
    osc.frequency.exponentialRampToValueAtTime(freq, start + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private scheduleWhoosh(ctx: AudioContext, start: number, dur: number, f0: number, f1: number, vol: number) {
    if (!this.masterGain || !this.noiseBuf || dur <= 0.02) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.8;
    bp.frequency.setValueAtTime(f0, start);
    bp.frequency.exponentialRampToValueAtTime(f1, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(vol, start + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    this.track(src);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  private scheduleReverseSwell(ctx: AudioContext, start: number, end: number) {
    const dur = end - start;
    if (!this.masterGain || !this.noiseBuf || dur <= 0.03) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.4;
    bp.frequency.setValueAtTime(260, start);
    bp.frequency.exponentialRampToValueAtTime(3200, end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.002, start);
    g.gain.exponentialRampToValueAtTime(0.38, end - 0.01);
    g.gain.linearRampToValueAtTime(0.0001, end + 0.015);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    this.track(src);
    src.start(start);
    src.stop(end + 0.03);
  }

  private scheduleTick(ctx: AudioContext, start: number, freq: number, vol: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.42, start + 0.025);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.035);
    osc.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + 0.045);
  }

  private scheduleBell(ctx: AudioContext, start: number, freq: number, vol: number, dur: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0006, start + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    this.track(osc);
    osc.start(start);
    osc.stop(start + dur + 0.04);
  }

  public dispose() {
    this.stopAll();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.limiter = null;
      this.streamDest = null;
    }
  }
}
