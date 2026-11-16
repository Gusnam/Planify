import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame} from 'remotion';
import {C, COPY} from '../config/brand';
import {SHOT} from '../config/assets';
import {barH, lerpRect, slotScreen} from '../config/layout';
import {deskGeom, DeskScene, zoomRect} from '../components/DeskScene';
import {BrowserFrame} from '../components/BrowserFrame';
import {Grain, PaperBg, Vignette} from '../components/Backgrounds';
import {Phrase} from '../components/Typography';
import {easeInOut, seg} from '../components/Transitions';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
/**
 * SCENE 02 — THE INTERRUPTION  (00:06–00:11 · frames 180–329)
 *
 * Everything freezes: the desk is held on its last frame and a dark wash
 * settles over it. "THERE'S A BETTER WAY." lands on the black laptop screen.
 * Then the REAL Planify dashboard powers on inside the screen (centre-out
 * wipe), the desk falls away, and the screen pulls back into the floating
 * browser slot that scenes 3 and 4 continue from — one continuous object.
 */
export const Scene02Introduction: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const g = deskGeom(v);

  /** the frozen desk, exactly where scene 1 left it */
  const stageScreen = zoomRect(g.screenInner, 179, v);

  /** quiet wash: the shot goes dark and still, then lifts as the product appears */
  const wash = interpolate(lf, [0, 28, 76, 102], [0, 0.78, 0.78, 0], clamp);
  const deskOpacity = interpolate(lf, [76, 102], [1, 0], clamp);

  /** the dashboard powers on inside the laptop screen */
  const on = seg(lf, 56, 78, 0, 1);
  const wipe = `${(1 - on) * 50}%`;

  /** laptop screen → floating browser slot */
  const morph = seg(lf, 80, 110, 0, 1, easeInOut);
  const scr = lerpRect(stageScreen, slotScreen(v), morph);
  const bh = barH(scr.w);
  const barOp = seg(lf, 86, 106);

  /** statement */
  const textOut = seg(lf, 48, 57, 1, 0, easeInOut);

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <PaperBg />

      {/* frozen desk */}
      <AbsoluteFill style={{opacity: deskOpacity}}>
        <DeskScene v={v} t={179} />
      </AbsoluteFill>

      {/* the quiet wash */}
      <AbsoluteFill style={{backgroundColor: '#0B0A08', opacity: wash}} />

      {/* real Planify UI: power-on wipe, then pull back into the browser slot */}
      {lf >= 56 ? (
        <div style={{position: 'absolute', left: scr.x, top: scr.y - bh}}>
          <BrowserFrame width={scr.w} barOpacity={barOp}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: C.card,
                clipPath: `inset(0 ${wipe} 0 ${wipe})`,
                transform: `scale(${1.03 - on * 0.03})`,
                transformOrigin: 'center',
              }}
            >
              <Img src={SHOT.dashboard} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
            </div>
          </BrowserFrame>
        </div>
      ) : null}

      {/* the statement, paper-on-black */}
      <AbsoluteFill style={{opacity: textOut, transform: `scale(${1 + (1 - textOut) * 0.05})`}}>
        <Phrase
          lines={[COPY.s2[0], COPY.s2[1]]}
          at={14}
          gap={13}
          size={v ? 92 : 108}
          color={C.paper}
          center
          style={{left: v ? 540 : 960, top: v ? 690 : 320}}
        />
      </AbsoluteFill>

      <Vignette strength={0.34 - morph * 0.18} />
      <Grain opacity={0.05} />
    </AbsoluteFill>
  );
};
