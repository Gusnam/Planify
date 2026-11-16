/* Unit tests — focus statistics + week review (the Insights page math) */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../../public/assets/js/planify-core.js');

/* 14-day history ending Sun 15 Nov 2026 (mirrors the app seed shape) */
const SEED = {
  '2026-11-02': 45, '2026-11-03': 90, '2026-11-04': 0,  '2026-11-05': 60,
  '2026-11-06': 75, '2026-11-07': 50, '2026-11-08': 0,  '2026-11-09': 80,
  '2026-11-10': 65, '2026-11-11': 95, '2026-11-12': 40, '2026-11-13': 70,
  '2026-11-14': 55, '2026-11-15': 145
};

test('focusStats: chart always covers the last 14 days, oldest first', () => {
  const s = CORE.focusStats(SEED, 34, '2026-11-15');
  assert.equal(s.chart.length, 14);
  assert.equal(s.chart[0].iso, '2026-11-02');
  assert.equal(s.chart[13].iso, '2026-11-15');
  assert.equal(s.chart[0].mins, 45);
  assert.equal(s.chart[13].mins, 145);
});

test('focusStats: streak counts back from today, an empty today does not break it', () => {
  const s = CORE.focusStats(SEED, 34, '2026-11-15');
  assert.equal(s.streak, 7, '9→15 Nov is a 7-day run');
  assert.equal(s.best, 7, 'best run anywhere is also 7');
  // today not logged yet — streak still counts from yesterday
  const noToday = { ...SEED };
  delete noToday['2026-11-15'];
  assert.equal(CORE.focusStats(noToday, 0, '2026-11-15').streak, 6);
  // a gap yesterday breaks the run
  const gapped = { ...SEED, '2026-11-14': 0 };
  assert.equal(CORE.focusStats(gapped, 0, '2026-11-15').streak, 1);
});

test('focusStats: totals, week minutes and session count', () => {
  const s = CORE.focusStats(SEED, 34, '2026-11-15');
  assert.equal(s.total, 870, 'seed sums to the 870 min (14.5 h) metric base');
  assert.equal(s.sessions, 34);
  assert.equal(s.weekMins, 550, 'Mon 9 → Sun 15 Nov = 550 min');
  assert.equal(s.last14, 870);
  assert.equal(s.avg14, 62, 'rounds 62.14');
  assert.equal(s.activeDays, 12, 'two zero days in the seed');
});

test('focusStats: empty history is safe', () => {
  const s = CORE.focusStats({}, 0, '2026-11-15');
  assert.equal(s.total, 0);
  assert.equal(s.streak, 0);
  assert.equal(s.best, 0);
  assert.equal(s.chart.length, 14);
  assert.ok(s.chart.every(c => c.mins === 0));
});

const TASKS = [
  { id: 1, title: 'Done this week',  deadline: '2026-11-11', status: 'Completed' },
  { id: 2, title: 'Open this week',  deadline: '2026-11-13', status: 'To do' },      // also overdue
  { id: 3, title: 'Next week',       deadline: '2026-11-20', status: 'To do' },
  { id: 4, title: 'Slipped hard',    deadline: '2026-11-10', status: 'To do' },      // overdue
  { id: 5, title: 'Old completed',   deadline: '2026-11-09', status: 'Completed' }   // in week, completed
];
const MEETINGS = [
  { id: 1, date: '2026-11-10', time: '10:00' },
  { id: 2, date: '2026-11-12', time: '14:00' },
  { id: 3, date: '2026-11-19', time: '09:00' }  // next week
];
const FOCUS = { '2026-11-10': 50, '2026-11-11': 60, '2026-11-19': 100 };

test('weekReview: planned/completed only inside the current week', () => {
  const r = CORE.weekReview({ tasks: TASKS, meetings: MEETINGS, focusDays: FOCUS, today: '2026-11-15' });
  assert.equal(r.start, '2026-11-09');
  assert.equal(r.end, '2026-11-15');
  assert.equal(r.planned, 4, 'tasks 1,2,4,5 fall in the week');
  assert.equal(r.completed, 2, 'tasks 1 and 5 are done');
  assert.equal(r.pct, 50);
  assert.equal(r.meetings, 2, 'the 19 Nov meeting belongs to next week');
  assert.equal(r.focusMins, 110, 'only 10+11 Nov count');
});

test('weekReview: slipped = open tasks already past due, soonest first', () => {
  const r = CORE.weekReview({ tasks: TASKS, meetings: MEETINGS, focusDays: FOCUS, today: '2026-11-15' });
  assert.deepEqual(r.slipped.map(s => s.title), ['Slipped hard', 'Open this week']);
  assert.equal(r.slipped[0].daysOverdue, 5);
  assert.equal(r.slipped[1].daysOverdue, 2);
});

test('weekReview: an empty week does not divide by zero', () => {
  const r = CORE.weekReview({ tasks: [], meetings: [], focusDays: {}, today: '2026-11-15' });
  assert.equal(r.planned, 0);
  assert.equal(r.pct, 0);
  assert.equal(r.slipped.length, 0);
});
