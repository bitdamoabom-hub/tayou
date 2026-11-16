// Generates res/raw/tayou_chime.wav: an original two-note chime (no third-party audio), 16-bit mono 44.1 kHz.
// Run: node scripts/make-chime.mjs  — replace the file with a designed sound later (then bump the channel id, see lib/native-push.ts).
import { writeFileSync } from 'node:fs';
const rate = 44100, notes = [[1318.5, 0, 0.55], [1760, 0.18, 1.4]]; // E6 then A6: [Hz, start s, length s]
const len = Math.ceil(rate * 1.6), pcm = new Int16Array(len);
for (const [f, start, dur] of notes)
  for (let i = 0; i < dur * rate; i++) {
    const t = i / rate, j = Math.floor(start * rate) + i;
    if (j >= len) break;
    const env = Math.min(1, t / 0.005) * Math.exp(-t * 4.5);
    pcm[j] = Math.max(-32767, Math.min(32767, pcm[j] + 0.35 * 32767 * env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t))));
  }
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + len * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(len * 2, 40);
writeFileSync(new URL('../android/app/src/main/res/raw/tayou_chime.wav', import.meta.url), Buffer.concat([h, Buffer.from(pcm.buffer)]));
