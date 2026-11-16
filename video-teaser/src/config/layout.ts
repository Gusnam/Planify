/**
 * Stage geometry shared across scenes: the floating-browser slot (a match-cut
 * target between scenes 2 → 3 → 4) and the camera/zoom maths for the desk.
 * Every number is a designed layout value for one of the two compositions —
 * the two formats get genuinely different layouts (never a crop of the other).
 */

export type R = {x: number; y: number; w: number; h: number};

/** Browser chrome bar height for a frame of the given SCREEN width. */
export const barH = (w: number) => Math.max(28, w * 0.05);
/** 16:9 display height for a frame of the given SCREEN width. */
export const screenH = (w: number) => (w * 9) / 16;
/** Total pixel height (chrome + screen) of a browser frame. */
export const frameH = (w: number) => barH(w) + screenH(w);

/**
 * The floating browser panel slot. Scenes 2 (reveal), 3 (kanban) and
 * 4 (calendar) all land on this exact rect so the product reads as one
 * continuous object across the cuts.
 */
export const SLOT = {
  v: {pw: 960, x: 60, y: 650},
  h: {pw: 1180, x: 370, y: 300},
} as const;

export const slotFrame = (v: boolean): R => {
  const s = v ? SLOT.v : SLOT.h;
  return {x: s.x, y: s.y, w: s.pw, h: frameH(s.pw)};
};

/** The DISPLAY area of the slot (where the real screenshot lives). */
export const slotScreen = (v: boolean): R => {
  const s = v ? SLOT.v : SLOT.h;
  return {x: s.x, y: s.y + barH(s.pw), w: s.pw, h: screenH(s.pw)};
};

/** Type line anchors for the product scenes (3 & 4): line 1 above, line 2 below. */
export const PRODUCT_TEXT = {
  v: {line1: 300, line2: 1450, size: 84},
  h: {line1: 85, line2: 190, size: 96},
} as const;

/** Blend two rects. */
export const lerpRect = (a: R, b: R, t: number): R => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  w: a.w + (b.w - a.w) * t,
  h: a.h + (b.h - a.h) * t,
});

export const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
