import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame} from 'remotion';
import {C, COPY} from '../config/brand';
import {CARD, KANBAN, SHOT} from '../config/assets';
import {PRODUCT_TEXT, slotFrame, slotScreen} from '../config/layout';
import {BrowserFrame} from '../components/BrowserFrame';
import {PaperBg} from '../components/Backgrounds';
import {Phrase} from '../components/Typography';
import {easeInOut, seg} from '../components/Transitions';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/**
 * SCENE 03 — EVERY ASSIGNMENT, UNDER CONTROL  (00:11–00:19 · frames 330–569)
 *
 * The real Planify Kanban board, floating. A REAL card ("Prepare Unix lab
 * report") is lifted out of the base capture, flown 417 px into "In progress"
 * and crossfaded into the real post-drop capture — which carries the genuine
 * toast and recomputed column badges. Because the flier lands pixel-exact on
 * where the real drop put it, the join is invisible.
 */
export const Scene03Kanban: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const scr = slotScreen(v);
  const fr = slotFrame(v);
  const k = scr.w / 1600; // capture → screen display scale

  /** gentle float that starts at exactly 0 so it matches scene 2's static slot */
  const floatY = Math.sin(lf * 0.05) * 5;
  const breathe = 1 + Math.sin(lf * 0.045 + 1.2) * 0.006;

  /** the card flight: local 90 → 150 (abs 420 → 480, on the two card clicks) */
  const fly = seg(lf, 90, 150, 0, 1, easeInOut);
  const dx = (KANBAN.dst.x - KANBAN.src.x) * k * fly;
  const dy = (KANBAN.dst.y - KANBAN.src.y) * k * fly - Math.sin(fly * Math.PI) * 26 * k;

  /** real post-drop state crossfades in exactly when the flier lands */
  const after = seg(lf, 150, 166);
  const flierVisible = lf < 166;

  /** soft accent highlight over the real destination column while it flies */
  const hl = Math.min(seg(lf, 96, 112), 1 - seg(lf, 152, 168));

  const textOut = seg(lf, 196, 220, 1, 0, easeInOut);
  const exit = seg(lf, 206, 240, 0, 1, easeInOut);

  const t = PRODUCT_TEXT[v ? 'v' : 'h'];

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <PaperBg />

      {/* typography */}
      <AbsoluteFill style={{opacity: textOut}}>
        <Phrase lines={[COPY.s3[0]]} at={10} size={t.size} center style={{left: '50%', top: t.line1}} />
        <Phrase lines={[COPY.s3[1]]} at={26} size={t.size} center style={{left: '50%', top: t.line2}} />
      </AbsoluteFill>

      {/* the floating product */}
      <AbsoluteFill
        style={{
          opacity: 1 - exit,
          transform: `translateY(${floatY}px) scale(${breathe + exit * 0.4})`,
          transformOrigin: 'center',
        }}
      >
        <div style={{position: 'absolute', left: fr.x, top: fr.y}}>
          <BrowserFrame width={scr.w}>
            <div style={{position: 'absolute', inset: 0, overflow: 'hidden'}}>
              {/* base: real board with the flier card hidden */}
              <Img src={SHOT.kanbanBase} style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}} />

              {/* accent highlight over the real "In progress" column */}
              {hl > 0.01 ? (
                <div
                  style={{
                    position: 'absolute',
                    left: KANBAN.progressCol.x * k,
                    top: KANBAN.progressCol.y * k,
                    width: KANBAN.progressCol.w * k,
                    height: KANBAN.progressCol.h * k,
                    borderRadius: 14,
                    background: `rgba(31,111,80,${0.14 * hl})`,
                    border: `${Math.max(2, 3 * k)}px solid rgba(31,111,80,${0.55 * hl})`,
                    boxShadow: `0 0 ${40 * k}px rgba(31,111,80,${0.4 * hl})`,
                  }}
                />
              ) : null}

              {/* real post-drop state (toast + recomputed badges) */}
              {after > 0 ? (
                <Img
                  src={SHOT.kanbanAfter}
                  style={{position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: after}}
                />
              ) : null}

              {/* the real card — sitting in "To do", then flying to "In progress" */}
              {flierVisible ? (
                <Img
                  src={CARD}
                  style={{
                    position: 'absolute',
                    left: KANBAN.src.x * k,
                    top: KANBAN.src.y * k,
                    width: KANBAN.src.w * k,
                    height: KANBAN.src.h * k,
                    transform: `translate(${dx}px, ${dy}px) scale(${1 + Math.sin(fly * Math.PI) * 0.03})`,
                    transformOrigin: 'center',
                    filter: `drop-shadow(0 ${10 + Math.sin(fly * Math.PI) * 16}px ${18 + Math.sin(fly * Math.PI) * 26}px rgba(28,26,21,${0.3 + Math.sin(fly * Math.PI) * 0.18}))`,
                  }}
                />
              ) : null}
            </div>
          </BrowserFrame>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
