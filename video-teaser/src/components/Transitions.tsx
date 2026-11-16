import React from 'react';
import {Easing, interpolate, useCurrentFrame} from 'remotion';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** Signature entrance easing of the teaser. */
export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
/** Camera / exit easing. */
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** interpolate with clamped edges. */
export const seg = (
  frame: number,
  from: number,
  to: number,
  a = 0,
  b = 1,
  easing?: (t: number) => number
): number => interpolate(frame, [from, to], [a, b], {...clamp, easing});

/** Impact flash — full-frame paper blink used on hard cuts. */
export const Flash: React.FC<{at: number; dur?: number; color?: string; peak?: number}> = ({
  at,
  dur = 8,
  color = '#FFFDF7',
  peak = 0.95,
}) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [at, at + 2, at + dur], [peak, peak, 0], {...clamp, easing: Easing.out(Easing.quad)});
  if (o <= 0.002) return null;
  return (
    <div style={{position: 'absolute', inset: 0, background: color, opacity: o, pointerEvents: 'none'}} />
  );
};

/**
 * Match-cut helper: measures how "much" of a transition has played.
 * Returns 0..1 across [at, at+dur].
 */
export const progress = (frame: number, at: number, dur: number, easing?: (t: number) => number) =>
  interpolate(frame, [at, at + dur], [0, 1], {...clamp, easing});
