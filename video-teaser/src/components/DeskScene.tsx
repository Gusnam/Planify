import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {C, F} from '../config/brand';

/**
 * SCENE 1–2 STAGE — a designed top-down student desk (motion-graphics
 * flat-lay). This is art direction for the *problem* half of the story; it is
 * deliberately NOT product UI. The laptop screen is a black glass surface that
 * scene 2 powers on with the REAL Planify dashboard.
 *
 * Everything is a pure function of the frame passed in — no randomness, so
 * every render is byte-identical.
 */

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

export type R = {x: number; y: number; w: number; h: number};

export type DeskGeom = {
  /** laptop screen outer bezel rect (stage coords, zoom = 1) */
  screenOuter: R;
  /** the actual display area inside the bezel (16:9) */
  screenInner: R;
  /** camera zoom pivot = centre of the laptop screen */
  origin: {x: number; y: number};
  deck: R;
  word: {x: number; y: number; size: number; sizeBig: number};
  objects: Array<{kind: Kind; r: R; rot: number; z: number; seed: number}>;
  notifs: Array<{x: number; y: number; w: number; at: number}>;
};

type Kind = 'books' | 'notebook' | 'paper' | 'phone' | 'mug' | 'pencil' | 'glasses' | 'crumple';

const GEO: Record<'v' | 'h', DeskGeom> = {
  /* ------------------------------ 1080 × 1920 ----------------------------- */
  v: {
    screenOuter: {x: 160, y: 430, w: 760, h: 520},
    screenInner: {x: 178, y: 448, w: 724, h: 407},
    origin: {x: 540, y: 690},
    deck: {x: 130, y: 954, w: 820, h: 300},
    word: {x: 540, y: 690, size: 84, sizeBig: 104},
    objects: [
      {kind: 'books', r: {x: 36, y: 96, w: 340, h: 250}, rot: -6, z: 1, seed: 1},
      {kind: 'notebook', r: {x: 716, y: 80, w: 324, h: 272}, rot: 5, z: 1, seed: 2},
      {kind: 'glasses', r: {x: 396, y: 300, w: 272, h: 126}, rot: -6, z: 1, seed: 3},
      {kind: 'pencil', r: {x: 16, y: 716, w: 118, h: 330}, rot: 10, z: 1, seed: 4},
      {kind: 'mug', r: {x: 944, y: 640, w: 220, h: 220}, rot: 0, z: 2, seed: 5},
      {kind: 'crumple', r: {x: 976, y: 1188, w: 104, h: 104}, rot: 0, z: 1, seed: 6},
      {kind: 'paper', r: {x: 66, y: 1316, w: 344, h: 444}, rot: -7, z: 1, seed: 7},
      {kind: 'paper', r: {x: 396, y: 1384, w: 336, h: 436}, rot: 5, z: 1, seed: 8},
      {kind: 'phone', r: {x: 772, y: 1348, w: 244, h: 492}, rot: -12, z: 2, seed: 9},
      {kind: 'crumple', r: {x: 60, y: 1820, w: 96, h: 96}, rot: 0, z: 1, seed: 10},
    ],
    notifs: [
      {x: 56, y: 132, w: 470, at: 18},
      {x: 556, y: 214, w: 470, at: 48},
      {x: 56, y: 1516, w: 470, at: 78},
      {x: 556, y: 1640, w: 470, at: 108},
    ],
  },
  /* ------------------------------ 1920 × 1080 ----------------------------- */
  h: {
    screenOuter: {x: 620, y: 110, w: 680, h: 420},
    screenInner: {x: 636, y: 126, w: 648, h: 364},
    origin: {x: 960, y: 320},
    deck: {x: 596, y: 534, w: 728, h: 250},
    word: {x: 960, y: 320, size: 96, sizeBig: 118},
    objects: [
      {kind: 'books', r: {x: 120, y: 110, w: 344, h: 252}, rot: -6, z: 1, seed: 1},
      {kind: 'notebook', r: {x: 1436, y: 96, w: 336, h: 276}, rot: 5, z: 1, seed: 2},
      {kind: 'glasses', r: {x: 286, y: 396, w: 276, h: 130}, rot: -6, z: 1, seed: 3},
      {kind: 'paper', r: {x: 150, y: 540, w: 360, h: 460}, rot: -7, z: 1, seed: 4},
      {kind: 'phone', r: {x: 330, y: 740, w: 236, h: 470}, rot: -12, z: 2, seed: 5},
      {kind: 'mug', r: {x: 1386, y: 660, w: 232, h: 232}, rot: 0, z: 2, seed: 6},
      {kind: 'paper', r: {x: 900, y: 846, w: 330, h: 430}, rot: 4, z: 1, seed: 7},
      {kind: 'pencil', r: {x: 1180, y: 880, w: 320, h: 84}, rot: -14, z: 1, seed: 8},
      {kind: 'crumple', r: {x: 70, y: 930, w: 108, h: 108}, rot: 0, z: 1, seed: 9},
      {kind: 'paper', r: {x: 1520, y: 520, w: 352, h: 452}, rot: 6, z: 1, seed: 10},
    ],
    notifs: [
      {x: 64, y: 64, w: 440, at: 18},
      {x: 1416, y: 64, w: 440, at: 48},
      {x: 64, y: 846, w: 440, at: 78},
      {x: 1416, y: 846, w: 440, at: 108},
    ],
  },
};

export const deskGeom = (v: boolean): DeskGeom => (v ? GEO.v : GEO.h);

/** Camera push: slow → accelerating, pivoting on the laptop screen centre. */
export const zoomAt = (t: number): number =>
  interpolate(t, [0, 110, 150, 179], [1, 1.14, 1.5, 1.95], clamp);

/** Map a zoom-1 rect into stage space at time `t`. */
export const zoomRect = (r: R, t: number, v: boolean): R => {
  const g = deskGeom(v);
  const z = zoomAt(t);
  return {
    x: g.origin.x + (r.x - g.origin.x) * z,
    y: g.origin.y + (r.y - g.origin.y) * z,
    w: r.w * z,
    h: r.h * z,
  };
};

/* ------------------------------- primitives ------------------------------- */

/** deterministic idle drift — same pixels every render */
const idle = (seed: number, t: number, amp: number, speed = 0.05) =>
  Math.sin((t + seed * 53) * speed) * amp;

const Wood: React.FC<{t: number}> = ({t}) => (
  <AbsoluteFill
    style={{
      background: `
        radial-gradient(120% 90% at 16% 6%, rgba(255,214,150,0.32), rgba(255,214,150,0) 55%),
        radial-gradient(90% 70% at 92% 96%, rgba(0,0,0,0.42), rgba(0,0,0,0) 62%),
        repeating-linear-gradient(96deg, rgba(0,0,0,0.10) 0 3px, rgba(0,0,0,0) 3px 27px),
        repeating-linear-gradient(96deg, rgba(255,255,255,0.04) 0 2px, rgba(255,255,255,0) 2px 46px),
        linear-gradient(160deg, #6B5239, #4E3B28 62%, #3C2E20)
      `,
      transform: `scale(${1 + Math.sin(t * 0.02) * 0.004})`,
    }}
  />
);

const PaperSheet: React.FC<{w: number; h: number; seed: number}> = ({w, h, seed}) => {
  const lines = [0.94, 0.82, 0.9, 0.71, 0.95, 0.63, 0.88, 0.79, 0.92, 0.55];
  const shift = (seed * 3) % lines.length;
  const pad = w * 0.11;
  const gap = (h - pad * 2) / lines.length;
  return (
    <div style={{position: 'absolute', inset: 0, background: '#FBF7EC', boxShadow: '0 14px 30px rgba(0,0,0,0.32)'}}>
      <div style={{position: 'absolute', left: pad, right: pad, top: h * 0.1, bottom: h * 0.08}}>
        {lines.map((L, i) => {
          const rel = lines[(i + shift) % lines.length];
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: i % 4 === 3 ? pad * 0.7 : 0,
                top: i * gap,
                width: `${rel * L * 100}%`,
                height: Math.max(2, gap * 0.16),
                borderRadius: 2,
                background: 'rgba(40,44,60,0.55)',
                opacity: 0.75,
              }}
            />
          );
        })}
      </div>
      <div style={{position: 'absolute', left: pad, top: h * 0.045, width: w * 0.34, height: Math.max(3, h * 0.014), borderRadius: 2, background: 'rgba(40,44,60,0.6)'}} />
    </div>
  );
};

const Obj: React.FC<{kind: Kind; r: R; rot: number; seed: number; t: number}> = ({kind, r, rot, seed, t}) => {
  const dy = idle(seed, t, 1.6);
  const dr = idle(seed + 7, t, 0.35, 0.035);
  const base: React.CSSProperties = {
    position: 'absolute',
    left: r.x,
    top: r.y,
    width: r.w,
    height: r.h,
    transform: `translateY(${dy}px) rotate(${rot + dr}deg)`,
    transformOrigin: 'center',
  };

  if (kind === 'paper') {
    return (
      <div style={base}>
        <PaperSheet w={r.w} h={r.h} seed={seed} />
      </div>
    );
  }

  if (kind === 'books') {
    const spines = [C.acc, C.rose, C.blue, C.amber];
    return (
      <div style={base}>
        {spines.map((col, i) => (
          <div
            key={col}
            style={{
              position: 'absolute',
              left: i * r.w * 0.045,
              top: i * r.h * 0.14,
              width: r.w - i * r.w * 0.09,
              height: r.h * 0.26,
              borderRadius: 6,
              background: `linear-gradient(180deg, ${col}, rgba(0,0,0,0.35)), ${col}`,
              boxShadow: '0 8px 18px rgba(0,0,0,0.34)',
              border: '1px solid rgba(255,255,255,0.18)',
            }}
          >
            <div style={{position: 'absolute', left: '8%', top: '34%', width: '54%', height: 6, borderRadius: 3, background: 'rgba(255,253,247,0.75)'}} />
            <div style={{position: 'absolute', left: '8%', top: '56%', width: '34%', height: 4, borderRadius: 2, background: 'rgba(255,253,247,0.5)'}} />
          </div>
        ))}
      </div>
    );
  }

  if (kind === 'notebook') {
    return (
      <div style={base}>
        <div style={{position: 'absolute', inset: 0, background: '#FBF7EC', borderRadius: 8, boxShadow: '0 16px 32px rgba(0,0,0,0.34)', overflow: 'hidden'}}>
          <div style={{position: 'absolute', left: '50%', top: 0, bottom: 0, width: 3, background: 'rgba(0,0,0,0.16)'}} />
          {[0, 1].map((side) => (
            <div key={side} style={{position: 'absolute', left: side ? '54%' : '7%', top: '12%', width: '40%', height: '76%'}}>
              {[0.9, 0.78, 0.95, 0.66, 0.88, 0.82, 0.7].map((L, i) => (
                <div key={i} style={{position: 'absolute', top: `${i * 14}%`, width: `${L * 100}%`, height: 5, borderRadius: 2, background: 'rgba(40,44,60,0.5)'}} />
              ))}
            </div>
          ))}
          <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: 14, background: 'repeating-linear-gradient(90deg, #C9C3B4 0 10px, transparent 10px 22px)'}} />
        </div>
      </div>
    );
  }

  if (kind === 'phone') {
    return (
      <div style={base}>
        <div style={{position: 'absolute', inset: 0, borderRadius: 34, background: 'linear-gradient(160deg,#2A2823,#141310)', boxShadow: '0 20px 42px rgba(0,0,0,0.46)', border: '2px solid rgba(255,255,255,0.12)'}}>
          <div style={{position: 'absolute', inset: 10, borderRadius: 26, background: 'linear-gradient(165deg,#0D0F14,#05060A)', overflow: 'hidden'}}>
            <div style={{position: 'absolute', left: '18%', top: '10%', width: '64%', height: 4, borderRadius: 2, background: 'rgba(244,240,231,0.30)'}} />
            <div style={{position: 'absolute', left: '18%', top: '17%', width: '42%', height: 4, borderRadius: 2, background: 'rgba(244,240,231,0.18)'}} />
            <div style={{position: 'absolute', left: '14%', top: '34%', width: '72%', height: '17%', borderRadius: 12, background: 'rgba(31,111,80,0.42)', border: '1px solid rgba(39,133,95,0.6)'}} />
            <div style={{position: 'absolute', left: '14%', top: '56%', width: '72%', height: '17%', borderRadius: 12, background: 'rgba(244,240,231,0.10)', border: '1px solid rgba(244,240,231,0.16)'}} />
            <div style={{position: 'absolute', left: '40%', bottom: '6%', width: '20%', height: 5, borderRadius: 3, background: 'rgba(244,240,231,0.35)'}} />
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'mug') {
    return (
      <div style={base}>
        <div style={{position: 'absolute', inset: 0, borderRadius: '50%', background: 'radial-gradient(circle at 34% 28%, #FFFDF7, #DED6C4 70%, #B9B0A0)', boxShadow: '0 18px 36px rgba(0,0,0,0.4)'}} />
        <div style={{position: 'absolute', inset: '16%', borderRadius: '50%', background: 'radial-gradient(circle at 40% 34%, #6B4A2E, #33210F 78%)', boxShadow: 'inset 0 6px 14px rgba(0,0,0,0.55)'}} />
        <div style={{position: 'absolute', inset: '16%', borderRadius: '50%', background: 'radial-gradient(circle at 32% 26%, rgba(255,255,255,0.30), rgba(255,255,255,0) 46%)'}} />
      </div>
    );
  }

  if (kind === 'pencil') {
    return (
      <div style={base}>
        {[C.amber, C.acc, C.blue].map((col, i) => (
          <div
            key={col}
            style={{
              position: 'absolute',
              left: `${8 + i * 30}%`,
              top: `${4 + i * 6}%`,
              width: '16%',
              height: '92%',
              borderRadius: 6,
              background: `linear-gradient(90deg, ${col}, rgba(0,0,0,0.4))`,
              boxShadow: '0 6px 14px rgba(0,0,0,0.36)',
              transform: `rotate(${i * 5 - 5}deg)`,
            }}
          >
            <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: '13%', background: '#D9D3C4', borderRadius: '6px 6px 0 0'}} />
            <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: '11%', background: '#E8A0A8', borderRadius: '0 0 6px 6px'}} />
          </div>
        ))}
      </div>
    );
  }

  if (kind === 'glasses') {
    return (
      <div style={base}>
        <svg viewBox="0 0 276 126" width="100%" height="100%">
          <g stroke="#26241E" strokeWidth="9" fill="rgba(230,238,244,0.20)">
            <rect x="16" y="30" width="98" height="64" rx="26" />
            <rect x="162" y="30" width="98" height="64" rx="26" />
            <path d="M114 52 q24 -14 48 0" fill="none" />
            <path d="M16 46 L0 30" fill="none" />
            <path d="M260 46 L276 30" fill="none" />
          </g>
        </svg>
      </div>
    );
  }

  // crumple
  return (
    <div style={base}>
      <div style={{position: 'absolute', inset: 0, borderRadius: '48% 52% 46% 54% / 52% 46% 54% 48%', background: 'radial-gradient(circle at 34% 30%, #FFFDF7, #DCD4C2 66%, #AFA694)', boxShadow: '0 12px 24px rgba(0,0,0,0.36)'}}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{position: 'absolute', left: `${22 + i * 17}%`, top: `${18 + (i % 2) * 30}%`, width: 2, height: `${34 - (i % 3) * 8}%`, background: 'rgba(0,0,0,0.16)', transform: `rotate(${i * 37 - 40}deg)`}} />
        ))}
      </div>
    </div>
  );
};

/* --------------------------- notification cards --------------------------- */

const GLYPH: Record<number, React.ReactNode> = {
  0: (
    <path d="M12 3a6 6 0 0 0-6 6v3.6L4.4 15.2A1 1 0 0 0 5.3 16.7h13.4a1 1 0 0 0 .9-1.5L18 12.6V9a6 6 0 0 0-6-6zm0 17a2.6 2.6 0 0 0 2.5-2h-5A2.6 2.6 0 0 0 12 20z" />
  ),
  1: (
    <path d="M7 2v2M17 2v2M3.5 8.5h17M5 5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 21H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 5z" />
  ),
  2: (
    <path d="M12 6.5V12l3.4 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z" />
  ),
  3: (
    <path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H9.4L4.6 21a1 1 0 0 1-1.6-.8V7A1.5 1.5 0 0 1 4 5.5z" />
  ),
};

const NOTIF = [
  {accent: C.acc, title: 'Assignment due tomorrow', sub: '9:00 AM · CS 201'},
  {accent: C.blue, title: 'Study group', sub: 'Today · 16:30 · Library'},
  {accent: C.amber, title: '2 deadlines today', sub: 'Keep up the pace'},
  {accent: C.rose, title: 'Meeting in 15 minutes', sub: 'Dept. of Computer Science'},
];

/* --------------------------------- scene --------------------------------- */

export type DeskSceneProps = {
  v: boolean;
  /** frame the desk animates on (pass a frozen value to freeze the shot) */
  t: number;
  /** override the camera scale (used for the fast close-up cuts) */
  zoom?: number;
  /** 0..1 — power the laptop screen on with real UI content */
  screenOn?: number;
  /** 0..1 screen brightness bloom */
  glow?: number;
  /** real Planify UI rendered inside the laptop display */
  children?: React.ReactNode;
};

export const DeskScene: React.FC<DeskSceneProps> = ({v, t, zoom, screenOn = 0, glow = 0, children}) => {
  const g = deskGeom(v);
  const z = zoom ?? zoomAt(t);
  const W = v ? 1080 : 1920;
  const H = v ? 1920 : 1080;

  return (
    <AbsoluteFill style={{overflow: 'hidden', backgroundColor: '#3C2E20'}}>
      <div
        style={{
          position: 'absolute',
          width: W,
          height: H,
          transform: `scale(${z})`,
          transformOrigin: `${g.origin.x}px ${g.origin.y}px`,
        }}
      >
        <Wood t={t} />

        {/* desk objects below the laptop */}
        {g.objects
          .filter((o) => o.z === 1)
          .map((o, i) => (
            <Obj key={`z1-${i}`} kind={o.kind} r={o.r} rot={o.rot} seed={o.seed} t={t} />
          ))}

        {/* laptop deck (keyboard) */}
        <div
          style={{
            position: 'absolute',
            left: g.deck.x,
            top: g.deck.y,
            width: g.deck.w,
            height: g.deck.h,
            borderRadius: '10px 10px 34px 34px',
            background: 'linear-gradient(170deg, #D6D1C6, #AFA99B 70%, #8F897C)',
            boxShadow: '0 26px 54px rgba(0,0,0,0.46)',
            border: '1px solid rgba(255,255,255,0.35)',
          }}
        >
          {/* key well */}
          <div
            style={{
              position: 'absolute',
              left: '6%',
              top: '9%',
              width: '88%',
              height: '54%',
              borderRadius: 12,
              background: 'linear-gradient(180deg,#3A3730,#26241F)',
              boxShadow: 'inset 0 4px 10px rgba(0,0,0,0.6)',
              display: 'flex',
              flexWrap: 'wrap',
              alignContent: 'flex-start',
              gap: '2.2%',
              padding: '2.4% 2.6%',
              boxSizing: 'border-box',
            }}
          >
            {Array.from({length: 45}).map((_, i) => (
              <div
                key={i}
                style={{
                  width: '4.6%',
                  height: '17%',
                  borderRadius: 4,
                  background: 'linear-gradient(180deg,#4A473F,#332F29)',
                  boxShadow: '0 1px 0 rgba(255,255,255,0.10)',
                }}
              />
            ))}
          </div>
          {/* trackpad */}
          <div
            style={{
              position: 'absolute',
              left: '34%',
              bottom: '6%',
              width: '32%',
              height: '26%',
              borderRadius: 10,
              background: 'linear-gradient(180deg,#C4BEB2,#ADA698)',
              boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.30)',
            }}
          />
        </div>

        {/* laptop screen */}
        <div
          style={{
            position: 'absolute',
            left: g.screenOuter.x,
            top: g.screenOuter.y,
            width: g.screenOuter.w,
            height: g.screenOuter.h,
            borderRadius: 22,
            background: 'linear-gradient(165deg,#D6D1C6,#A8A294)',
            boxShadow: '0 30px 64px rgba(0,0,0,0.52)',
            border: '1px solid rgba(255,255,255,0.32)',
            padding: 0,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: g.screenInner.x - g.screenOuter.x,
              top: g.screenInner.y - g.screenOuter.y,
              width: g.screenInner.w,
              height: g.screenInner.h,
              overflow: 'hidden',
              background: '#080A0C',
              boxShadow: 'inset 0 0 60px rgba(0,0,0,0.85)',
            }}
          >
            {/* black glass reflection (always present, under the UI) */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(118deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0.04) 22%, rgba(255,255,255,0) 46%)',
                opacity: 1 - screenOn,
              }}
            />
            {/* real Planify UI powering on */}
            {children ? (
              <div style={{position: 'absolute', inset: 0, opacity: screenOn, background: C.card}}>{children}</div>
            ) : null}
            {/* screen bloom */}
            {glow > 0 ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.35), rgba(255,255,255,0))',
                  opacity: glow * 0.5,
                  pointerEvents: 'none',
                }}
              />
            ) : null}
          </div>
          {/* camera / sensor dot */}
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: 8,
              width: 7,
              height: 7,
              marginLeft: -3.5,
              borderRadius: '50%',
              background: '#2B2823',
            }}
          />
        </div>

        {/* desk objects above the laptop */}
        {g.objects
          .filter((o) => o.z === 2)
          .map((o, i) => (
            <Obj key={`z2-${i}`} kind={o.kind} r={o.r} rot={o.rot} seed={o.seed} t={t} />
          ))}
      </div>

      {/* phone notifications live in stage space so they never leave the safe area */}
      {g.notifs.map((n, i) => {
        const p = interpolate(t, [n.at, n.at + 9], [0, 1], clamp);
        if (p <= 0.001) return null;
        const s = 0.82 + p * 0.18;
        const drift = idle(i + 3, t, 5);
        const info = NOTIF[i];
        const h = n.w * 0.26;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: n.x,
              top: n.y + drift,
              width: n.w,
              height: h,
              opacity: p,
              transform: `translateY(${(1 - p) * -26}px) scale(${s})`,
              transformOrigin: 'center',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                boxSizing: 'border-box',
                borderRadius: 26,
                background: 'rgba(24,22,18,0.90)',
                border: '1px solid rgba(244,240,231,0.16)',
                boxShadow: '0 22px 48px rgba(0,0,0,0.46)',
                display: 'flex',
                alignItems: 'center',
                gap: n.w * 0.045,
                padding: `0 ${n.w * 0.055}px`,
              }}
            >
              <div
                style={{
                  width: h * 0.42,
                  height: h * 0.42,
                  borderRadius: h * 0.13,
                  background: info.accent,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  boxShadow: `0 6px 16px ${info.accent}66`,
                }}
              >
                <svg width={h * 0.26} height={h * 0.26} viewBox="0 0 24 24" fill="none" stroke="#FFFDF7" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  {GLYPH[i]}
                </svg>
              </div>
              <div style={{minWidth: 0, fontFamily: F.sans}}>
                <div
                  style={{
                    color: '#FFFDF7',
                    fontWeight: 600,
                    fontSize: v ? 30 : 27,
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {info.title}
                </div>
                <div
                  style={{
                    color: 'rgba(244,240,231,0.62)',
                    fontWeight: 400,
                    fontSize: v ? 24 : 22,
                    lineHeight: 1.3,
                    marginTop: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {info.sub}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
