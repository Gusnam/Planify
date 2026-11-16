# Planify — 45-Second Brand Teaser (Remotion)

A production module that renders the official Planify teaser in **both** formats
from one deterministic timeline:

| Composition | Resolution | Aspect | Script |
|---|---|---|---|
| `PlanifyTeaserVertical` | 1080 × 1920 | 9:16 | `npm run video:render:vertical` |
| `PlanifyTeaserHorizontal` | 1920 × 1080 | 16:9 | `npm run video:render:horizontal` |

- **45.000 s exactly · 30 fps · 1350 frames · MP4 (H.264 + AAC)**
- Six scenes on fixed absolute cuts (see timeline below)
- Every product visual is a **real capture** of the running Planify app — no
  drawn or invented interface, no text-approximated logo
- Fully deterministic: frame-based animation, no `Math.random`, no network
  access during render — two renders of the same commit are identical

This folder is **isolated** from the Planify application itself: it has its own
`package.json`, lockfile and `node_modules/`. The app is never modified.

---

## Requirements

- Node.js ≥ 18 (developed on v24.21.0)
- npm ≥ 10
- Windows/macOS/Linux (commands below are shown for PowerShell)

## Install

```powershell
cd C:\Users\Hp\Desktop\Planify\video-teaser
npm install
```

> The bundled `.npmrc` sets `script-shell=cmd` so npm lifecycle scripts work on
> Windows regardless of the global npm configuration.

## Commands

```powershell
# Type-check only
npm run video:check

# Remotion Studio (live preview, scrubbing, both compositions) — http://localhost:3210
npm run video:preview

# Render BOTH MP4s (output/planify-teaser-vertical.mp4 + output/planify-teaser-horizontal.mp4)
npm run video:render

# Render one format
npm run video:render:vertical
npm run video:render:horizontal

# Regenerate the music bed + SFX (deterministic, seed 1337)
npm run video:audio

# QC the rendered MP4s (ffprobe + volumedetect + frame extraction)
npm run video:qc
```

### Rendering on another machine

Renders need **no network**. After `npm install`, both renders and the QC run
entirely offline.

---

## Timeline (30 fps, absolute frames)

| Scene | Frames | Time | Copy |
|---|---|---|---|
| 01 · The Overload | 0–179 | 00:00–00:06 | ASSIGNMENTS. / DEADLINES. / MEETINGS. / AGAIN? |
| 02 · The Interruption | 180–329 | 00:06–00:11 | THERE'S A BETTER WAY. |
| 03 · Kanban | 330–569 | 00:11–00:19 | EVERY ASSIGNMENT. / UNDER CONTROL. |
| 04 · Calendar & Booking | 570–809 | 00:19–00:27 | YOUR TIME. / YOUR SCHEDULE. |
| 05 · Focus Analytics | 810–1049 | 00:27–00:35 | KNOW WHERE / YOUR TIME GOES. |
| 06 · Brand Reveal | 1050–1349 | 00:35–00:45 | LESS CHAOS. / MORE PROGRESS. / ONE PLACE. ONE PLAN. PLANIFY. / MEET PLANIFY. |

The single source of truth is `src/config/timeline.ts` (scene bounds, music
trim, SFX placements). Copy lives in `src/config/brand.ts`; brand colors and
fonts come from the real site (`src/config/brand.ts`).

## Structure

```
video-teaser/
├── src/
│   ├── index.ts              Remotion entry point
│   ├── fonts.ts              local woff2 loading (FontFace + delayRender)
│   ├── Root.tsx              both Compositions (V + H)
│   ├── PlanifyTeaser.tsx     sequences the six scenes + audio tracks
│   ├── components/           typography, browser frame, desk stage, transitions, SFX
│   ├── scenes/               Scene01 … Scene06
│   └── config/               brand · timeline · assets · layout (all shared constants)
├── public/assets/
│   ├── screenshots/          real full-page captures (1600×900) of the running app
│   ├── panels/               real UI crops (kanban card, chart panels)
│   ├── logo/                 real Planify lockup (flat capture + alpha-keyed variant)
│   ├── fonts/                latin-subset variable woff2 (Archivo, Fraunces)
│   ├── audio/                generated music bed + SFX (see below)
│   └── rects.json            measured element rects from the capture session
├── tools/
│   ├── generate-audio.mjs    original music/SFX synth (pure Node, deterministic)
│   ├── fetch-fonts.js        font subset fetcher
│   └── qc.mjs                render QC (ffprobe / volumedetect / frame extraction)
├── out/                      stills, contact sheets, QC frames — never committed
└── output/                   rendered MP4s — never committed (release artifacts)
```

## Asset provenance (zero fabricated interface)

- **Screenshots / panels** — captured from the *running* Planify application
  during the capture session (`planify-verify/capture-teaser-assets.js`,
  server on `127.0.0.1:8124`). Full-page captures are 1600×900; element rects
  are recorded in `public/assets/rects.json`.
- **Logo** — the real lockup captured at 3×.
  `planify-lockup.png` is the faithful flat capture (`#EFEADF` background);
  `planify-lockup-alpha.png` is the same pixels with the flat background keyed
  to alpha (`ffmpeg colorkey=0xEFEADF:0.035:0.05`, verified: background fully
  transparent, mark fully opaque) so it composites on any surface.
  The composition uses the alpha variant (`src/config/assets.ts`).
- **Fonts** — latin-subset variable woff2 files served locally via
  `staticFile` + `FontFace`/`delayRender` (no network during render).
- **Kanban move animation** — layered real pixels: `kanban-base.png` (the real
  board with one card hidden) + the real card crop flying the exact 417 px the
  real drag travelled, crossfading into `kanban-after.png` (the real post-drop
  state: toast visible, badges recomputed). The flier lands pixel-exact on the
  real drop position, so the join is invisible.
- **Scene 1–2 desk stage** — a designed CSS motion-graphics flat-lay, i.e.
  *art direction for the problem half of the story*, deliberately not product
  UI. A live-action photographic plate was **not** produced (image-generation
  credits unavailable) — see “Not completed” in the delivery report.
  The laptop screen in scene 2 powers on with the **real dashboard capture**.
- **Inspiration** — pacing/energy reference only (Duolingo-style punch).
  No mascot, no third-party logo, no copied characters. Planify has no mascot;
  the product UI is the main character.

## Audio

`tools/generate-audio.mjs` synthesizes the full soundtrack from scratch
(pure Node buffer math, `mulberry32(1337)` — zero `Math.random`, byte-identical
across runs):

- `background-music.wav` — 45.000 s, original composition, section energy arc
  mapped to the six scenes (chaos → freeze → groove → lift → build → payoff → outro)
- SFX (exact durations): `typing` 2.000 s · `notification` 0.350 s ·
  `tick` 0.160 s · `whoosh` 1.200 s · `impact` 1.600 s · `cardclick` 0.140 s ·
  `riser` 2.000 s · `reveal` 2.400 s · `final-hit` 2.000 s
- All WAVs end in exact digital silence; `background-music.mp3` is the
  reference encode used for QC.

SFX placements are declared in `src/config/timeline.ts` and locked to the
picture: card clicks land on the kanban drag, the riser covers the scene-5
converge, `final-hit` on the scene-6 cut, `reveal` on the logo spring-in.

The large WAV is **not committed** — it regenerates with `npm run video:audio`
(byte-identical). The MP4 renders use it directly from `public/assets/audio/`.

## QC

`npm run video:qc` verifies **both** rendered MP4s:

1. duration 45.000 s (±50 ms)
2. 30 fps / 1350 frames
3. exact resolution per format
4. H.264 video + AAC audio
5. audio present and non-silent (`volumedetect`)
6. extracts representative frames from *both* renders into `out/qc/`
   (scene midpoints + the hardest cuts + the logo reveal) for visual inspection
7. PSNR-compares every extracted frame against the visually-reviewed
   reference stills (≥ 30 dB proves the MP4 matches the reviewed frames)

Exit code is non-zero if any check fails.

## Release-artifact workflow (git policy)

**Never commit** (`.gitignore`): `node_modules/`, `output/`, `out/`,
`public/assets/audio/background-music.wav`, and `package-lock.json`
(repo-wide policy in the root `.gitignore`; all runtime-critical dependencies
in this module are pinned to exact versions in `package.json`, so installs stay
reproducible without the lockfile).

Rendered MP4s are **release artifacts**: they live in `output/`, are attached
to a GitHub Release / delivered out-of-band, and are re-renderable from a clean
checkout with `npm install && npm run video:render && npm run video:qc`.
Renders are never deleted silently — replacing an artifact means re-rendering
and re-running QC first.

When committing this module, stage **explicit paths only** (never `git add -A`):

```powershell
git add video-teaser/package.json video-teaser/tsconfig.json `
        video-teaser/remotion.config.ts video-teaser/.npmrc video-teaser/.gitignore `
        video-teaser/README.md video-teaser/src video-teaser/tools `
        video-teaser/public/assets/screenshots video-teaser/public/assets/panels `
        video-teaser/public/assets/logo video-teaser/public/assets/fonts `
        video-teaser/public/assets/rects.json video-teaser/public/assets/audio `
        -- ':!video-teaser/public/assets/audio/background-music.wav'
```
