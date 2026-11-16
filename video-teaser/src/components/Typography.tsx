import React from 'react';
import {Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {C, F} from '../config/brand';

/**
 * Kinetic typography system. Every animation is a pure function of the current
 * frame — deterministic across renders. Controlled easing, minimal bounce.
 */

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

type Pos = Omit<React.CSSProperties, 'transform'>;

export type HitProps = {
  text: string;
  /** local frame where the word pops in */
  at: number;
  /** local frame where it pops out (omit to hold) */
  out?: number;
  size: number;
  color?: string;
  family?: string;
  weight?: number;
  /** paper label chip — scene 1 sticker style */
  chip?: boolean;
  /** static tilt (deg) */
  rotate?: number;
  /** decaying wobble for the punchy word */
  shake?: boolean;
  tracking?: string;
  shadow?: boolean;
  /**
   * Anchor the word so its CENTER lands exactly on style.left/style.top
   * (needed to place type on a precise stage coordinate).
   */
  center?: boolean;
  style?: Pos;
};

/** A single word/line that punches in with a spring and (optionally) out. */
export const WordHit: React.FC<HitProps> = ({
  text,
  at,
  out,
  size,
  color = C.ink,
  family = F.sans,
  weight = 700,
  chip = false,
  rotate = 0,
  shake = false,
  tracking = '-0.015em',
  shadow = true,
  center = false,
  style,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const p = spring({frame: frame - at, fps, config: {damping: 13, stiffness: 200, mass: 0.7}});
  let scale = 0.74 + p * 0.26;
  let opacity = interpolate(frame - at, [0, 4], [0, 1], clamp);

  if (out !== undefined) {
    const q = interpolate(frame, [out, out + 7], [0, 1], {...clamp, easing: Easing.in(Easing.quad)});
    scale += q * 0.12;
    opacity *= 1 - q;
  }

  const wobbleAmp = shake
    ? interpolate(frame - at, [0, 12], [0, 1], clamp)
    : 0;
  const wobble = wobbleAmp ? Math.sin((frame - at) * 0.85) * 2.4 * wobbleAmp : 0;

  const inner = (
    <span
      style={{
        display: 'block',
        fontFamily: family,
        fontWeight: weight,
        fontSize: size,
        letterSpacing: tracking,
        lineHeight: 1.02,
        textTransform: 'uppercase',
        whiteSpace: 'nowrap',
        color,
        textShadow: chip || !shadow ? undefined : '0 3px 22px rgba(20,19,15,0.35)',
      }}
    >
      {text}
    </span>
  );

  return (
    <div
      style={{
        position: 'absolute',
        ...style,
        opacity,
        transform: `${center ? 'translate(-50%,-50%) ' : ''}scale(${scale}) rotate(${rotate + wobble}deg)`,
        transformOrigin: 'center',
      }}
    >
      {chip ? (
        <div
          style={{
            background: C.paper,
            border: `1px solid ${C.rule}`,
            borderRadius: 16,
            padding: `${size * 0.16}px ${size * 0.3}px`,
            boxShadow: '0 16px 40px rgba(20,19,15,0.38)',
          }}
        >
          {inner}
        </div>
      ) : (
        inner
      )}
    </div>
  );
};

export type PhraseProps = {
  lines: string[];
  at: number;
  /** frames between lines */
  gap?: number;
  size: number;
  color?: string;
  family?: string;
  weight?: number;
  tracking?: string;
  align?: 'center' | 'left';
  /** anchor the block so its CENTER lands on style.left/style.top */
  center?: boolean;
  style?: Pos;
};

/** Multi-line statement: each line springs in sequence. */
export const Phrase: React.FC<PhraseProps> = ({
  lines,
  at,
  gap = 12,
  size,
  color = C.ink,
  family = F.sans,
  weight = 700,
  tracking = '-0.015em',
  align = 'center',
  center = false,
  style,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  return (
    <div
      style={{
        position: 'absolute',
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'center' ? 'center' : 'flex-start',
        textAlign: align,
        transform: center ? 'translate(-50%,-50%)' : undefined,
        ...style,
      }}
    >
      {lines.map((line, i) => {
        const delay = at + i * gap;
        const p = spring({frame: frame - delay, fps, config: {damping: 15, stiffness: 175, mass: 0.75}});
        return (
          <span
            key={line}
            style={{
              display: 'block',
              fontFamily: family,
              fontWeight: weight,
              fontSize: size,
              letterSpacing: tracking,
              lineHeight: 1.04,
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              color,
              opacity: interpolate(frame - delay, [0, 5], [0, 1], clamp),
              transform: `translateY(${(1 - p) * 44}px) scale(${0.9 + p * 0.1})`,
              textShadow: '0 3px 26px rgba(20,19,15,0.35)',
            }}
          >
            {line}
          </span>
        );
      })}
    </div>
  );
};

export type EyebrowProps = {
  text: string;
  at: number;
  size: number;
  color?: string;
  tracking?: string;
  center?: boolean;
  style?: Pos;
};

/** Small tracked uppercase line (supporting message). */
export const Eyebrow: React.FC<EyebrowProps> = ({text, at, size, color = C.muted, tracking = '0.24em', center = false, style}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [at, at + 16], [0, 1], {...clamp, easing: Easing.bezier(0.22, 1, 0.36, 1)});
  return (
    <div
      style={{
        position: 'absolute',
        fontFamily: F.sans,
        fontWeight: 600,
        fontSize: size,
        letterSpacing: tracking,
        textTransform: 'uppercase',
        color,
        whiteSpace: 'nowrap',
        opacity: p,
        transform: `${center ? 'translate(-50%,-50%) ' : ''}translateY(${(1 - p) * 24}px)`,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

export type CtaProps = {
  text: string;
  at: number;
  size: number;
  /** anchor the pill so its CENTER lands on style.left/style.top */
  center?: boolean;
  style?: Pos;
};

/** Glass CTA pill — mirrors the app's real green button treatment. */
export const CtaPill: React.FC<CtaProps> = ({text, at, size, center = false, style}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const p = spring({frame: frame - at, fps, config: {damping: 14, stiffness: 170, mass: 0.8}});
  const settled = frame > at + 24;
  const breathe = settled ? 1 + Math.sin((frame - at) * 0.11) * 0.014 : 1;
  return (
    <div
      style={{
        position: 'absolute',
        ...style,
        opacity: interpolate(frame - at, [0, 5], [0, 1], clamp),
        transform: `${center ? 'translate(-50%,-50%) ' : ''}scale(${(0.55 + p * 0.45) * breathe})`,
        transformOrigin: 'center',
      }}
    >
      <div
        style={{
          fontFamily: F.sans,
          fontWeight: 700,
          fontSize: size,
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
          color: '#FFFDF7',
          padding: `${size * 0.62}px ${size * 1.35}px`,
          borderRadius: 999,
          background: `linear-gradient(180deg, ${C.accBright}, ${C.acc})`,
          border: '1px solid rgba(255,255,255,0.28)',
          boxShadow:
            '0 22px 54px rgba(31,111,80,0.42), inset 0 1px 0 rgba(255,255,255,0.4), inset 0 -10px 24px rgba(0,0,0,0.12)',
          backdropFilter: 'blur(6px)',
          whiteSpace: 'nowrap',
        }}
      >
        {text}
      </div>
    </div>
  );
};
