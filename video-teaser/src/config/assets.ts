import {staticFile} from 'remotion';

/**
 * Asset map: every feature → its REAL visual asset, captured from the running
 * Planify application (tools: planify-verify/capture-teaser-assets.js).
 * Nothing here is drawn or invented — see README.md (“Asset provenance”) for details.
 */

export const SHOT = {
  dashboard: staticFile('assets/screenshots/dashboard.png'),
  kanban: staticFile('assets/screenshots/kanban.png'),
  /** kanban with the flying card hidden (base layer for the move animation) */
  kanbanBase: staticFile('assets/screenshots/kanban-base.png'),
  /** kanban AFTER the real drop: card in "In progress", badges recomputed, toast visible */
  kanbanAfter: staticFile('assets/screenshots/kanban-after.png'),
  calendarMonth: staticFile('assets/screenshots/calendar-month.png'),
  calendarWeek: staticFile('assets/screenshots/calendar-week.png'),
  booking: staticFile('assets/screenshots/booking.png'),
  insights: staticFile('assets/screenshots/insights.png'),
} as const;

export const CARD = staticFile('assets/panels/kanban-card.png');

export const LOGO = {
  /** the faithful capture (flat #EFEADF background) */
  lockupRaw: staticFile('assets/logo/planify-lockup.png'), // 633 × 84, real proportions
  /** same capture, background keyed to alpha so it sits on any surface */
  lockup: staticFile('assets/logo/planify-lockup-alpha.png'),
  icon: staticFile('assets/logo/icon-512.png'), // 512 × 512
} as const;

/** All full-page captures are 1600 × 900 viewport screenshots. */
export const SHOT_SIZE = {w: 1600, h: 900} as const;

export type Rect = {x: number; y: number; w: number; h: number};

/** Measured pixel rects inside the 1600×900 kanban captures (capture-rects.js). */
export const KANBAN = {
  /** the real "Prepare Unix lab report" card, in the "To do" column */
  src: {x: 323, y: 362, w: 375, h: 131} as Rect,
  /** the same card after the real drop, first position of "In progress" */
  dst: {x: 740, y: 359, w: 375, h: 131} as Rect,
  progressCol: {x: 734, y: 314, w: 396, h: 486} as Rect,
  toast: {x: 1256, y: 84, w: 320, h: 65} as Rect,
} as const;

/** Measured panel rects inside the 1600×900 insights capture (capture-rects.js). */
export const INSIGHTS = {
  focusStats: {x: 308, y: 249, w: 706, h: 426} as Rect,
  weekReview: {x: 1030, y: 249, w: 522, h: 457} as Rect,
  statChips: {x: 331, y: 335, w: 660, h: 97} as Rect,
  chart: {x: 331, y: 452, w: 660, h: 150} as Rect,
} as const;
