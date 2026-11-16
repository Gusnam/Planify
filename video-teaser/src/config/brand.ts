/**
 * Centralized PLANIFY brand configuration.
 * Every value is extracted from the real application
 * (public/assets/css/planify.css) or the real logo assets — the video must
 * stay visually connected to the actual product. Nothing here is invented.
 */

export const C = {
  /** warm paper background */
  paper: '#F4F0E7',
  /** card surface */
  card: '#FFFDF7',
  /** primary text / dark surfaces */
  ink: '#1C1A15',
  /** hairline rules */
  rule: '#E0D9C9',
  /** secondary text (light theme) */
  muted: '#6B6759',
  /** primary accent (green) */
  acc: '#1F6F50',
  /** accent gradient top (as used on the real "+ Add task" button) */
  accBright: '#27855F',
  /** alternative accents from the app's theming system */
  blue: '#2B5F9E',
  violet: '#6C5CE7',
  rose: '#B8455F',
  amber: '#96680F',
  /** laptop / night surfaces in the motion-graphics desk scene */
  night: '#17150F',
} as const;

export const F = {
  /** display serif — headings & big statements */
  serif: "'Fraunces', Georgia, 'Times New Roman', serif",
  /** grotesk — UI text & kinetic uppercase type */
  sans: "'Archivo', 'Helvetica Neue', Arial, sans-serif",
} as const;

/** Real logo assets (captied from the running app at 3x — original proportions). */
export const LOGO = {
  lockupRatio: 633 / 84, // measured planify-lockup.png (icon + wordmark)
} as const;

/** The campaign copy from the brief. */
export const COPY = {
  tagline: ['PLAN LESS CHAOS.', 'MAKE MORE PROGRESS.'] as const,
  support: 'ONE PLACE. ONE PLAN. PLANIFY.',
  cta: 'MEET PLANIFY.',
  s1: ['ASSIGNMENTS.', 'DEADLINES.', 'MEETINGS.', 'AGAIN?'] as const,
  s2: ['THERE’S', 'A BETTER WAY.'] as const,
  s3: ['EVERY ASSIGNMENT.', 'UNDER CONTROL.'] as const,
  s4: ['YOUR TIME.', 'YOUR SCHEDULE.'] as const,
  s5: ['KNOW WHERE', 'YOUR TIME GOES.'] as const,
  s6: ['LESS CHAOS.', 'MORE PROGRESS.'] as const,
} as const;
