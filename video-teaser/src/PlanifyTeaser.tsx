import React from 'react';
import {AbsoluteFill, Sequence} from 'remotion';
import {C} from './config/brand';
import {S} from './config/timeline';
import {MusicBed, SfxTrack} from './components/SoundDesign';
import {Scene01Chaos} from './scenes/Scene01Chaos';
import {Scene02Introduction} from './scenes/Scene02Introduction';
import {Scene03Kanban} from './scenes/Scene03Kanban';
import {Scene04Calendar} from './scenes/Scene04Calendar';
import {Scene05Focus} from './scenes/Scene05Focus';
import {Scene06BrandReveal} from './scenes/Scene06BrandReveal';

/**
 * PLANIFY — 45-second brand teaser.
 * 1350 frames @ 30 fps. Six sequences on absolute cuts (config/timeline.ts).
 * `v` selects the vertical (1080×1920) or horizontal (1920×1080) layout —
 * both are fully re-laid-out compositions, never a crop of one another.
 */
export const PlanifyTeaser: React.FC<{v: boolean}> = ({v}) => (
  <AbsoluteFill style={{backgroundColor: C.paper}}>
    <Sequence from={S.chaos.from} durationInFrames={S.chaos.dur} name="01 · The Overload">
      <Scene01Chaos v={v} />
    </Sequence>
    <Sequence from={S.intro.from} durationInFrames={S.intro.dur} name="02 · The Interruption">
      <Scene02Introduction v={v} />
    </Sequence>
    <Sequence from={S.kanban.from} durationInFrames={S.kanban.dur} name="03 · Kanban">
      <Scene03Kanban v={v} />
    </Sequence>
    <Sequence from={S.calendar.from} durationInFrames={S.calendar.dur} name="04 · Calendar & Booking">
      <Scene04Calendar v={v} />
    </Sequence>
    <Sequence from={S.focus.from} durationInFrames={S.focus.dur} name="05 · Focus Analytics">
      <Scene05Focus v={v} />
    </Sequence>
    <Sequence from={S.brand.from} durationInFrames={S.brand.dur} name="06 · Brand Reveal">
      <Scene06BrandReveal v={v} />
    </Sequence>

    {/* sound design — music bed + beat-locked SFX */}
    <MusicBed />
    <SfxTrack />
  </AbsoluteFill>
);
