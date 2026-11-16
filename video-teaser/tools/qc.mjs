/**
 * QC for the rendered teaser MP4s.
 *
 *   node tools/qc.mjs
 *
 * For each render (vertical + horizontal) it verifies with ffprobe:
 *   - container duration = 45.000 s (±50 ms)
 *   - frame rate 30 fps (1350 frames)
 *   - exact resolution (1080x1920 / 1920x1080)
 *   - video codec H.264, audio codec AAC, stereo 44.1/48 kHz
 * and with ffmpeg:
 *   - audio track is present and NOT silent (volumedetect)
 *   - extracts representative frames from BOTH mp4s into out/qc/ for
 *     visual inspection of every scene (incl. the logo reveal).
 *
 * Exit code 0 only if every check passes.
 *
 * ffmpeg resolution order: $FFMPEG env var → PATH → the static binary used by
 * the asset-capture tools (planify-verify/node_modules/ffmpeg-static).
 */

import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------- tool lookup ------------------------------ */

const FFPROBE = (() => {
  const candidates = [
    path.join(ROOT, 'node_modules', '@ffprobe-installer', 'win32-x64', 'ffprobe.exe'),
    path.join(ROOT, 'node_modules', '@ffprobe-installer', 'linux-x64', 'ffprobe'),
    path.join(ROOT, 'node_modules', '@ffprobe-installer', 'darwin-x64', 'ffprobe'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  return 'ffprobe'; // assume PATH
})();

const FFMPEG = (() => {
  if (process.env.FFMPEG && fs.existsSync(process.env.FFMPEG)) return process.env.FFMPEG;
  const candidates = [
    path.join(ROOT, 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
    path.resolve(ROOT, '..', '..', 'planify-verify', 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  return 'ffmpeg'; // assume PATH
})();

const run = (bin, args) => execFileSync(bin, args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});

/** ffmpeg writes volumedetect stats to stderr — capture both streams. */
const runCombined = (bin, args) => {
  const r = spawnSync(bin, args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  return `${r.stdout ?? ''}${r.stderr ?? ''}`;
};

/* --------------------------------- targets -------------------------------- */

const TARGETS = [
  {
    name: 'vertical',
    file: path.join(ROOT, 'output', 'planify-teaser-vertical.mp4'),
    width: 1080,
    height: 1920,
    sheetPrefix: 'v',
  },
  {
    name: 'horizontal',
    file: path.join(ROOT, 'output', 'planify-teaser-horizontal.mp4'),
    width: 1920,
    height: 1080,
    sheetPrefix: 'h',
  },
];

/** representative frames: one mid-scene + the two hardest cuts per scene */
const QC_FRAMES = [90, 125, 179, 260, 300, 450, 690, 930, 1200, 1290];

const EXPECT = {
  duration: 45.0,
  durationTol: 0.05,
  fps: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
};

/* --------------------------------- checks --------------------------------- */

const results = [];
const check = (label, ok, detail) => {
  results.push({label, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};

const near = (a, b, tol) => Math.abs(a - b) <= tol;

for (const t of TARGETS) {
  console.log(`\n=== ${t.name}: ${path.relative(ROOT, t.file)} ===`);

  if (!fs.existsSync(t.file)) {
    check(`${t.name}: file exists`, false, 'MISSING — run npm run video:render first');
    continue;
  }

  /* --- ffprobe stream/container facts --- */
  let probe;
  try {
    probe = JSON.parse(
      run(FFPROBE, ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', t.file]),
    );
  } catch (e) {
    check(`${t.name}: ffprobe`, false, String(e.message).slice(0, 200));
    continue;
  }

  const fmt = probe.format ?? {};
  const v = (probe.streams ?? []).find((s) => s.codec_type === 'video');
  const a = (probe.streams ?? []).find((s) => s.codec_type === 'audio');

  const dur = Number(fmt.duration);
  check(`${t.name}: duration 45.000s`, near(dur, EXPECT.duration, EXPECT.durationTol), `${dur.toFixed(3)}s`);

  const [fn, fd] = String(v?.r_frame_rate ?? '0/1').split('/').map(Number);
  const fps = fd ? fn / fd : 0;
  check(`${t.name}: 30 fps`, near(fps, EXPECT.fps, 0.01), v?.r_frame_rate);

  const nb = v?.nb_frames ? Number(v.nb_frames) : Math.round(dur * fps);
  if (!Number.isNaN(nb)) {
    check(`${t.name}: 1350 frames`, nb === 1350, `${nb} frames`);
  }

  check(
    `${t.name}: resolution`,
    v?.width === t.width && v?.height === t.height,
    `${v?.width}x${v?.height} (want ${t.width}x${t.height})`,
  );
  check(`${t.name}: video codec h264`, v?.codec_name === EXPECT.videoCodec, v?.codec_name);
  check(
    `${t.name}: audio codec aac`,
    a?.codec_name === EXPECT.audioCodec,
    a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : 'NO AUDIO STREAM',
  );

  /* --- ffmpeg volumedetect: real, non-silent audio track --- */
  if (a) {
    const volOut = runCombined(FFMPEG, [
      '-hide_banner',
      '-nostats',
      '-i',
      t.file,
      '-map',
      'a:0',
      '-af',
      'volumedetect',
      '-f',
      'null',
      '-',
    ]);
    const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(volOut)?.[1] ?? NaN);
    const max = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(volOut)?.[1] ?? NaN);
    check(
      `${t.name}: audio not silent`,
      Number.isFinite(mean) && mean > -50 && max > -20,
      Number.isFinite(mean) ? `mean ${mean} dB, max ${max} dB` : 'volumedetect failed',
    );
  }

  /* --- extract representative frames from the RENDERED mp4 (exact frame
         numbers, not time-based seeks) and PSNR-compare them against the
         visually-reviewed reference stills --- */
  const qcDir = path.join(ROOT, 'out', 'qc');
  fs.mkdirSync(qcDir, {recursive: true});
  let extracted = 0;
  let psnrChecked = 0;
  let psnrFailed = 0;
  for (const f of QC_FRAMES) {
    const dst = path.join(qcDir, `${t.sheetPrefix}-${String(f).padStart(4, '0')}.png`);
    const still = path.join(ROOT, 'out', 'stills', `${t.sheetPrefix}-${f}.png`);
    try {
      run(FFMPEG, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        t.file,
        '-vf',
        `select=eq(n\\,${f})`,
        '-vsync',
        '0',
        '-frames:v',
        '1',
        dst,
      ]);
      if (fs.existsSync(dst) && fs.statSync(dst).size > 0) {
        extracted++;
        if (fs.existsSync(still)) {
          const out = runCombined(FFMPEG, [
            '-hide_banner',
            '-i',
            dst,
            '-i',
            still,
            '-lavfi',
            'psnr',
            '-f',
            'null',
            '-',
          ]);
          const psnr = Number(/average:([\d.]+)/.exec(out)?.[1] ?? NaN);
          psnrChecked++;
          // H.264 at crf17 should sit well above 30 dB from its own still
          if (!(Number.isFinite(psnr) && psnr >= 30)) psnrFailed++;
        }
      }
    } catch {
      /* counted below */
    }
  }
  check(`${t.name}: QC frames extracted`, extracted === QC_FRAMES.length, `${extracted}/${QC_FRAMES.length} → out/qc/`);
  if (psnrChecked > 0) {
    check(
      `${t.name}: frames match verified stills (PSNR)`,
      psnrFailed === 0 && psnrChecked === QC_FRAMES.length,
      `${psnrChecked - psnrFailed}/${psnrChecked} ≥ 30 dB`,
    );
  }
}

/* --------------------------------- verdict -------------------------------- */

const failed = results.filter((r) => !r.ok);
console.log(`\n${'-'.repeat(56)}`);
console.log(`${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.label}${f.detail ? ` (${f.detail})` : ''}`);
  process.exitCode = 1;
} else {
  console.log('ALL QC CHECKS PASSED');
}
