#!/usr/bin/env node
/**
 * generate-audio.mjs — procedural, royalty-free audio for the Planify teaser.
 *
 * Pure Node (buffer math only): no npm packages, no network, no Math.random.
 * Deterministic: all noise comes from a seeded mulberry32 PRNG (seed 1337).
 *
 * Outputs (public/assets/audio/):
 *   background-music.wav  45.000 s stereo 44.1 kHz 16-bit PCM
 *   background-music.mp3  encoded from the wav (libmp3lame -q:a 2)
 *   typing.wav            2.000 s
 *   notification.wav      0.350 s
 *   tick.wav              0.160 s
 *   whoosh.wav            1.200 s
 *   impact.wav            1.600 s
 *   cardclick.wav         0.140 s
 *   riser.wav             2.000 s
 *   reveal.wav            2.400 s
 *   final-hit.wav         2.000 s
 *
 * Verification (header parse, peak/RMS, silent tail, ffmpeg probe) runs in the
 * same process after generation.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const SR = 44100;
const MUSIC_SECONDS = 45.0;
const N = Math.round(MUSIC_SECONDS * SR); // 1_984_500 frames
const TAU = Math.PI * 2;
const ZERO_TAIL = Math.ceil(0.002 * SR); // 89 frames ≈ 2.02 ms forced silence
const FFMPEG =
  'C:\\Users\\Hp\\Desktop\\planify-verify\\node_modules\\ffmpeg-static\\ffmpeg.exe';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, '..', 'public', 'assets', 'audio');

// ---------------------------------------------------------------------------
// Seeded PRNG — never Math.random
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(1337);
const rnd = (a = 0, b = 1) => a + (b - a) * rng();
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (u) => u * u * (3 - 2 * u);

// ---------------------------------------------------------------------------
// Primitive signal builders
// ---------------------------------------------------------------------------
function whiteNoise(n) {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = rng() * 2 - 1;
  return o;
}

/** kind: sine | tri | saw | square — built from math, no tables. */
function osc(kind, freq, n, phase0 = 0) {
  const o = new Float32Array(n);
  let ph = phase0;
  const inc = freq / SR;
  for (let i = 0; i < n; i++) {
    let v;
    if (kind === 'sine') v = Math.sin(TAU * ph);
    else if (kind === 'tri') v = 4 * Math.abs(ph - Math.floor(ph + 0.5)) - 1;
    else if (kind === 'saw') v = 2 * ph - 1;
    else v = ph < 0.5 ? 1 : -1; // square
    o[i] = v;
    ph += inc;
    if (ph >= 1) ph -= 1;
  }
  return o;
}

// ---------------------------------------------------------------------------
// Filters (RBJ biquads, direct form I)
// ---------------------------------------------------------------------------
function biquad(x, type, fc, q = 0.707, sr = SR) {
  const n = x.length;
  const w0 = (TAU * clamp(fc, 10, sr * 0.47)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') {
    b0 = (1 - cw) / 2;
    b1 = 1 - cw;
    b2 = b0;
  } else if (type === 'hp') {
    b0 = (1 + cw) / 2;
    b1 = -(1 + cw);
    b2 = b0;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cw;
  const a2 = 1 - alpha;
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  const A1 = a1 / a0;
  const A2 = a2 / a0;
  const y = new Float32Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = b0 * xi + b1 * x1 + b2 * x2 - A1 * y1 - A2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
    y[i] = yi;
  }
  return y;
}

const lowpass = (x, fc, q = 0.707) => biquad(x, 'lp', fc, q);
const highpass = (x, fc, q = 0.707) => biquad(x, 'hp', fc, q);
const bandpass = (x, fc, q = 1.0) => biquad(x, 'bp', fc, q);

/** Time-varying biquad; fcAt(tSeconds) -> Hz. Coefficients refresh every 32 samples. */
function sweepFilter(x, fcAt, type, q = 1.0, sr = SR) {
  const n = x.length;
  const y = new Float32Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let b0 = 1, b1 = 0, b2 = 0, A1 = 0, A2 = 0;
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const w0 = (TAU * clamp(fcAt(i / sr), 20, sr * 0.47)) / sr;
      const cw = Math.cos(w0);
      const sw = Math.sin(w0);
      const alpha = sw / (2 * q);
      let B0, B1, B2;
      if (type === 'lp') { B0 = (1 - cw) / 2; B1 = 1 - cw; B2 = B0; }
      else if (type === 'hp') { B0 = (1 + cw) / 2; B1 = -(1 + cw); B2 = B0; }
      else { B0 = alpha; B1 = 0; B2 = -alpha; }
      const A0 = 1 + alpha;
      b0 = B0 / A0; b1 = B1 / A0; b2 = B2 / A0;
      A1 = (-2 * cw) / A0; A2 = (1 - alpha) / A0;
    }
    const xi = x[i];
    const yi = b0 * xi + b1 * x1 + b2 * x2 - A1 * y1 - A2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
    y[i] = yi;
  }
  return y;
}

// ---------------------------------------------------------------------------
// Envelopes
// ---------------------------------------------------------------------------
/** Raised-cosine taper of the last `rel` samples so a voice never ends in a click. */
function smoothTail(x, rel) {
  const n = x.length;
  const r = Math.min(Math.max(2, Math.round(rel)), n);
  for (let i = 0; i < r; i++) {
    const idx = n - 1 - i;
    x[idx] *= smoothstep(i / (r - 1));
  }
  return x;
}

/** Attack / exponential decay envelope with a click-free tail. */
function envAR(n, attackS, tauS, relS = 0.006) {
  const o = new Float32Array(n);
  const a = Math.max(1, Math.round(attackS * SR));
  for (let i = 0; i < n; i++) {
    const at = i < a ? i / a : 1;
    o[i] = at * Math.exp(-Math.max(0, i - a) / (tauS * SR));
  }
  return smoothTail(o, Math.round(relS * SR));
}

/** Attack / hold / release with a smooth, forced-zero release. */
function envAHR(n, attackS, releaseS) {
  const o = new Float32Array(n);
  const a = Math.max(1, Math.round(attackS * SR));
  const r = Math.max(2, Math.round(releaseS * SR));
  for (let i = 0; i < n; i++) {
    const at = i < a ? i / a : 1;
    const rel = i > n - r ? smoothstep((n - 1 - i) / (r - 1)) : 1;
    o[i] = at * rel;
  }
  return o;
}

// ---------------------------------------------------------------------------
// WAV I/O
// ---------------------------------------------------------------------------
function toInt16(v) {
  v = clamp(v, -1, 1);
  return Math.round(v * 32767);
}

function writeWav(filePath, left, right) {
  const n = left.length;
  const dataBytes = n * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); // byte rate
  buf.writeUInt16LE(4, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(toInt16(left[i]), o);
    o += 2;
    buf.writeInt16LE(toInt16(right[i]), o);
    o += 2;
  }
  fs.writeFileSync(filePath, buf);
}

/** Re-open a wav from disk and parse the RIFF/WAVE header + PCM payload. */
function parseWav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44) throw new Error(`${filePath}: too small`);
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error(`${filePath}: not RIFF`);
  if (buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${filePath}: not WAVE`);
  let off = 12;
  let fmt = null;
  let data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = {
        audioFormat: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bitsPerSample: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      data = { offset: body, bytes: Math.min(size, buf.length - body) };
    }
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error(`${filePath}: missing fmt/data chunk`);
  const frames = Math.floor(data.bytes / (fmt.channels * (fmt.bitsPerSample / 8)));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  let p = data.offset;
  for (let i = 0; i < frames; i++) {
    left[i] = buf.readInt16LE(p) / 32768;
    p += 2;
    right[i] = buf.readInt16LE(p) / 32768;
    p += 2;
  }
  return {
    path: filePath,
    ...fmt,
    frames,
    duration: frames / fmt.sampleRate,
    left,
    right,
  };
}

function stats(w) {
  let peak = 0;
  let sum = 0;
  const n = w.frames;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(w.left[i]);
    const b = Math.abs(w.right[i]);
    const m = a > b ? a : b;
    if (m > peak) peak = m;
    sum += w.left[i] * w.left[i] + w.right[i] * w.right[i];
  }
  return { peak, rms: Math.sqrt(sum / (2 * n)) };
}

// ---------------------------------------------------------------------------
// Voices (each returns Float32Array mono)
// ---------------------------------------------------------------------------
function kickVoice(dur = 0.30, f0 = 140, f1 = 45, dropTau = 0.030, ampTau = 0.085) {
  const n = Math.round(dur * SR);
  const o = new Float32Array(n);
  const clickN = Math.round(0.003 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = f1 + (f0 - f1) * Math.exp(-t / dropTau);
    ph += (TAU * f) / SR;
    if (ph >= TAU) ph -= TAU;
    let v = Math.sin(ph) * Math.exp(-t / ampTau);
    if (i < clickN) v += (rng() * 2 - 1) * 0.45 * (1 - i / clickN);
    o[i] = v;
  }
  return smoothTail(o, Math.round(0.012 * SR));
}

/** Clap: 3 short noise flam bursts + 120 ms decay; snare adds a 190 Hz body. */
function clapVoice(dur = 0.24, snare = false) {
  const n = Math.round(dur * SR);
  const nz = bandpass(whiteNoise(n), snare ? 1700 : 1900, 0.9);
  const o = new Float32Array(n);
  const bursts = [0, 0.009, 0.018];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let e = Math.exp(-t / 0.045);
    for (const d of bursts) if (t >= d) e += 0.8 * Math.exp(-(t - d) / 0.013);
    let v = nz[i] * e * 0.5;
    if (snare) v += Math.sin(TAU * 190 * t) * Math.exp(-t / 0.05) * 0.45;
    o[i] = v;
  }
  return smoothTail(o, Math.round(0.008 * SR));
}

function hatVoice(open = false) {
  const dur = open ? 0.16 : 0.04;
  const n = Math.round(dur * SR);
  const nz = highpass(whiteNoise(n), open ? 6200 : 7600, 0.8);
  const o = new Float32Array(n);
  const tau = dur / 4.6; // ≈ -60 dB at the nominal length
  for (let i = 0; i < n; i++) o[i] = nz[i] * Math.exp(-i / (tau * SR));
  return smoothTail(o, Math.round(0.005 * SR));
}

/** Square/saw bass an octave down through a ~400 Hz lowpass, staccato. */
function bassVoice(freq, dur = 0.18) {
  const n = Math.round(dur * SR);
  const saw = osc('saw', freq, n);
  const sq = osc('square', freq * 1.003, n);
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) mix[i] = saw[i] * 0.6 + sq[i] * 0.5;
  const lp = lowpass(mix, 400, 1.1);
  const sub = osc('sine', freq, n);
  const e = envAR(n, 0.004, dur * 0.42, 0.010);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = (lp[i] * 0.8 + sub[i] * 0.5) * e[i];
  return o;
}

/** Triangle + sine pluck, slight detune, ~180 ms decay. */
function pluckVoice(freq, dur = 0.24) {
  const n = Math.round(dur * SR);
  const a = osc('tri', freq, n);
  const b = osc('sine', freq * 1.006, n);
  const c = osc('sine', freq * 2, n);
  const e = envAR(n, 0.002, 0.055, 0.010);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = (a[i] * 0.65 + b[i] * 0.4 + c[i] * 0.18) * e[i];
  return o;
}

/** 3 sine voices, soft 60 ms attack, smooth release — the harmonic bed. */
function padVoice(freqs, dur, attackS = 0.06, releaseS = 0.35) {
  const n = Math.round(dur * SR);
  const e = envAHR(n, attackS, releaseS);
  const o = new Float32Array(n);
  for (let k = 0; k < freqs.length; k++) {
    const f = freqs[k];
    const det = 1 + (k - 1) * 0.0025;
    const p1 = osc('sine', f * det, n);
    const p2 = osc('sine', f * 2 * det, n);
    for (let i = 0; i < n; i++) o[i] += (p1[i] * 0.5 + p2[i] * 0.12) * e[i];
  }
  const g = 0.32 / Math.max(1, freqs.length - 1);
  for (let i = 0; i < n; i++) o[i] *= g;
  return o;
}

/** Triangle lead with slow vibrato. */
function leadVoice(freq, dur) {
  const n = Math.round(dur * SR);
  const vib = 0.004;
  const o = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const depth = t < 0.12 ? 0 : vib * Math.min(1, (t - 0.12) / 0.25);
    const f = freq * (1 + depth * Math.sin(TAU * 5.5 * t));
    ph += f / SR;
    if (ph >= 1) ph -= 1;
    o[i] = 4 * Math.abs(ph - Math.floor(ph + 0.5)) - 1;
  }
  const e = envAHR(n, 0.012, Math.min(0.18, dur * 0.4));
  for (let i = 0; i < n; i++) o[i] *= e[i] * 0.5;
  return o;
}

/** Short chord stab (3 saw voices through a lowpass). */
function stabVoice(freqs, dur = 0.16) {
  const n = Math.round(dur * SR);
  const o = new Float32Array(n);
  for (const f of freqs) {
    const s = osc('saw', f, n);
    for (let i = 0; i < n; i++) o[i] += s[i];
  }
  const lp = lowpass(o, 3200, 0.9);
  const e = envAR(n, 0.004, 0.045, 0.012);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = lp[i] * e[i] * 0.3;
  return out;
}

/** Crisp clock tick: short filtered click + tiny metallic ping. */
function tickVoice(dur = 0.16) {
  const n = Math.round(dur * SR);
  const click = highpass(whiteNoise(Math.round(0.006 * SR)), 3000, 0.7);
  const o = new Float32Array(n);
  for (let i = 0; i < click.length; i++) o[i] += click[i] * (1 - i / click.length) * 0.9;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = Math.exp(-t / 0.020);
    o[i] +=
      (Math.sin(TAU * 3200 * t) * 0.5 + Math.sin(TAU * 4700 * t) * 0.3) * e * 0.6;
  }
  return smoothTail(o, Math.round(0.005 * SR));
}

/** Soft low sub pulse. */
function subPulse(dur = 0.5, freq = 52) {
  const n = Math.round(dur * SR);
  const e = envAR(n, 0.006, dur * 0.35, 0.020);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    o[i] = (Math.sin(TAU * freq * t) + 0.25 * Math.sin(TAU * freq * 2 * t)) * e[i];
  }
  return o;
}

/** Bass impact: sine pitch-drop 120→45 Hz + click transient + sub tail. */
function impactVoice(dur = 1.6, f0 = 120, f1 = 45) {
  const n = Math.round(dur * SR);
  const o = new Float32Array(n);
  const clickN = Math.round(0.004 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = f1 + (f0 - f1) * Math.exp(-t / 0.045);
    ph += (TAU * f) / SR;
    if (ph >= TAU) ph -= TAU;
    const body = Math.sin(ph) * Math.exp(-t / (dur * 0.22));
    const sub = Math.sin(TAU * f1 * t) * Math.exp(-t / (dur * 0.45)) * 0.7;
    o[i] = body + sub;
    if (i < clickN) o[i] += (rng() * 2 - 1) * 0.6 * (1 - i / clickN);
  }
  return smoothTail(o, Math.round(0.020 * SR));
}

/** Cymbal-ish crash: highpassed noise with a fast attack and long decay. */
function crashVoice(dur = 1.8) {
  const n = Math.round(dur * SR);
  const nz = highpass(whiteNoise(n), 3800, 0.7);
  const shimmer = bandpass(whiteNoise(n), 9000, 0.8);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const at = Math.min(1, t / 0.004);
    const e = at * Math.exp(-t / (dur * 0.30));
    o[i] = (nz[i] * 0.9 + shimmer[i] * 0.5) * e;
  }
  return smoothTail(o, Math.round(0.030 * SR));
}

/** Riser: saw + noise rising in pitch/filter over `dur`, peaks right at the end. */
function riserVoice(dur = 2.0) {
  const n = Math.round(dur * SR);
  const nz = whiteNoise(n);
  const sweep = sweepFilter(nz, (t) => 350 + 11000 * (t / dur), 'lp', 0.9);
  const saw = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n; // normalized progress 0..1
    const f = 110 * Math.pow(2, t * 4.0); // 110 → 1760 Hz
    ph += f / SR;
    if (ph >= 1) ph -= 1;
    saw[i] = 2 * ph - 1;
  }
  const sawLp = sweepFilter(saw, (t) => 500 + 6000 * (t / dur), 'lp', 0.8);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const amp = Math.pow(t, 1.7) * 0.95 + 0.02;
    const trem = 1 + 0.18 * Math.sin(TAU * (3 + 9 * t) * (i / SR));
    o[i] = (sawLp[i] * 0.55 + sweep[i] * 0.9) * amp * trem;
  }
  // 10 ms fade at the very end (reaching zero just before the forced silent tail)
  const fade = Math.round(0.010 * SR);
  for (let i = 0; i < fade; i++) {
    const idx = n - ZERO_TAIL - 1 - i;
    if (idx < 0) break;
    o[idx] *= i / fade;
  }
  return smoothTail(o, 0);
}

// ---------------------------------------------------------------------------
// Harmony / arrangement
// ---------------------------------------------------------------------------
// Progression Am – F – C – G, 2 s per chord. Offset so bar lines at 34–44 s
// land on Am–F–C–G (the payoff section), resolving to Am for the outro.
const CHORDS = [
  { name: 'Am', root: 110.0, pad: [220.0, 261.63, 329.63], arp: [440.0, 523.25, 659.25, 880.0] },
  { name: 'F', root: 87.31, pad: [174.61, 220.0, 261.63], arp: [349.23, 440.0, 523.25, 698.46] },
  { name: 'C', root: 130.81, pad: [261.63, 329.63, 392.0], arp: [523.25, 659.25, 783.99, 1046.5] },
  { name: 'G', root: 98.0, pad: [196.0, 246.94, 293.66], arp: [392.0, 493.88, 587.33, 783.99] },
];

function chordAt(t) {
  if (t >= 6 && t < 11) return CHORDS[0]; // freeze: sustained Am
  if (t >= 42) return CHORDS[0]; // outro resolves home
  return CHORDS[(Math.floor(t / 2) + 3) % 4];
}

/** Section volume automation (0.45 → 1.0 → fade). */
function sectionGain(t) {
  if (t < 6) return lerp(0.45, 0.75, t / 6);
  if (t < 11) return lerp(0.5, 0.85, (t - 6) / 5);
  if (t < 19) return 0.8;
  if (t < 27) return 0.85;
  if (t < 35) return t < 33 ? lerp(0.85, 0.9, (t - 27) / 6) : lerp(0.9, 1.0, (t - 33) / 2);
  if (t < 43) return 1.0;
  return lerp(0.9, 0.55, (t - 43) / 2);
}

// ---------------------------------------------------------------------------
// Mix buffer + panning
// ---------------------------------------------------------------------------
const L = new Float32Array(N);
const R = new Float32Array(N);

function panGains(pan) {
  const a = (clamp(pan, -1, 1) + 1) * (Math.PI / 4);
  return [Math.cos(a), Math.sin(a)];
}

/** Add a mono voice at startSec. gain may be a number or fn(absoluteTime). */
function put(mono, startSec, gain, pan = 0) {
  const start = Math.round(startSec * SR);
  const [gl, gr] = panGains(pan);
  const fn = typeof gain === 'function';
  for (let i = 0; i < mono.length; i++) {
    const j = start + i;
    if (j < 0) continue;
    if (j >= N) break;
    const g = fn ? gain(j / SR) : gain;
    const v = mono[i] * g;
    L[j] += v * gl;
    R[j] += v * gr;
  }
}

// ---------------------------------------------------------------------------
// Section 0.0–6.0 s — "chaos": tense, no kick
// ---------------------------------------------------------------------------
function renderChaos() {
  // ticking 8th-note pulse (a click every 0.5 s)
  for (let k = 0; k < 12; k++) {
    const t = k * 0.5;
    put(tickVoice(0.16), t, 0.5 * sectionGain(t), rnd(-0.3, 0.3));
  }
  // low sub pulses on beats 1 & 3
  for (let k = 0; k < 6; k++) {
    const t = k * 1.0;
    put(subPulse(0.5, 52), t, 0.42 * sectionGain(t), 0);
  }
  // sparse irregular plucks (seeded)
  let pt = rnd(0.3, 0.7);
  while (pt < 5.6) {
    const ch = chordAt(pt);
    const f = ch.arp[Math.floor(rnd(0, 3.999)) % 4];
    put(pluckVoice(f, 0.26), pt, rnd(0.3, 0.58) * sectionGain(pt), rnd(-0.5, 0.5));
    pt += rnd(0.55, 1.25);
  }
  // dissonant-ish filtered noise bed, rising
  const n = Math.round(6 * SR);
  const bed = sweepFilter(whiteNoise(n), (t) => 350 + 2400 * (t / 6), 'bp', 2.2);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const g = sectionGain(t) * Math.min(1, t / 1.2) * (0.26 + 0.42 * (t / 6));
    const drone =
      Math.sin(TAU * 220 * t) * 0.5 +
      Math.sin(TAU * 233.08 * t) * 0.42 + // minor 2nd rub = tension
      Math.sin(TAU * 110 * t) * 0.5;
    const v = (bed[i] * 1.15 + drone * 0.3) * g * 0.85;
    L[i] += v * 0.707;
    R[i] += v * 0.707;
  }
}

// ---------------------------------------------------------------------------
// Section 6.0–11.0 s — "freeze": impact, sparse Am pad, reverse swell
// ---------------------------------------------------------------------------
function renderFreeze() {
  put(impactVoice(1.3, 130, 45), 6.0, 1.05 * sectionGain(6), 0);
  // sustained Am pad
  put(padVoice(CHORDS[0].pad, 5.0, 0.06, 0.45), 6.0, (t) => sectionGain(t) * 0.95, 0);
  // soft sub on beats 1 & 3
  for (let t = 6; t <= 10; t += 1) {
    put(subPulse(0.7, 55), t, 0.5 * sectionGain(t), 0);
  }
  // one reverse swell building 10.0 → 11.0 s
  const from = 10.0;
  const dur = 1.0;
  const n = Math.round(dur * SR);
  const sw = sweepFilter(whiteNoise(n), (t) => 500 + 3800 * t, 'bp', 1.5);
  const tail = Math.round(0.025 * SR);
  for (let i = 0; i < n; i++) {
    const t = from + i / SR;
    let v = sw[i] * Math.pow(i / n, 2.2) * sectionGain(t) * 1.25;
    if (i > n - tail) v *= (n - i) / tail;
    L[i + Math.round(from * SR)] += v * 0.707;
    R[i + Math.round(from * SR)] += v * 0.707;
  }
}

// ---------------------------------------------------------------------------
// Sections 11.0–43.0 s — groove / lift / build / payoff
// ---------------------------------------------------------------------------
function renderGroove() {
  const S11 = 11, S43 = 43;

  // kick on beats 1 & 3 (every whole second)
  for (let t = S11; t < S43; t++) {
    if (t === 35) continue; // the 35.0 s accent supplies its own kick
    put(kickVoice(0.30), t, 1.0 * sectionGain(t), 0);
  }
  // clap on beats 2 & 4
  for (let k = S11; k < S43; k++) {
    const t = k + 0.5;
    put(clapVoice(0.24), t, 0.5 * sectionGain(t), rnd(-0.18, 0.18));
  }
  // closed hats on 8ths, open hat on the "&" of 4 (t ≡ 1.75 mod 2)
  for (let k = Math.round(S11 / 0.25); k < Math.round(S43 / 0.25); k++) {
    const t = k * 0.25;
    const open = k % 8 === 7;
    const accent = k % 2 === 1;
    put(hatVoice(open), t, (open ? 0.34 : accent ? 0.30 : 0.20) * sectionGain(t), rnd(-0.22, 0.22));
  }
  // offbeat bass 8ths (the "&" of every beat)
  for (let k = Math.round(S11 / 0.25); k < Math.round(S43 / 0.25); k++) {
    if (k % 2 === 0) continue;
    const t = k * 0.25;
    put(bassVoice(chordAt(t).root, 0.18), t, 0.85 * sectionGain(t), 0);
  }
  // pluck arpeggio, 16ths through the chord tones
  for (let k = Math.round(S11 / 0.125); k < Math.round(S43 / 0.125); k++) {
    const t = k * 0.125;
    const ch = chordAt(t);
    const f = ch.arp[k % 4];
    const step = k % 16;
    const accent = step % 4 === 0 ? 1.0 : step % 2 === 0 ? 0.62 : 0.44;
    put(pluckVoice(f, 0.24), t, 0.42 * accent * sectionGain(t), ((k % 4) - 1.5) * 0.25);
    // lift + payoff: octave-up layer
    if (t >= 19) {
      put(pluckVoice(f * 2, 0.18), t, 0.16 * accent * sectionGain(t), ((k % 4) - 1.5) * 0.3);
    }
  }
}

/** Lift 19–27 s: chord stabs on the offbeats. */
function renderLift() {
  for (let k = 19; k < 27; k++) {
    for (const off of [0.25, 0.75]) {
      const t = k + off;
      put(stabVoice(chordAt(t).pad, 0.16), t, 0.34 * sectionGain(t), off === 0.25 ? -0.25 : 0.25);
    }
  }
}

/** 4-note lead motif E–G–A–G (5th octave), 0.5 s per note. */
const MOTIF = [659.25, 783.99, 880.0, 783.99]; // E5 G5 A5 G5
function renderLeadMotif(startSec, gain) {
  for (let i = 0; i < MOTIF.length; i++) {
    const t = startSec + i * 0.5;
    put(leadVoice(MOTIF[i], 0.52), t, gain * sectionGain(t), 0.1);
  }
}

/** Build 27–35 s: accelerating snare roll 16ths→32nds + riser. */
function renderBuild() {
  let t = 33.0;
  while (t < 35.0 - 1e-9) {
    const p = (t - 33) / 2;
    put(clapVoice(0.13, true), t, lerp(0.4, 0.78, p) * sectionGain(t), rnd(-0.1, 0.1));
    t += lerp(0.125, 0.0625, p);
  }
  put(riserVoice(2.0), 33.0, 0.78 * sectionGain(34), 0);
}

/** Payoff 35 s + outro 43 s accents. */
function renderAccents() {
  put(kickVoice(0.34, 160, 45, 0.032, 0.10), 35.0, 1.25, 0);
  put(impactVoice(1.6, 130, 45), 35.0, 0.8, 0);
  put(crashVoice(1.9), 35.0, 0.45, 0.15);
  // 43.0 s final accent: strong hit + cymbal-ish noise + ringing Am chord
  put(impactVoice(2.0, 165, 44), 43.0, 1.15, 0);
  put(kickVoice(0.34, 165, 44, 0.030, 0.11), 43.0, 1.0, 0);
  put(crashVoice(2.0), 43.0, 0.5, -0.1);
  put(padVoice(CHORDS[0].pad, 1.9, 0.03, 1.2), 43.0, (t) => sectionGain(t) * 1.1, 0);
}

/** Pads from the groove entry through the outro (one region per chord). */
function renderPads() {
  const regions = [[11, 12]];
  for (let bar = 6; bar <= 22; bar++) regions.push([bar * 2, Math.min(45, bar * 2 + 2)]);
  for (const [a, b] of regions) {
    if (b <= a) continue;
    const ch = chordAt(a);
    put(padVoice(ch.pad, b - a + 0.25, 0.06, 0.35), a, (t) => sectionGain(t) * 0.9, 0);
  }
}

/** Gentle feedback delay (250 ms, fb 0.35) over the outro. */
function applyOutroEcho() {
  const from = Math.round(43 * SR);
  const d = Math.round(0.25 * SR);
  const fb = 0.35;
  for (let i = from + d; i < N; i++) {
    const src = i - d;
    L[i] += L[src] * fb;
    R[i] += R[src] * fb;
  }
}

/** Build filter: closes 31→33 s, opens 33→35 s ("lowpass opening up"). */
function applyBuildLowpass() {
  const s0 = Math.round(30 * SR);
  const s1 = Math.round(36 * SR);
  const fcAt = (t) => {
    if (t < 31) return 60000;
    if (t < 33) return Math.exp(lerp(Math.log(60000), Math.log(2200), (t - 31) / 2));
    if (t < 35) return Math.exp(lerp(Math.log(2200), Math.log(60000), (t - 33) / 2));
    return 60000;
  };
  const segL = L.slice(s0, s1);
  const segR = R.slice(s0, s1);
  const fl = sweepFilter(segL, fcAt, 'lp', 0.7);
  const fr = sweepFilter(segR, fcAt, 'lp', 0.7);
  for (let i = 0; i < fl.length; i++) {
    L[s0 + i] = fl[i];
    R[s0 + i] = fr[i];
  }
}

// ---------------------------------------------------------------------------
// SFX generators — each returns { l, r } Float32Arrays of the exact length
// ---------------------------------------------------------------------------
function stereoPair(monoA, monoB) {
  return { l: monoA, r: monoB };
}

/** 10–14 uneven filtered-noise key clicks with subtle pitch variety. */
function sfxTyping(dur = 2.0) {
  const n = Math.round(dur * SR);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const count = 10 + Math.floor(rnd(0, 5)); // 10..14
  const times = [];
  let t = rnd(0.04, 0.09);
  for (let i = 0; i < count; i++) {
    times.push(t);
    t += rnd(0.10, 0.22); // uneven spacing
  }
  const last = times[times.length - 1];
  const scale = last > 1.82 ? 1.82 / last : 1;
  for (let i = 0; i < count; i++) {
    const at = Math.round(times[i] * scale * SR);
    const fc = rnd(1700, 4700); // subtle pitch variety
    const len = Math.round(rnd(0.008, 0.016) * SR);
    const nz = bandpass(whiteNoise(len), fc, 1.5);
    const thock = rnd(150, 260);
    const pan = rnd(-0.45, 0.45);
    const [gl, gr] = panGains(pan);
    const amp = rnd(0.45, 0.85);
    for (let j = 0; j < len; j++) {
      const idx = at + j;
      if (idx >= n) break;
      const tt = j / SR;
      const e = Math.min(1, tt / 0.0012) * Math.exp(-tt / (len / SR / 3.2));
      const v = (nz[j] * 0.9 + Math.sin(TAU * thock * tt) * 0.35) * e * amp;
      l[idx] += v * gl;
      r[idx] += v * gr;
    }
  }
  return stereoPair(l, r);
}

/** Two-tone upward chirp, 880 → 1320 Hz, soft attack. */
function sfxNotification(dur = 0.35) {
  const n = Math.round(dur * SR);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const tones = [
    { f: 880, start: 0.004, len: 0.145, tau: 0.055 },
    { f: 1320, start: 0.12, len: dur - 0.12, tau: 0.07 },
  ];
  for (const tone of tones) {
    const s = Math.round(tone.start * SR);
    const len = Math.round(tone.len * SR);
    for (let j = 0; j < len; j++) {
      const idx = s + j;
      if (idx >= n) break;
      const tt = j / SR;
      const atk = Math.min(1, tt / 0.007);
      const e = atk * Math.exp(-tt / tone.tau);
      const ph = TAU * tone.f * tt;
      const v = (Math.sin(ph) + 0.22 * Math.sin(2 * ph)) * e * 0.8;
      l[idx] += v;
      r[idx] += v * 0.98 + Math.sin(ph * 1.002) * e * 0.02; // hair of width
    }
  }
  return stereoPair(l, r);
}

/** Band-passed noise sweeping down with a reverse-swell ending. */
function sfxWhoosh(dur = 1.2) {
  const n = Math.round(dur * SR);
  const fcAt = (t) => 320 + 6800 * Math.exp(-t / 0.42);
  const bl = sweepFilter(whiteNoise(n), fcAt, 'bp', 1.1);
  const br = sweepFilter(whiteNoise(n), fcAt, 'bp', 1.1);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const main = Math.pow(Math.sin(Math.PI * clamp(t / 0.9, 0, 1)), 1.4);
    const rev = t > 0.75 ? Math.pow((t - 0.75) / (dur - 0.75), 2.0) : 0;
    const amp = main * 0.95 + rev * 1.05;
    l[i] = bl[i] * amp;
    r[i] = br[i] * amp;
  }
  return stereoPair(l, r);
}

/** Soft UI card click: short mid-high blip + tiny noise transient. */
function sfxCardClick(dur = 0.14) {
  const n = Math.round(dur * SR);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const blipN = Math.round(0.05 * SR);
  let ph = 0;
  for (let i = 0; i < blipN; i++) {
    const tt = i / SR;
    const f = 2400 * Math.exp(-tt / 0.03) + 1350; // 2400 → 1350 Hz
    ph += (TAU * f) / SR;
    const e = Math.min(1, tt / 0.0015) * Math.exp(-tt / 0.016);
    const v = Math.sin(ph) * e * 0.85;
    l[i] += v;
    r[i] += v;
  }
  const trN = Math.round(0.005 * SR);
  const tr = bandpass(whiteNoise(trN), 4200, 1.4);
  for (let i = 0; i < trN; i++) {
    const v = tr[i] * (1 - i / trN) * 0.5;
    l[i] += v;
    r[i] += v * 0.9;
  }
  return stereoPair(l, r);
}

/** Brand reveal: detuned shimmer swelling into a warm bell with a tail. */
function sfxReveal(dur = 2.4) {
  const n = Math.round(dur * SR);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  // shimmer: detuned sine pair swelling for the first ~0.95 s
  const shimN = Math.round(1.15 * SR);
  for (let i = 0; i < shimN; i++) {
    const tt = i / SR;
    const sw = smoothstep(clamp(tt / 0.9, 0, 1)) * (1 - smoothstep(clamp((tt - 0.95) / 0.2, 0, 1)));
    const a = Math.sin(TAU * 1760 * tt) + 0.9 * Math.sin(TAU * 1774 * tt + 0.7);
    const b = Math.sin(TAU * 880 * tt) + 0.85 * Math.sin(TAU * 887 * tt + 1.3);
    const v = (a * 0.28 + b * 0.4) * sw * 0.55;
    l[i] += v;
    r[i] += v * 0.9 + a * sw * 0.06;
  }
  // warm bell at 0.85 s
  const bellAt = Math.round(0.85 * SR);
  const partials = [
    [880.0, 1.0, 0.62],
    [1320.0, 0.5, 0.4],
    [1760.0, 0.3, 0.26],
    [2633.0, 0.16, 0.16],
    [3520.0, 0.08, 0.1],
  ];
  const bellN = n - bellAt;
  for (const [f, amp, tau] of partials) {
    for (let i = 0; i < bellN; i++) {
      const tt = i / SR;
      const e = Math.min(1, tt / 0.004) * Math.exp(-tt / tau);
      const v = Math.sin(TAU * f * tt) * amp * e * 0.55;
      l[bellAt + i] += v;
      r[bellAt + i] += v;
    }
  }
  return stereoPair(l, r);
}

/** Final accent: layered hit (kick sweep + noise crash) with a reverb-ish tail. */
function sfxFinalHit(dur = 2.0) {
  const n = Math.round(dur * SR);
  const dry = new Float32Array(n);
  const kick = kickVoice(0.7, 175, 44, 0.034, 0.13);
  const crash = crashVoice(1.95);
  for (let i = 0; i < kick.length && i < n; i++) dry[i] += kick[i] * 1.15;
  for (let i = 0; i < crash.length && i < n; i++) dry[i] += crash[i] * 0.6;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dry[i];
  const taps = [
    [0.061, 0.34],
    [0.089, 0.26],
    [0.127, 0.2],
    [0.173, 0.15],
    [0.211, 0.1],
  ];
  for (const [d, g] of taps) {
    const s = Math.round(d * SR);
    for (let i = s; i < n; i++) out[i] += dry[i - s] * g;
  }
  for (const [d, g] of taps) {
    const s = Math.round(d * SR) * 2;
    for (let i = s; i < n; i++) out[i] += dry[i - s] * g * 0.38;
  }
  for (let i = 0; i < n; i++) out[i] *= Math.exp(-i / (0.85 * SR));
  return stereoPair(out, out.slice());
}

// ---------------------------------------------------------------------------
// Master helpers
// ---------------------------------------------------------------------------
function removeDC(l, r) {
  let sl = 0;
  let sr = 0;
  for (let i = 0; i < l.length; i++) {
    sl += l[i];
    sr += r[i];
  }
  const ml = sl / l.length;
  const mr = sr / r.length;
  for (let i = 0; i < l.length; i++) {
    l[i] -= ml;
    r[i] -= mr;
  }
  return Math.max(Math.abs(ml), Math.abs(mr));
}

/** Replace any non-finite sample with silence (never let one voice poison the mix). */
function sanitize(l, r) {
  let bad = 0;
  for (let i = 0; i < l.length; i++) {
    if (!Number.isFinite(l[i])) {
      l[i] = 0;
      bad++;
    }
    if (!Number.isFinite(r[i])) {
      r[i] = 0;
      bad++;
    }
  }
  return bad;
}

function peakLR(l, r) {
  let p = 0;
  for (let i = 0; i < l.length; i++) {
    const a = Math.abs(l[i]);
    const b = Math.abs(r[i]);
    if (a > p) p = a;
    if (b > p) p = b;
  }
  return p;
}

/** tanh soft-clip: unity below 0.6, saturating to a hard 0.89 ceiling. */
function softClip(x) {
  const th = 0.6;
  const ceil = 0.89;
  const a = Math.abs(x);
  if (a <= th) return x;
  return (x < 0 ? -1 : 1) * (th + (ceil - th) * Math.tanh((a - th) / (ceil - th)));
}

/** Smooth musical release to silence over the last `ms` milliseconds. */
function releaseRamp(l, r, ms) {
  const n = l.length;
  const rel = Math.min(n, Math.round((ms / 1000) * SR));
  if (rel < 2) return;
  for (let i = 0; i < rel; i++) {
    const idx = n - 1 - i;
    const w = smoothstep(i / (rel - 1));
    l[idx] *= w;
    r[idx] *= w;
  }
}

/**
 * Boundary treatment: linear fade in, linear fade out that reaches true zero
 * at (end − 2 ms), then force the final 2 ms to exact silence.
 */
function applyFades(l, r, fadeInS, fadeOutS) {
  const n = l.length;
  const fi = Math.max(1, Math.round(fadeInS * SR));
  const fo = Math.max(1, Math.round(fadeOutS * SR));
  const end = n - ZERO_TAIL;
  const start = end - fo;
  for (let i = 0; i < n; i++) {
    let g = 1;
    if (i < fi) g = i / fi;
    if (i >= start) g = Math.min(g, (end - i) / fo);
    if (g <= 0) {
      l[i] = 0;
      r[i] = 0;
    } else if (g < 1) {
      l[i] *= g;
      r[i] *= g;
    }
  }
}

function zeroTail(l, r) {
  const n = l.length;
  for (let i = n - ZERO_TAIL; i < n; i++) {
    l[i] = 0;
    r[i] = 0;
  }
}

/** DC removal → normalize → boundary fades → guaranteed silent tail. */
function finalizeSfx(l, r, { releaseMs = 80, targetPeak = 0.85, fadeInMs = 4, fadeOutMs = 4 } = {}) {
  sanitize(l, r);
  removeDC(l, r);
  const pk = peakLR(l, r);
  if (pk > 1e-9) {
    const g = targetPeak / pk;
    for (let i = 0; i < l.length; i++) {
      l[i] *= g;
      r[i] *= g;
    }
  }
  releaseRamp(l, r, releaseMs);
  applyFades(l, r, fadeInMs / 1000, fadeOutMs / 1000);
  zeroTail(l, r);
  removeDC(l, r);
  zeroTail(l, r);
}

// ---------------------------------------------------------------------------
// Music master chain
// ---------------------------------------------------------------------------
function renderMusic() {
  renderChaos(); // 0–6
  renderFreeze(); // 6–11
  renderPads(); // 11–45 harmonic bed
  renderGroove(); // 11–43
  renderLift(); // 19–27
  renderBuild(); // 27–35 (roll + riser from 33)
  renderAccents(); // 35 and 43
  renderLeadMotif(20.0, 0.5); // lift: motif ×2
  renderLeadMotif(22.0, 0.5);
  renderLeadMotif(36.0, 0.62); // payoff: motif over Am–F–C–G
  renderLeadMotif(38.0, 0.62);
  renderLeadMotif(40.0, 0.62);
  put(leadVoice(880.0, 1.0), 42.0, 0.6 * sectionGain(42), 0.1); // resolve

  applyOutroEcho(); // 250 ms / fb 0.35 over 43–45 s
  applyBuildLowpass(); // closes 31–33, opens 33–35

  const bad = sanitize(L, R);
  if (bad) console.warn(`warn: ${bad} non-finite sample(s) zeroed in the music mix`);
  removeDC(L, R);
  const pk = peakLR(L, R);
  const g = 1.7 / Math.max(1e-9, pk); // push into the soft clipper for density
  for (let i = 0; i < N; i++) {
    L[i] = softClip(L[i] * g);
    R[i] = softClip(R[i] * g);
  }
  removeDC(L, R);
  applyFades(L, R, 0.1, 0.4); // 100 ms in, 400 ms out to true zero
  zeroTail(L, R);
  const dc = removeDC(L, R);
  zeroTail(L, R);
  return { preClipPeak: pk, residualDC: dc };
}

// ---------------------------------------------------------------------------
// SFX table
// ---------------------------------------------------------------------------
const SFX_SPECS = [
  { file: 'typing.wav', dur: 2.0, releaseMs: 60, make: () => sfxTyping(2.0) },
  { file: 'notification.wav', dur: 0.35, releaseMs: 50, make: () => sfxNotification(0.35) },
  {
    file: 'tick.wav',
    dur: 0.16,
    releaseMs: 60,
    make: () => stereoPair(tickVoice(0.16), tickVoice(0.16).slice()),
  },
  { file: 'whoosh.wav', dur: 1.2, releaseMs: 0, make: () => sfxWhoosh(1.2) },
  {
    file: 'impact.wav',
    dur: 1.6,
    releaseMs: 200,
    make: () => stereoPair(impactVoice(1.6), impactVoice(1.6).slice()),
  },
  { file: 'cardclick.wav', dur: 0.14, releaseMs: 40, make: () => sfxCardClick(0.14) },
  {
    file: 'riser.wav',
    dur: 2.0,
    releaseMs: 0,
    make: () => stereoPair(riserVoice(2.0), riserVoice(2.0)),
  },
  { file: 'reveal.wav', dur: 2.4, releaseMs: 200, make: () => sfxReveal(2.4) },
  { file: 'final-hit.wav', dur: 2.0, releaseMs: 220, make: () => sfxFinalHit(2.0) },
];

// ---------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------
function encodeMp3(wavPath, mp3Path) {
  const r = spawnSync(
    FFMPEG,
    ['-y', '-hide_banner', '-i', wavPath, '-codec:a', 'libmp3lame', '-q:a', '2', mp3Path],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0) {
    throw new Error(`ffmpeg encode failed (status ${r.status}):\n${r.stderr || ''}`);
  }
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------
const failures = [];
function check(cond, msg) {
  if (cond) return true;
  failures.push(msg);
  return false;
}

function verify(files) {
  const rows = [];
  for (const { path: p, required } of files) {
    const w = parseWav(p);
    const name = path.basename(p);
    check(w.audioFormat === 1, `${name}: audioFormat ${w.audioFormat} !== 1 (PCM)`);
    check(w.channels === 2, `${name}: channels ${w.channels} !== 2`);
    check(w.sampleRate === SR, `${name}: sampleRate ${w.sampleRate} !== ${SR}`);
    check(w.bitsPerSample === 16, `${name}: bits ${w.bitsPerSample} !== 16`);
    const dd = Math.abs(w.duration - required);
    check(dd <= 0.01, `${name}: duration ${w.duration.toFixed(4)} s off by ${dd.toFixed(4)} s (>10 ms)`);

    // last 2 ms must be exactly zero
    const start = w.frames - ZERO_TAIL;
    let bad = 0;
    for (let i = start; i < w.frames; i++) {
      if (w.left[i] !== 0 || w.right[i] !== 0) bad++;
    }
    check(bad === 0, `${name}: ${bad} non-zero sample(s) in the final 2 ms`);

    const s = stats(w);
    rows.push({ name, duration: w.duration, peak: s.peak, rms: s.rms });

    // DC offset removed
    let sl = 0;
    let sr = 0;
    for (let i = 0; i < w.frames; i++) {
      sl += w.left[i];
      sr += w.right[i];
    }
    const dc = Math.max(Math.abs(sl / w.frames), Math.abs(sr / w.frames));
    check(dc < 2e-3, `${name}: DC offset ${dc.toExponential(2)} >= 2e-3`);

    if (name === 'background-music.wav') {
      check(s.peak > 0.5, `music peak ${s.peak.toFixed(4)} <= 0.5 (too quiet)`);
      check(s.peak <= 0.89 + 1e-4, `music peak ${s.peak.toFixed(4)} > 0.89 ceiling`);
      check(s.rms >= 0.05 && s.rms <= 0.35, `music rms ${s.rms.toFixed(4)} outside 0.05–0.35`);
      sectionReport(w);
    } else {
      check(s.peak > 0.02, `${name}: peak ${s.peak.toFixed(4)} — effectively silent`);
    }
  }
  return rows;
}

/** Per-section RMS — proves the section map is actually rendered. */
const SECTIONS = [
  ['chaos 0–6', 0, 6],
  ['freeze 6–11', 6, 11],
  ['groove 11–19', 11, 19],
  ['lift 19–27', 19, 27],
  ['build 27–35', 27, 35],
  ['payoff 35–43', 35, 43],
  ['outro 43–45', 43, 45],
];

function sectionReport(w) {
  console.log('  section energy (RMS):');
  for (const [label, a, b] of SECTIONS) {
    const i0 = Math.round(a * SR);
    const i1 = Math.round(b * SR);
    let sum = 0;
    for (let i = i0; i < i1; i++) sum += w.left[i] * w.left[i] + w.right[i] * w.right[i];
    const rms = Math.sqrt(sum / (2 * (i1 - i0)));
    console.log(`    ${label.padEnd(16)} ${rms.toFixed(4)}`);
    check(rms > 0.008, `section ${label}: rms ${rms.toFixed(4)} — section is effectively silent`);
  }
}

function verifyMp3(mp3Path) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', mp3Path, '-f', 'null', '-'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const err = r.stderr || '';
  check(r.status === 0, `ffmpeg mp3 probe exited ${r.status}:\n${err}`);
  check(/Input #0,\s*mp3,/i.test(err), `ffmpeg did not identify the input as mp3:\n${err}`);
  const m = err.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  const am = err.match(/Audio:\s*mp3,[^\n]*/i);
  let secs = NaN;
  if (check(!!m, `ffmpeg reported no duration:\n${err}`)) {
    secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    check(Math.abs(secs - 45) <= 0.3, `mp3 duration ${secs.toFixed(3)} s not ≈45 s`);
  }

  // decode the mp3 back and inspect the tail + duration of the actual stream
  const d = spawnSync(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', mp3Path, '-f', 's16le', '-ac', '2', '-ar', String(SR), '-'],
    { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024 },
  );
  let decoded = { frames: 0, tailBad: 0, tailMax: 0 };
  if (d.status === 0 && d.stdout) {
    const buf = d.stdout;
    const frames = Math.floor(buf.length / 4);
    let bad = 0;
    let maxAbs = 0;
    for (let i = Math.max(0, frames - ZERO_TAIL); i < frames; i++) {
      const a = Math.abs(buf.readInt16LE(i * 4));
      const b = Math.abs(buf.readInt16LE(i * 4 + 2));
      if (a > maxAbs) maxAbs = a;
      if (b > maxAbs) maxAbs = b;
      if (a !== 0 || b !== 0) bad++;
    }
    decoded = { frames, duration: frames / SR, tailBad: bad, tailMax: maxAbs };
  }
  return { status: r.status, duration: secs, stream: am ? am[0].trim() : '', err, decoded };
}

function printTable(rows) {
  const head = ['filename', 'duration_s', 'peak', 'rms'];
  const body = rows.map((r) => [
    r.name,
    r.duration.toFixed(3),
    r.peak.toFixed(4),
    r.rms.toFixed(4),
  ]);
  const widths = head.map((h, i) =>
    Math.max(h.length, ...body.map((b) => b[i].length)),
  );
  const line = (c) => c.map((v, i) => v.padEnd(widths[i])).join('  ');
  console.log(line(head));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const b of body) console.log(line(b));
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`output dir: ${OUT_DIR}`);

  // 1. music
  const t0 = Date.now();
  const info = renderMusic();
  const bgmWav = path.join(OUT_DIR, 'background-music.wav');
  writeWav(bgmWav, L, R);
  console.log(`music rendered in ${Date.now() - t0} ms (pre-clip peak ${info.preClipPeak.toFixed(3)})`);

  // 2. sfx
  for (const spec of SFX_SPECS) {
    const { l, r } = spec.make();
    if (check(l.length === Math.round(spec.dur * SR), `${spec.file}: length mismatch`)) {
      finalizeSfx(l, r, { releaseMs: spec.releaseMs });
      writeWav(path.join(OUT_DIR, spec.file), l, r);
    }
  }

  // 3. mp3
  const mp3Path = path.join(OUT_DIR, 'background-music.mp3');
  encodeMp3(bgmWav, mp3Path);

  // 4. verify everything
  const files = [
    { path: bgmWav, required: 45.0 },
    ...SFX_SPECS.map((s) => ({ path: path.join(OUT_DIR, s.file), required: s.dur })),
  ];
  const rows = verify(files);
  const mp3 = verifyMp3(mp3Path);

  console.log('');
  printTable(rows);
  console.log('');
  console.log(`mp3 probe (ffmpeg): status=${mp3.status}, header duration=${mp3.duration.toFixed(3)} s`);
  console.log(`  ${mp3.err.split('\n').find((l) => /Duration:/.test(l)) || ''}`.trimEnd());
  console.log(`  ${mp3.stream}`);
  if (mp3.decoded.frames) {
    console.log(
      `  decoded stream: ${mp3.decoded.duration.toFixed(3)} s, ` +
        `final 2 ms non-zero samples=${mp3.decoded.tailBad} (max ${mp3.decoded.tailMax}/32768)`,
    );
    check(
      Math.abs(mp3.decoded.duration - 45) <= 0.3,
      `mp3 decoded duration ${mp3.decoded.duration.toFixed(3)} s not ≈45 s`,
    );
    check(
      mp3.decoded.tailMax <= 64,
      `mp3 decoded tail not silent: max ${mp3.decoded.tailMax}/32768 in the final 2 ms`,
    );
  }
  console.log('');

  if (failures.length) {
    console.error(`FAILED (${failures.length}):`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exitCode = 1;
    return;
  }
  console.log(`ALL CHECKS PASSED (${rows.length} wav files + mp3 probe)`);
}

main();
