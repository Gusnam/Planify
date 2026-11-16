/* Unit tests — date helpers + week bounds (pure logic, no browser) */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../../public/assets/js/planify-core.js');

test('isoDate formats a Date as YYYY-MM-DD', () => {
  assert.equal(CORE.isoDate(new Date(2026, 10, 15)), '2026-11-15');
  assert.equal(CORE.isoDate(new Date(2026, 0, 5)), '2026-01-05');
});

test('parseIso reads an ISO date at midday', () => {
  const d = CORE.parseIso('2026-11-15');
  assert.equal(d.getDate(), 15);
  assert.equal(d.getHours(), 12);
});

test('addDays crosses month and year boundaries', () => {
  assert.equal(CORE.addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(CORE.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(CORE.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(CORE.addDays('2026-11-15', 7), '2026-11-22');
});

test('daysBetween counts signed calendar days', () => {
  assert.equal(CORE.daysBetween('2026-11-15', '2026-11-18'), 3);
  assert.equal(CORE.daysBetween('2026-11-18', '2026-11-15'), -3);
  assert.equal(CORE.daysBetween('2026-11-15', '2026-11-15'), 0);
  // month boundary
  assert.equal(CORE.daysBetween('2026-11-30', '2026-12-02'), 2);
});

test('formatShort renders "9 Nov" style labels', () => {
  assert.equal(CORE.formatShort('2026-11-09'), '9 Nov');
  assert.equal(CORE.formatShort('2026-12-25'), '25 Dec');
});

test('weekBounds is Monday-based', () => {
  // Sun 15 Nov 2026 → its week started Mon 9 Nov
  assert.deepEqual(CORE.weekBounds('2026-11-15'), { start: '2026-11-09', end: '2026-11-15' });
  // Mon 16 Nov 2026 → fresh week
  assert.deepEqual(CORE.weekBounds('2026-11-16'), { start: '2026-11-16', end: '2026-11-22' });
  // mid-week Wednesday
  assert.deepEqual(CORE.weekBounds('2026-11-18'), { start: '2026-11-16', end: '2026-11-22' });
});

test('inRange is inclusive on both ends', () => {
  assert.equal(CORE.inRange('2026-11-09', '2026-11-09', '2026-11-15'), true);
  assert.equal(CORE.inRange('2026-11-15', '2026-11-09', '2026-11-15'), true);
  assert.equal(CORE.inRange('2026-11-16', '2026-11-09', '2026-11-15'), false);
});

test('todayIso defaults to the current date', () => {
  const now = new Date();
  assert.equal(CORE.todayIso(now), CORE.isoDate(now));
});
