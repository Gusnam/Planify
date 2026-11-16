import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame} from 'remotion';
import {C, COPY} from '../config/brand';
import {SHOT} from '../config/assets';
import {PRODUCT_TEXT, slotFrame, slotScreen} from '../config/layout';
import {BrowserFrame} from '../components/BrowserFrame';
import {PaperBg} from '../components/Backgrounds';
import {Phrase} from '../components/Typography';
import {easeInOut, seg} from '../components/Transitions';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** soft "tap" ripple on the real calendar grid, on the beat */
const Ripple: React.FC<{at: number; k: number}> = ({at, k}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [at, at + 15], [0, 1], clamp);
  if (p <= 0 || p >= 1) return null;
  const size = (220 + p * 640) * k;
  return (
    <div
      style={{
        position: 'absolute',
        left: '46%',
        top: '54%',
        width: size,
        height: size * 0.72,
        marginLeft: -size / 2,
        marginTop: -size * 0.36,
        borderRadius: '50%',
        border: `${Math.max(2, 4 * k)}px solid rgba(31,111,80,${0.55 * (1 - p)})`,
        background: `radial-gradient(circle, rgba(31,111,80,${0.14 * (1 - p)}) 0%, rgba(31,111,80,0) 70%)`,
        pointerEvents: 'none',
      }}
    />
  );
};

/**
 * SCENE 04 — YOUR TIME, YOUR SCHEDULE  (00:19–00:27 · frames 570–809)
 *
 * Real Planify calendar: month view holds, crossfades to the real week view
 * on the beat, then the whole panel slides aside so the real teacher-booking
 * screen can take the slot. Beats are placed to land on the tick / click /
 * whoosh SFX in config/timeline.ts.
 */
export const Scene04Calendar: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const scr = slotScreen(v);
  const fr = slotFrame(v);
  const k = scr.w / 1600;

  const t = PRODUCT_TEXT[v ? 'v' : 'h'];

  /** entrance: continues the push-through from scene 3 */
  const enter = seg(lf, 0, 18, 0, 1, easeInOut);
  const enterScale = 1.1 - enter * 0.1;

  /** month → week (card click at local 105) */
  const week = seg(lf, 98, 116);

  /** calendar slides out / booking slides in (whoosh at local 148) */
  const swap = seg(lf, 140, 172, 0, 1, easeInOut);
  const settle = 1 + interpolate(lf, [172, 178, 186], [0, 0.016, 0], {...clamp, extrapolateRight: 'clamp'});

  /** push-through exit into scene 5 */
  const exit = seg(lf, 206, 240, 0, 1, easeInOut);

  const textOut = seg(lf, 126, 148, 1, 0, easeInOut);

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <PaperBg />

      <AbsoluteFill style={{opacity: textOut}}>
        <Phrase lines={[COPY.s4[0]]} at={8} size={t.size} center style={{left: '50%', top: t.line1}} />
        <Phrase lines={[COPY.s4[1]]} at={36} size={t.size} center style={{left: '50%', top: t.line2}} />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          opacity: enter * (1 - exit),
          transform: `scale(${enterScale * settle + exit * 0.4})`,
          transformOrigin: 'center',
        }}
      >
        {/* ---- calendar (month → week), slides out to the left ---- */}
        <div
          style={{
            position: 'absolute',
            left: fr.x,
            top: fr.y,
            opacity: 1 - swap,
            transform: `translateX(${-swap * scr.w * 0.55}px) rotate(${-swap * 3}deg)`,
            transformOrigin: 'center',
          }}
        >
          <BrowserFrame width={scr.w}>
            <div style={{position: 'absolute', inset: 0, overflow: 'hidden', background: C.card}}>
              <Img
                src={SHOT.calendarMonth}
                style={{position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 1 - week}}
              />
              <Img
                src={SHOT.calendarWeek}
                style={{position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: week}}
              />
              <Ripple at={15} k={k} />
              <Ripple at={45} k={k} />
              <Ripple at={75} k={k} />
            </div>
          </BrowserFrame>
        </div>

        {/* ---- teacher booking, slides in from the right ---- */}
        {swap > 0 ? (
          <div
            style={{
              position: 'absolute',
              left: fr.x,
              top: fr.y,
              opacity: Math.min(1, swap * 1.6),
              transform: `translateX(${(1 - swap) * scr.w * 0.6}px) rotate(${(1 - swap) * 3}deg)`,
              transformOrigin: 'center',
            }}
          >
            <BrowserFrame width={scr.w}>
              <div style={{position: 'absolute', inset: 0, overflow: 'hidden', background: C.card}}>
                <Img src={SHOT.booking} style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}} />
                <Ripple at={180} k={k} />
              </div>
            </BrowserFrame>
          </div>
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
