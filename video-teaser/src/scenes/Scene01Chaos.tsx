import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {COPY} from '../config/brand';
import {deskGeom, DeskScene, zoomAt} from '../components/DeskScene';
import {Grain, Vignette} from '../components/Backgrounds';
import {WordHit} from '../components/Typography';

/**
 * SCENE 01 — THE OVERLOAD  (00:00–00:06 · frames 0–179)
 *
 * Overhead desk, camera accelerating into the laptop while four paper-label
 * words punch in on the beat and phone notifications stack up around the
 * frame. Two hard "close-up cuts" (crash-zoom punches) break the push so the
 * edit reads fast. Ends one frame from the freeze.
 */

/** fast close-up cuts — instant scale jumps, then back to the push */
const punch = (lf: number): number => {
  if (lf >= 122 && lf < 130) return 1.2;
  if (lf >= 152 && lf < 160) return 1.13;
  return 1;
};

export const Scene01Chaos: React.FC<{v: boolean}> = ({v}) => {
  const lf = useCurrentFrame();
  const g = deskGeom(v);

  const words: Array<{text: string; at: number; out: number; big?: boolean; shake?: boolean; rot: number}> = [
    {text: COPY.s1[0], at: 16, out: 36, rot: -2.5},
    {text: COPY.s1[1], at: 46, out: 66, rot: 2},
    {text: COPY.s1[2], at: 76, out: 96, rot: -1.5},
    {text: COPY.s1[3], at: 106, out: 166, big: true, shake: true, rot: 2.5},
  ];

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <DeskScene v={v} t={lf} zoom={zoomAt(lf) * punch(lf)} />

      {/* closing-in vignette as the camera accelerates */}
      <Vignette strength={0.18 + (lf / 179) * 0.16} />
      <Grain opacity={0.05} />

      {words.map((w) => (
        <WordHit
          key={w.text}
          text={w.text}
          at={w.at}
          out={w.out}
          size={w.big ? g.word.sizeBig : g.word.size}
          chip
          shake={w.shake ?? false}
          rotate={w.rot}
          center
          style={{left: g.word.x, top: g.word.y}}
        />
      ))}
    </AbsoluteFill>
  );
};
