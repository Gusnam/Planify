import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame} from 'remotion';
import {COPY} from '../config/brand';
import {INSIGHTS, SHOT} from '../config/assets';
import {Crop, panelShadow} from '../components/FloatingPanel';
import {PaperBg} from '../components/Backgrounds';
import {Phrase} from '../components/Typography';
import {easeInOut, seg} from '../components/Transitions';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

type P = {x: number; y: number; w: number; h: number; rot: number; seed: number};

/** Per-format layout: real panel crops floating with depth, then converging. */
const LAY = {
  v: {
    lines: [250, 370],
    size: 86,
    center: {x: 540, y: 960},
    stats: {x: 70, y: 520, w: 940, h: (940 * 426) / 706, rot: -1, seed: 1.1} as P,
    week: {x: 470, y: 1160, w: 560, h: (560 * 457) / 522, rot: 1.4, seed: 2.7} as P,
    back: {w: 1500, h: (1500 * 900) / 1600},
  },
  h: {
    lines: [95, 205],
    size: 100,
    center: {x: 960, y: 540},
    stats: {x: 170, y: 340, w: 1040, h: (1040 * 426) / 706, rot: -0.8, seed: 1.1} as P,
    week: {x: 1250, y: 560, w: 560, h: (560 * 457) / 522, rot: 1.4, seed: 2.7} as P,
    back: {w: 2400, h: (2400 * 900) / 1600},
  },
} as const;

/**
 * SCENE 05 — KNOW WHERE YOUR TIME GOES  (00:27–00:35 · frames 810–1049)
 *
 * The real insights page sits ghosted behind its own two structural panels,
 * lifted out as separate depth layers (real pixels only — every number on
 * screen is the app's own). The camera drifts through them, then everything
 * converges on the centre and clears the stage for the brand.
 */
export const Scene05Focus: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const L = v ? LAY.v : LAY.h;

  const enter = seg(lf, 0, 20, 0, 1, easeInOut);
  const drift = (seed: number) => ({
    x: Math.sin(lf * 0.034 + seed) * 11,
    y: Math.cos(lf * 0.027 + seed * 1.6) * 8,
    r: Math.sin(lf * 0.024 + seed) * 0.5,
  });

  /** converge: every layer travels to the frame centre and dissolves */
  const conv = seg(lf, 160, 230, 0, 1, easeInOut);
  const fade = (p: P) => ({
    dx: (L.center.x - (p.x + p.w / 2)) * conv,
    dy: (L.center.y - (p.y + p.h / 2)) * conv,
    s: 1 - conv * 0.5,
    o: 1 - conv,
  });

  const backOp = interpolate(lf, [0, 24, 150, 200], [0, 0.15, 0.15, 0], clamp);
  const textOut = seg(lf, 140, 164, 1, 0, easeInOut);

  const layer = (p: P, rect: typeof INSIGHTS.focusStats, src: string) => {
    const d = drift(p.seed);
    const c = fade(p);
    return (
      <div
        style={{
          position: 'absolute',
          left: p.x,
          top: p.y,
          width: p.w,
          height: p.h,
          opacity: enter * c.o,
          transform: `translate(${d.x + c.dx}px, ${d.y + c.dy}px) rotate(${p.rot + d.r - p.rot * conv}deg) scale(${c.s})`,
          transformOrigin: 'center',
          filter: panelShadow,
        }}
      >
        <Crop src={src} rect={rect} k={p.w / rect.w} style={{position: 'absolute', left: 0, top: 0}} />
      </div>
    );
  };

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <PaperBg />

      {/* ghosted context: the whole real insights page */}
      <div
        style={{
          position: 'absolute',
          left: L.center.x - L.back.w / 2,
          top: L.center.y - L.back.h / 2,
          width: L.back.w,
          height: L.back.h,
          opacity: backOp * (1 - conv),
          transform: `scale(${1.12 - seg(lf, 0, 170, 0, 0.08)})`,
          transformOrigin: 'center',
        }}
      >
        <Img src={SHOT.insights} style={{width: '100%', height: '100%'}} />
      </div>

      <AbsoluteFill style={{opacity: textOut}}>
        <Phrase lines={[COPY.s5[0]]} at={12} size={L.size} center style={{left: '50%', top: L.lines[0]}} />
        <Phrase lines={[COPY.s5[1]]} at={30} size={L.size} center style={{left: '50%', top: L.lines[1]}} />
      </AbsoluteFill>

      {layer(L.stats, INSIGHTS.focusStats, SHOT.insights)}
      {layer(L.week, INSIGHTS.weekReview, SHOT.insights)}
    </AbsoluteFill>
  );
};
