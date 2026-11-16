import React from 'react';
import {Composition} from 'remotion';
import './fonts';
import {PlanifyTeaser} from './PlanifyTeaser';
import {DURATION, FPS} from './config/timeline';

/**
 * Two compositions of the same 45-second timeline:
 *   PlanifyTeaserVertical    1080 × 1920  (9:16)
 *   PlanifyTeaserHorizontal  1920 × 1080  (16:9)
 * Each gets its own layout tables — see src/config/layout.ts and the scenes.
 */
export const Root: React.FC = () => (
  <>
    <Composition
      id="PlanifyTeaserVertical"
      component={PlanifyTeaser}
      durationInFrames={DURATION}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{v: true}}
    />
    <Composition
      id="PlanifyTeaserHorizontal"
      component={PlanifyTeaser}
      durationInFrames={DURATION}
      fps={FPS}
      width={1920}
      height={1080}
      defaultProps={{v: false}}
    />
  </>
);
