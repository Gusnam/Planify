'use strict';
/* Focus statistics, the weekly review and quiet hours. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/assets/js/planify-core.js');

const at = (h, m) => new Date(2026, 11, 6, h, m);

/* ---------------- quiet hours ---------------- */
test('toMinutes parses HH:MM and rejects the rest', () => {
  assert.equal(core.toMinutes('09:30'), 570);
  assert.equal(core.toMinutes('9:30'), 570);
  assert.equal(core.toMinutes('00:00'), 0);
  assert.equal(core.toMinutes('23:59'), 1439);
  assert.equal(core.toMinutes('24:00'), null);
  assert.equal(core.toMinutes('09:60'), null);
  assert.equal(core.toMinutes('nine thirty'), null);
  assert.equal(core.toMinutes(''), null);
  assert.equal(core.toMinutes(null), null);
});

test('inQuietHours covers a straight window', () => {
  assert.equal(core.inQuietHours(at(9, 0), '09:00', '17:00'), true);    // start is inclusive
  assert.equal(core.inQuietHours(at(16, 59), '09:00', '17:00'), true);
  assert.equal(core.inQuietHours(at(17, 0), '09:00', '17:00'), false);  // end is exclusive
  assert.equal(core.inQuietHours(at(8, 59), '09:00', '17:00'), false);
});

test('inQuietHours wraps past midnight', () => {
  assert.equal(core.inQuietHours(at(23, 0), '22:00', '07:00'), true);
  assert.equal(core.inQuietHours(at(6, 59), '22:00', '07:00'), true);
  assert.equal(core.inQuietHours(at(7, 0), '22:00', '07:00'), false);
  assert.equal(core.inQuietHours(at(12, 0), '22:00', '07:00'), false);
});

test('an equal start and end means never', () => {
  assert.equal(core.inQuietHours(at(12, 0), '12:00', '12:00'), false);
});

test('unparseable bounds never match', () => {
  assert.equal(core.inQuietHours(at(12, 0), 'nope', '17:00'), false);
  assert.equal(core.inQuietHours(at(12, 0), '09:00', '25:00'), false);
});

/* ---------------- focus statistics ---------------- */
test('focusStats summarises the last fourteen days', () => {
  const stats = core.focusStats(
    { '2026-12-06': 30, '2026-12-05': 20, '2026-12-04': 10, '2026-12-01': 5 },
    4,
    '2026-12-06'
  );

  assert.equal(stats.chart.length, 14);
  assert.equal(stats.chart[0].iso, '2026-11-23');
  assert.equal(stats.chart[13].iso, '2026-12-06');
  assert.equal(stats.total, 65);
  assert.equal(stats.activeDays, 4);
  assert.equal(stats.sessions, 4);
  assert.equal(stats.weekMins, 65);   // 2026-11-30 .. 2026-12-06 holds all four
  assert.equal(stats.last14, 65);
  assert.equal(stats.avg14, 5);       // round(65 / 14)
  assert.equal(stats.streak, 3);      // 06, 05, 04
  assert.equal(stats.best, 3);
});

test('an empty today does not break the current streak', () => {
  const stats = core.focusStats({ '2026-12-05': 20, '2026-12-04': 10 }, 1, '2026-12-06');
  assert.equal(stats.streak, 2);
  assert.equal(stats.total, 30);
  assert.equal(stats.activeDays, 2);
});

test('focusStats finds the longest run anywhere in the history', () => {
  const stats = core.focusStats({
    '2026-11-01': 10, '2026-11-02': 10, '2026-11-03': 10,   // run of 3
    '2026-12-06': 5,
    '2026-10-20': 10                                         // isolated
  }, 0, '2026-12-06');
  assert.equal(stats.best, 3);
  assert.equal(stats.streak, 1);   // only today
});

test('focusStats copes with no history at all', () => {
  const stats = core.focusStats({}, 0, '2026-12-06');
  assert.equal(stats.total, 0);
  assert.equal(stats.streak, 0);
  assert.equal(stats.best, 0);
  assert.equal(stats.activeDays, 0);
  assert.equal(stats.last14, 0);
  assert.equal(stats.avg14, 0);
  assert.equal(stats.chart.length, 14);
});

/* ---------------- weekly review ---------------- */
test('weekReview counts the week, the overdue and the focus time', () => {
  const review = core.weekReview({
    today: '2026-12-06',
    tasks: [
      { id: 1, title: 'In week, done', deadline: '2026-12-02', status: 'Completed', priority: 'High' },
      { id: 2, title: 'In week, open', deadline: '2026-12-05', status: 'To do', priority: 'Medium' },
      { id: 3, title: 'Overdue', deadline: '2026-11-28', status: 'To do', priority: 'High' },
      { id: 4, title: 'Next week', deadline: '2026-12-10', status: 'To do', priority: 'Low' }
    ],
    meetings: [{ date: '2026-12-03' }, { date: '2026-12-09' }],
    focusDays: { '2026-12-01': 45, '2026-12-10': 60 }
  });

  assert.equal(review.start, '2026-11-30');
  assert.equal(review.end, '2026-12-06');
  assert.equal(review.planned, 2);      // tasks 1 and 2 sit inside the week
  assert.equal(review.completed, 1);
  assert.equal(review.pct, 50);
  assert.equal(review.open, 1);
  assert.equal(review.focusMins, 45);   // the 60 belongs to next week
  assert.equal(review.meetings, 1);     // so does the 09 Dec meeting

  assert.deepEqual(review.slipped.map(t => t.id), [3, 2]);
  assert.equal(review.slipped[0].daysOverdue, 8);
  assert.equal(review.slipped[1].daysOverdue, 1);
});

test('weekReview reports zero percent on an empty week', () => {
  const review = core.weekReview({ today: '2026-12-06', tasks: [], meetings: [], focusDays: {} });
  assert.equal(review.planned, 0);
  assert.equal(review.completed, 0);
  assert.equal(review.pct, 0);
  assert.equal(review.open, 0);
  assert.deepEqual(review.slipped, []);
});
