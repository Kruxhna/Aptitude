#!/usr/bin/env node
/**
 * generate-audio-sfx.mjs
 *
 * Deterministically synthesizes the 10 UI sound effects used by the client and
 * encodes them to 44.1 kHz / mono / 128 kbps CBR MP3 files in
 * `client/assets/audio/`.
 *
 * Requirements: Node.js 18+ and `ffmpeg` / `ffprobe` on PATH (libmp3lame).
 *
 * Usage (from `client/`):
 *   node ./scripts/generate-audio-sfx.mjs
 *   npm run generate:audio
 *
 * All waveforms are original and generated from math/noise — CC0 / royalty-free.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.resolve(__dirname, '../assets/audio');

const SAMPLE_RATE = 44100;
const PEAK_CEILING_DB = -1.5; // leaves headroom below 0 dBFS; limiter limit 0.89 ≈ -1 dBFS
const MIN_BYTES = 1024;
const MAX_BYTES = 100 * 1024;
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

// ─── DSP helpers ─────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const dbToGain = (db) => 10 ** (db / 20);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createBuffer(durationSec) {
  return new Float64Array(Math.round(durationSec * SAMPLE_RATE));
}

/**
 * Add a tone (or pitch sweep) with additive harmonics and an attack/decay/release
 * envelope. Frequency sweeps use an exponential curve by default.
 */
function addTone(buffer, opts) {
  const {
    start = 0,
    duration,
    freq,
    freqEnd = freq,
    gain = 1,
    attack = 0.004,
    decay = null,
    release = 0.01,
    harmonics = [],
    vibrato = null,
    phase = 0,
  } = opts;

  const startIndex = Math.round(start * SAMPLE_RATE);
  const count = Math.min(buffer.length - startIndex, Math.round(duration * SAMPLE_RATE));
  if (count <= 0) return;

  const freqRatio = freqEnd / freq;
  let phaseAcc = phase;

  for (let i = 0; i < count; i++) {
    const t = i / SAMPLE_RATE;
    const progress = count > 1 ? i / (count - 1) : 0;

    let f = freq * freqRatio ** progress;
    if (vibrato) {
      f *= 1 + vibrato.depth * Math.sin(TAU * vibrato.rate * t);
    }
    phaseAcc += (TAU * f) / SAMPLE_RATE;

    const attackEnv = Math.min(1, t / Math.max(attack, 1e-5));
    const releaseEnv = Math.min(1, (duration - t) / Math.max(release, 1e-5));
    let env = attackEnv * releaseEnv;
    if (decay) env *= Math.exp(-t / decay);

    let sample = Math.sin(phaseAcc) * gain;
    for (const harmonic of harmonics) {
      sample +=
        Math.sin(phaseAcc * harmonic.ratio + (harmonic.phase ?? 0)) *
        gain *
        harmonic.gain;
    }

    buffer[startIndex + i] += sample * env;
  }
}

/**
 * Add a deterministic filtered-noise burst (used for tactile clicks / ticks).
 */
function addNoiseBurst(buffer, opts) {
  const {
    start = 0,
    duration,
    gain = 0.5,
    decay = 0.01,
    attack = 0.001,
    seed = 1,
    highpassHz = 1200,
    lowpassHz = null,
  } = opts;

  const startIndex = Math.round(start * SAMPLE_RATE);
  const count = Math.min(buffer.length - startIndex, Math.round(duration * SAMPLE_RATE));
  if (count <= 0) return;

  const rand = mulberry32(seed);
  const hpAlpha = 1 - Math.exp((-TAU * highpassHz) / SAMPLE_RATE);
  const lpAlpha = lowpassHz ? 1 - Math.exp((-TAU * lowpassHz) / SAMPLE_RATE) : null;

  let lowState = 0;
  let lpState = 0;

  for (let i = 0; i < count; i++) {
    const t = i / SAMPLE_RATE;
    const white = rand() * 2 - 1;

    // One-pole low-pass, then subtract from the source for a high-pass.
    lowState += hpAlpha * (white - lowState);
    let filtered = white - lowState;

    if (lpAlpha !== null) {
      lpState += lpAlpha * (filtered - lpState);
      filtered = lpState;
    }

    const attackEnv = Math.min(1, t / Math.max(attack, 1e-5));
    const env = attackEnv * Math.exp(-t / decay);
    buffer[startIndex + i] += filtered * env * gain;
  }
}

/**
 * Apply short linear fade ramps at both ends to prevent click artifacts.
 * The fade-in is intentionally short so the transient still feels immediate.
 */
function applyEdgeFades(buffer, fadeInMs = 5, fadeOutMs = 10) {
  const fadeInSamples = Math.min(buffer.length, Math.round((fadeInMs / 1000) * SAMPLE_RATE));
  const fadeOutSamples = Math.min(buffer.length, Math.round((fadeOutMs / 1000) * SAMPLE_RATE));

  for (let i = 0; i < fadeInSamples; i++) {
    buffer[i] *= i / fadeInSamples;
  }
  for (let i = 0; i < fadeOutSamples; i++) {
    buffer[buffer.length - 1 - i] *= i / fadeOutSamples;
  }
}

/** Peak-normalize to a target dBFS ceiling (relative gain included by caller). */
function normalizePeak(buffer, targetDb) {
  let peak = 0;
  for (let i = 0; i < buffer.length; i++) {
    const abs = Math.abs(buffer[i]);
    if (abs > peak) peak = abs;
  }
  if (peak === 0) return;
  const scale = dbToGain(targetDb) / peak;
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] *= scale;
  }
}

/** Encode a mono Float64 buffer as a 16-bit PCM WAV file. */
function writeWav(filePath, buffer) {
  const dataSize = buffer.length * 2;
  const wav = Buffer.alloc(44 + dataSize);

  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16); // PCM chunk size
  wav.writeUInt16LE(1, 20); // PCM format
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  wav.writeUInt16LE(2, 32); // block align
  wav.writeUInt16LE(16, 34); // bits per sample
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < buffer.length; i++) {
    const sample = clamp(buffer[i], -1, 1);
    wav.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  fs.writeFileSync(filePath, wav);
}

// ─── Sound definitions ───────────────────────────────────────────────────────
// `relativeDb` shapes the perceived loudness balance between cues. Subtle UI
// cues sit ~6 dB below the prominent celebration cues.

const CUES = [
  {
    file: 'button-tap.mp3',
    minDuration: 0.05,
    maxDuration: 0.08,
    relativeDb: -6,
    fadeInMs: 5,
    fadeOutMs: 6,
    render() {
      const buffer = createBuffer(0.072);
      // Soft bubble/wood click: quick downward pitch pop + high-passed noise.
      addTone(buffer, {
        duration: 0.06,
        freq: 1050,
        freqEnd: 520,
        gain: 0.65,
        attack: 0.002,
        decay: 0.018,
        release: 0.008,
        harmonics: [{ ratio: 2, gain: 0.12 }],
      });
      addNoiseBurst(buffer, {
        duration: 0.022,
        gain: 0.32,
        decay: 0.006,
        seed: 101,
        highpassHz: 1400,
        lowpassHz: 6000,
      });
      return buffer;
    },
  },
  {
    file: 'timer-tick.mp3',
    minDuration: 0.06,
    maxDuration: 0.1,
    relativeDb: -6,
    fadeInMs: 5,
    fadeOutMs: 6,
    render() {
      const buffer = createBuffer(0.09);
      // Muted mechanical metronome tick: short pitched pulse + tiny noise click.
      addTone(buffer, {
        duration: 0.07,
        freq: 1450,
        gain: 0.42,
        attack: 0.001,
        decay: 0.012,
        release: 0.006,
        harmonics: [
          { ratio: 1.5, gain: 0.16 },
          { ratio: 2, gain: 0.08 },
        ],
      });
      addNoiseBurst(buffer, {
        duration: 0.014,
        gain: 0.3,
        decay: 0.0035,
        seed: 202,
        highpassHz: 1800,
        lowpassHz: 7000,
      });
      return buffer;
    },
  },
  {
    file: 'pop-correct.mp3',
    minDuration: 0.18,
    maxDuration: 0.3,
    relativeDb: 0,
    fadeInMs: 5,
    fadeOutMs: 10,
    render() {
      const buffer = createBuffer(0.26);
      // Bright upward two-note major pop: C5 → E5 with warm sine + soft harmonics.
      addTone(buffer, {
        duration: 0.16,
        freq: 523.25,
        gain: 0.72,
        attack: 0.004,
        decay: 0.07,
        release: 0.012,
        harmonics: [
          { ratio: 2, gain: 0.24 },
          { ratio: 3, gain: 0.08 },
        ],
      });
      addTone(buffer, {
        start: 0.105,
        duration: 0.155,
        freq: 659.25,
        gain: 0.88,
        attack: 0.004,
        decay: 0.085,
        release: 0.012,
        harmonics: [
          { ratio: 2, gain: 0.27 },
          { ratio: 3, gain: 0.1 },
        ],
      });
      return buffer;
    },
  },
  {
    file: 'descending-wrong.mp3',
    minDuration: 0.25,
    maxDuration: 0.38,
    relativeDb: -1,
    fadeInMs: 5,
    fadeOutMs: 12,
    render() {
      const buffer = createBuffer(0.34);
      // Gentle downward minor nudge: E4 → C#4 with a soft low thud.
      addTone(buffer, {
        duration: 0.19,
        freq: 329.63,
        gain: 0.72,
        attack: 0.006,
        decay: 0.11,
        release: 0.015,
        harmonics: [
          { ratio: 2, gain: 0.16 },
          { ratio: 3, gain: 0.04 },
        ],
      });
      addTone(buffer, {
        start: 0.15,
        duration: 0.19,
        freq: 277.18,
        gain: 0.84,
        attack: 0.006,
        decay: 0.12,
        release: 0.015,
        harmonics: [
          { ratio: 2, gain: 0.14 },
          { ratio: 3, gain: 0.03 },
        ],
      });
      addTone(buffer, {
        start: 0.15,
        duration: 0.1,
        freq: 92,
        gain: 0.3,
        attack: 0.008,
        decay: 0.045,
        release: 0.02,
      });
      return buffer;
    },
  },
  {
    file: 'mascot-jump.mp3',
    minDuration: 0.18,
    maxDuration: 0.28,
    relativeDb: -2,
    fadeInMs: 5,
    fadeOutMs: 10,
    render() {
      const buffer = createBuffer(0.24);
      // Playful upward pitch-bend "boing/whoop" with a light wobble.
      addTone(buffer, {
        duration: 0.225,
        freq: 250,
        freqEnd: 900,
        gain: 0.8,
        attack: 0.008,
        decay: 0.16,
        release: 0.012,
        vibrato: { rate: 18, depth: 0.012 },
        harmonics: [
          { ratio: 2, gain: 0.2 },
          { ratio: 3, gain: 0.05 },
        ],
      });
      return buffer;
    },
  },
  {
    file: 'xp-earn.mp3',
    minDuration: 0.22,
    maxDuration: 0.35,
    relativeDb: -1,
    fadeInMs: 5,
    fadeOutMs: 10,
    render() {
      const buffer = createBuffer(0.3);
      // Quick ascending coin/marimba chime with bell-like partials.
      const notes = [
        { start: 0, freq: 987.77, gain: 0.68 },
        { start: 0.06, freq: 1318.51, gain: 0.74 },
        { start: 0.12, freq: 1975.53, gain: 0.82 },
      ];
      for (const note of notes) {
        addTone(buffer, {
          start: note.start,
          duration: 0.17,
          freq: note.freq,
          gain: note.gain,
          attack: 0.003,
          decay: 0.065,
          release: 0.01,
          harmonics: [
            { ratio: 2, gain: 0.22 },
            { ratio: 2.76, gain: 0.1 },
            { ratio: 3, gain: 0.06 },
          ],
        });
      }
      return buffer;
    },
  },
  {
    file: 'streak-chime.mp3',
    minDuration: 0.4,
    maxDuration: 0.65,
    relativeDb: 0,
    fadeInMs: 5,
    fadeOutMs: 12,
    render() {
      const buffer = createBuffer(0.58);
      // Warm ascending major triad: C5 → E5 → G5 with gentle bell decay.
      const notes = [
        { start: 0, freq: 523.25, gain: 0.68 },
        { start: 0.09, freq: 659.25, gain: 0.74 },
        { start: 0.18, freq: 783.99, gain: 0.85 },
      ];
      for (const note of notes) {
        addTone(buffer, {
          start: note.start,
          duration: 0.4,
          freq: note.freq,
          gain: note.gain,
          attack: 0.005,
          decay: 0.16,
          release: 0.02,
          harmonics: [
            { ratio: 2, gain: 0.28 },
            { ratio: 3, gain: 0.11 },
            { ratio: 4, gain: 0.04 },
          ],
        });
      }
      return buffer;
    },
  },
  {
    file: 'sprint-start.mp3',
    minDuration: 0.35,
    maxDuration: 0.55,
    relativeDb: 0,
    fadeInMs: 5,
    fadeOutMs: 12,
    render() {
      const buffer = createBuffer(0.48);
      // Energetic two-step ready-go cue: single pickup note then bright chord.
      addTone(buffer, {
        duration: 0.16,
        freq: 392,
        gain: 0.62,
        attack: 0.005,
        decay: 0.09,
        release: 0.012,
        harmonics: [
          { ratio: 2, gain: 0.34 },
          { ratio: 3, gain: 0.2 },
          { ratio: 4, gain: 0.1 },
        ],
      });
      const chordStart = 0.14;
      const chord = [
        { freq: 523.25, gain: 0.5 },
        { freq: 659.25, gain: 0.48 },
        { freq: 783.99, gain: 0.55 },
      ];
      for (const note of chord) {
        addTone(buffer, {
          start: chordStart,
          duration: 0.33,
          freq: note.freq,
          gain: note.gain,
          attack: 0.006,
          decay: 0.14,
          release: 0.018,
          harmonics: [
            { ratio: 2, gain: 0.28 },
            { ratio: 3, gain: 0.13 },
          ],
        });
      }
      return buffer;
    },
  },
  {
    file: 'sprint-end.mp3',
    minDuration: 0.6,
    maxDuration: 0.9,
    relativeDb: 0,
    fadeInMs: 5,
    fadeOutMs: 15,
    render() {
      const buffer = createBuffer(0.78);
      // Resolved completion flourish: quick arpeggio settling into a warm chord.
      const notes = [
        { start: 0, freq: 523.25, gain: 0.52 },
        { start: 0.07, freq: 659.25, gain: 0.54 },
        { start: 0.14, freq: 783.99, gain: 0.58 },
        { start: 0.21, freq: 1046.5, gain: 0.64 },
      ];
      for (const note of notes) {
        addTone(buffer, {
          start: note.start,
          duration: 0.55,
          freq: note.freq,
          gain: note.gain,
          attack: 0.005,
          decay: 0.21,
          release: 0.03,
          harmonics: [
            { ratio: 2, gain: 0.26 },
            { ratio: 3, gain: 0.1 },
          ],
        });
      }
      // Warm low-mid support for the resolved C major feel.
      for (const note of [
        { freq: 261.63, gain: 0.32 },
        { freq: 329.63, gain: 0.28 },
        { freq: 392, gain: 0.28 },
      ]) {
        addTone(buffer, {
          start: 0.21,
          duration: 0.56,
          freq: note.freq,
          gain: note.gain,
          attack: 0.012,
          decay: 0.24,
          release: 0.035,
          harmonics: [{ ratio: 2, gain: 0.18 }],
        });
      }
      return buffer;
    },
  },
  {
    file: 'level-up.mp3',
    minDuration: 0.9,
    maxDuration: 1.4,
    relativeDb: 0,
    fadeInMs: 5,
    fadeOutMs: 15,
    render() {
      const buffer = createBuffer(1.2);
      // Celebratory 4-note ascending fanfare arpeggio (C5 → E5 → G5 → C6)
      // with a held chord and shimmering upper partials.
      const arpeggio = [
        { start: 0, freq: 523.25, gain: 0.58 },
        { start: 0.12, freq: 659.25, gain: 0.64 },
        { start: 0.24, freq: 783.99, gain: 0.7 },
        { start: 0.38, freq: 1046.5, gain: 0.84 },
      ];
      for (const note of arpeggio) {
        addTone(buffer, {
          start: note.start,
          duration: note.start >= 0.38 ? 0.78 : 0.62,
          freq: note.freq,
          gain: note.gain,
          attack: 0.005,
          decay: note.start >= 0.38 ? 0.27 : 0.19,
          release: 0.04,
          harmonics: [
            { ratio: 2, gain: 0.3 },
            { ratio: 3, gain: 0.14 },
            { ratio: 4, gain: 0.06 },
          ],
        });
      }
      // Shimmer tail on the final note.
      addTone(buffer, {
        start: 0.38,
        duration: 0.78,
        freq: 2093,
        gain: 0.16,
        attack: 0.02,
        decay: 0.32,
        release: 0.05,
        vibrato: { rate: 5.5, depth: 0.004 },
      });
      addTone(buffer, {
        start: 0.46,
        duration: 0.7,
        freq: 2637.02,
        gain: 0.1,
        attack: 0.025,
        decay: 0.28,
        release: 0.05,
      });
      // Warm sustained chord beneath the fanfare.
      for (const note of [
        { freq: 261.63, gain: 0.32 },
        { freq: 329.63, gain: 0.28 },
        { freq: 392, gain: 0.28 },
      ]) {
        addTone(buffer, {
          start: 0.38,
          duration: 0.78,
          freq: note.freq,
          gain: note.gain,
          attack: 0.012,
          decay: 0.3,
          release: 0.05,
          harmonics: [{ ratio: 2, gain: 0.18 }],
        });
      }
      return buffer;
    },
  },
];

// ─── Encoding pipeline ───────────────────────────────────────────────────────

function assertTool(command, args, label) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    console.error(`[audio-sfx] ${label} is unavailable: ${reason}`);
    process.exit(1);
  }
}

function encodeMp3(wavPath, mp3Path) {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    wavPath,
    '-af',
    'silenceremove=start_periods=1:start_threshold=-55dB:detection=peak,alimiter=limit=0.89:level=disabled:latency=1',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    '1',
    '-b:a',
    '128k',
    '-codec:a',
    'libmp3lame',
    mp3Path,
  ];

  const result = spawnSync(FFMPEG, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`ffmpeg failed for ${path.basename(mp3Path)}: ${reason}`);
  }
}

function probeDuration(filePath) {
  const result = spawnSync(
    FFPROBE,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    { encoding: 'utf8' }
  );
  if (result.error || result.status !== 0) {
    const reason = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`ffprobe failed for ${path.basename(filePath)}: ${reason}`);
  }
  const duration = Number.parseFloat(result.stdout.trim());
  if (!Number.isFinite(duration)) {
    throw new Error(`ffprobe returned no duration for ${path.basename(filePath)}`);
  }
  return duration;
}

function hasValidMp3Header(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    const isId3 = header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
    const isFrameSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    return isId3 || isFrameSync;
  } finally {
    fs.closeSync(fd);
  }
}

function main() {
  assertTool(FFMPEG, ['-version'], 'ffmpeg');
  assertTool(FFPROBE, ['-version'], 'ffprobe');

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-audio-sfx-'));

  const rows = [];
  const failures = [];

  try {
    for (const cue of CUES) {
      const buffer = cue.render();
      applyEdgeFades(buffer, cue.fadeInMs, cue.fadeOutMs);
      normalizePeak(buffer, PEAK_CEILING_DB + cue.relativeDb);

      const wavPath = path.join(tempDir, cue.file.replace(/\.mp3$/, '.wav'));
      const mp3Path = path.join(OUTPUT_DIR, cue.file);

      writeWav(wavPath, buffer);
      encodeMp3(wavPath, mp3Path);
      fs.rmSync(wavPath, { force: true });

      const stat = fs.statSync(mp3Path);
      const duration = probeDuration(mp3Path);

      rows.push({
        file: cue.file,
        bytes: stat.size,
        duration,
        minDuration: cue.minDuration,
        maxDuration: cue.maxDuration,
      });

      if (stat.size < MIN_BYTES) {
        failures.push(`${cue.file}: ${stat.size} bytes is below the ${MIN_BYTES}-byte minimum`);
      }
      if (stat.size >= MAX_BYTES) {
        failures.push(`${cue.file}: ${stat.size} bytes exceeds the ${MAX_BYTES}-byte budget`);
      }
      if (!hasValidMp3Header(mp3Path)) {
        failures.push(`${cue.file}: missing valid ID3v2 / MPEG frame-sync header`);
      }
      if (duration < cue.minDuration || duration > cue.maxDuration) {
        failures.push(
          `${cue.file}: duration ${duration.toFixed(3)}s outside target ${cue.minDuration}–${cue.maxDuration}s`
        );
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  const nameWidth = Math.max(...rows.map((row) => row.file.length), 4);
  console.log(
    `\n${'File'.padEnd(nameWidth)}  ${'Size'.padStart(9)}  ${'Duration'.padStart(9)}  Target`
  );
  console.log(
    `${'-'.repeat(nameWidth)}  ${'-'.repeat(9)}  ${'-'.repeat(9)}  ${'-'.repeat(14)}`
  );
  for (const row of rows) {
    console.log(
      `${row.file.padEnd(nameWidth)}  ${`${(row.bytes / 1024).toFixed(1)} KB`.padStart(9)}  ${`${row.duration.toFixed(3)}s`.padStart(9)}  ${row.minDuration}–${row.maxDuration}s`
    );
  }

  if (failures.length > 0) {
    console.error('\n[audio-sfx] Validation failed:');
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }

  console.log(`\n[audio-sfx] Generated ${rows.length} MP3 files in ${OUTPUT_DIR}`);
}

main();
