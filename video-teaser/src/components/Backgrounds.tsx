import React from 'react';
import {AbsoluteFill} from 'remotion';
import {C} from '../config/brand';

/** Deterministic SVG grain (no randomness — same pixels every render). */
const NOISE =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E")`;

export const Grain: React.FC<{opacity?: number}> = ({opacity = 0.05}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      backgroundImage: NOISE,
      opacity,
      mixBlendMode: 'multiply',
      pointerEvents: 'none',
    }}
  />
);

export const Vignette: React.FC<{strength?: number}> = ({strength = 0.18}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      background: `radial-gradient(ellipse at 50% 48%, rgba(20,19,15,0) 52%, rgba(20,19,15,${strength}) 100%)`,
      pointerEvents: 'none',
    }}
  />
);

/**
 * The product's own material: warm paper with two soft accent washes.
 * `frame` adds the hairline inset rule (used on the brand outro).
 */
export const PaperBg: React.FC<{frame?: boolean; washes?: boolean}> = ({frame = false, washes = true}) => (
  <AbsoluteFill style={{backgroundColor: C.paper}}>
    {washes ? (
      <>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'radial-gradient(90% 70% at 88% -8%, rgba(31,111,80,0.16), rgba(31,111,80,0) 62%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'radial-gradient(70% 60% at -6% 104%, rgba(43,95,158,0.10), rgba(43,95,158,0) 60%)',
          }}
        />
      </>
    ) : null}
    {frame ? (
      <div
        style={{
          position: 'absolute',
          inset: 26,
          border: `1px solid ${C.rule}`,
          borderRadius: 28,
          opacity: 0.9,
        }}
      />
    ) : null}
    <Grain opacity={0.045} />
  </AbsoluteFill>
);

/** Dark stage used behind digital transitions. */
export const DarkBg: React.FC = () => (
  <AbsoluteFill style={{backgroundColor: C.night}}>
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: 'radial-gradient(70% 55% at 50% 42%, rgba(31,111,80,0.28), rgba(31,111,80,0) 70%)',
      }}
    />
    <div
      style={{
        position: 'absolute',
        inset: 0,
        backgroundImage:
          'repeating-linear-gradient(0deg, rgba(244,240,231,0.045) 0 1px, transparent 1px 96px), repeating-linear-gradient(90deg, rgba(244,240,231,0.045) 0 1px, transparent 1px 96px)',
      }}
    />
    <Grain opacity={0.06} />
  </AbsoluteFill>
);
