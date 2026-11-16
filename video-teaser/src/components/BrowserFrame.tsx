import React from 'react';
import {C} from '../config/brand';

export type BrowserFrameProps = {
  /** width of the SCREENSHOT area (16:9 captures) */
  width: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
  /** override the default drop shadow */
  shadow?: string;
  /** independent opacity for the chrome bar (used when a laptop morphs into a browser) */
  barOpacity?: number;
};

/**
 * Floating browser panel: chrome bar with brand-tinted traffic lights and a
 * 16:9 screen area. Children fill the screen (real Planify captures).
 */
export const BrowserFrame: React.FC<BrowserFrameProps> = ({width, children, style, shadow, barOpacity = 1}) => {
  const barH = Math.max(28, width * 0.05);
  const radius = Math.max(9, width * 0.017);
  const screenH = (width * 9) / 16;
  const dots = [C.rose, C.amber, C.acc];

  return (
    <div
      style={{
        width,
        filter: shadow ?? `drop-shadow(0 28px 64px rgba(28,26,21,0.30))`,
        ...style,
      }}
    >
      <div
        style={{
          height: barH,
          borderRadius: `${radius}px ${radius}px 0 0`,
          background: 'linear-gradient(180deg, #EDE7DA, #E2DBCB)',
          border: `1px solid ${C.rule}`,
          borderBottom: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: barH * 0.3,
          paddingLeft: barH * 0.55,
          opacity: barOpacity,
        }}
      >
        {dots.map((d) => (
          <div
            key={d}
            style={{
              width: barH * 0.3,
              height: barH * 0.3,
              borderRadius: '50%',
              background: d,
              opacity: 0.9,
              boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.25)',
            }}
          />
        ))}
      </div>
      <div
        style={{
          width,
          height: screenH,
          position: 'relative',
          overflow: 'hidden',
          background: C.card,
          border: `1px solid ${C.rule}`,
          borderTop: 'none',
          borderRadius: `0 0 ${radius}px ${radius}px`,
        }}
      >
        {children}
      </div>
    </div>
  );
};

/** Pixel size of the whole frame (chrome + screen). */
export const frameSize = (width: number) => ({
  w: width,
  h: Math.max(28, width * 0.05) + (width * 9) / 16,
  barH: Math.max(28, width * 0.05),
  screenH: (width * 9) / 16,
});
