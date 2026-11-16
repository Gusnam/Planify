import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {C, COPY} from '../config/brand';
import {LOGO} from '../config/assets';
import {PaperBg, Vignette} from '../components/Backgrounds';
import {CtaPill, Phrase} from '../components/Typography';
import {Flash} from '../components/Transitions';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** Brand end-card layout — deliberately different for each format. */
const LAY = {
  v: {lockY: 500, lockW: 640, l1: 740, l2: 870, support: 1090, cta: 1330, size: 96, supSize: 44, ctaSize: 40},
  h: {lockY: 200, lockW: 700, l1: 410, l2: 540, support: 700, cta: 840, size: 112, supSize: 48, ctaSize: 44},
} as const;

/**
 * SCENE 06 — BRAND REVEAL  (00:35–00:45 · frames 1050–1349)
 *
 * The stage clears on the impact, the REAL Planify lockup springs in on the
 * reveal sound, then the campaign lines land on their own beats and the CTA
 * holds long enough to read. Ends on true silence with the music tail.
 */
export const Scene06BrandReveal: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const {fps} = useVideoConfig();
  const L = v ? LAY.v : LAY.h;
  const lockH = (L.lockW * 84) / 633;

  /** logo lockup — spring in at local frame 6 (reveal.wav @1056) */
  const p = spring({frame: lf - 6, fps, config: {damping: 15, stiffness: 165, mass: 0.85}});
  const lockOp = interpolate(lf, [6, 16], [0, 1], clamp);
  const lockScale = 0.62 + p * 0.38;

  /** clean-up flash on the impact frame */
  const flash = interpolate(lf, [0, 2, 11], [0.55, 0.5, 0], {...clamp, easing: (t) => 1 - t});

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <PaperBg frame />

      {/* impact */}
      {flash > 0.004 ? <AbsoluteFill style={{background: '#FFFDF7', opacity: flash}} /> : null}

      {/* REAL logo lockup (captied from the running app at 3×) */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: L.lockY,
          width: L.lockW,
          height: lockH,
          marginLeft: -L.lockW / 2,
          opacity: lockOp,
          transform: `scale(${lockScale})`,
          transformOrigin: 'center',
        }}
      >
        <Img src={LOGO.lockup} style={{width: '100%', height: '100%', objectFit: 'contain'}} />
      </div>

      {/* campaign lines */}
      <Phrase lines={[COPY.s6[0]]} at={58} size={L.size} center style={{left: '50%', top: L.l1}} />
      <Phrase lines={[COPY.s6[1]]} at={106} size={L.size} center style={{left: '50%', top: L.l2}} />

      {/* supporting message */}
      <Phrase
        lines={[COPY.support]}
        at={166}
        size={L.supSize}
        weight={600}
        tracking="0.14em"
        color={C.muted}
        center
        style={{left: '50%', top: L.support}}
      />

      {/* CTA */}
      <CtaPill text={COPY.cta} at={212} size={L.ctaSize} center style={{left: '50%', top: L.cta}} />

      <Vignette strength={0.10} />
    </AbsoluteFill>
  );
};
