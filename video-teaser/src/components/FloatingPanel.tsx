import React from 'react';
import {Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SHOT_SIZE, type Rect} from '../config/assets';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** Perspective stage for 3D panel choreography. */
export const Stage3D: React.FC<{children: React.ReactNode; perspective?: number; style?: React.CSSProperties}> = ({
  children,
  perspective = 1600,
  style,
}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      perspective,
      transformStyle: 'flat',
      ...style,
    }}
  >
    {children}
  </div>
);

/** Gentle spring for panel entrances — controlled, no cartoon bounce. */
export const useEnter = (at: number, config?: {damping: number; stiffness: number; mass?: number}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return spring({frame: frame - at, fps, config: config ?? {damping: 200, stiffness: 110, mass: 1}});
};

export const fade = (frame: number, from: number, to: number, easing?: (t: number) => number) =>
  interpolate(frame, [from, to], [0, 1], {...clamp, easing});

export type CropProps = {
  src: string;
  /** pixel rect inside the 1600×900 capture */
  rect: Rect;
  /** display scale of the capture */
  k: number;
  style?: React.CSSProperties;
  /** extra inner styles (e.g. transform for layer parallax) */
  transform?: string;
};

/**
 * A real panel cropped out of a full-page capture. Rendered through <Img> so
 * Remotion gates the frame until the pixels exist.
 */
export const Crop: React.FC<CropProps> = ({src, rect, k, style, transform}) => (
  <div
    style={{
      position: 'absolute',
      width: rect.w * k,
      height: rect.h * k,
      overflow: 'hidden',
      transform,
      ...style,
    }}
  >
    <Img
      src={src}
      style={{
        position: 'absolute',
        left: -rect.x * k,
        top: -rect.y * k,
        width: SHOT_SIZE.w * k,
        height: SHOT_SIZE.h * k,
        maxWidth: 'none',
      }}
    />
  </div>
);

/** Rounded soft shadow that follows cropped content. */
export const panelShadow = 'drop-shadow(0 26px 56px rgba(28,26,21,0.24))';
