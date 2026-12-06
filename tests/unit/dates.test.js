'use strict';
/* Date handling — the whole board keys off these. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/assets/js/planify-core.js');

test('isoDate formats a Date as YYYY-MM-DD', () => {
  assert.equal(core.isoDate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(core.isoDate(new Date(2026, 11, 31)), '2026-12-31');
});

test('parseIso lands on midday so DST never shifts the day', () => {
  const d = core.parseIso('2026-12-06');
  assert.equal(core.isoDate(d), '2026-12-06');
  assert.equal(d.getHours(), 12);
});

test('addDays rolls over months and years', () => {
  assert.equal(core.addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(core.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(core.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(core.addDays('2026-02-28', 1), '2026-03-01');
});

test('addDays handles leap years', () => {
  assert.equal(core.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(core.addDays('2024-03-01', -1), '2024-02-29');
});

test('daysBetween counts whole days and keeps the sign', () => {
  assert.equal(core.daysBetween('2026-01-01', '2026-01-02'), 1);
  assert.equal(core.daysBetween('2026-01-02', '2026-01-01'), -1);
  assert.equal(core.daysBetween('2026-01-01', '2026-01-01'), 0);
  assert.equal(core.daysBetween('2026-12-25', '2027-01-01'), 7);
});

test('formatShort reads the way the board prints it', () => {
  assert.equal(core.formatShort('2026-12-05'), '5 Dec');
  assert.equal(core.formatShort('2026-01-05'), '5 Jan');
});

test('todayIso prefers the clock you hand it', () => {
  assert.equal(core.todayIso(new Date(2026, 11, 6)), '2026-12-06');
});

test('weekBounds is Monday-based', () => {
  // 2026-12-06 is a Sunday, so its week opened on Monday 2026-11-30
  assert.deepEqual(core.weekBounds('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' });
  // a Monday opens its own week
  assert.deepEqual(core.weekBounds('2026-12-07'), { start: '2026-12-07', end: '2026-12-13' });
});

test('weekBounds always spans exactly seven days', () => {
  ['2026-11-30', '2026-12-03', '2026-12-06'].forEach(iso => {
    const { start, end } = core.weekBounds(iso);
    assert.equal(core.daysBetween(start, end), 6, iso + ' should open a 7-day week');
    assert.equal(core.weekBounds(start).start, start, 'the start of a week is its own start');
  });
});

test('inRange is inclusive at both ends', () => {
  assert.equal(core.inRange('2026-12-01', '2026-12-01', '2026-12-07'), true);
  assert.equal(core.inRange('2026-12-07', '2026-12-01', '2026-12-07'), true);
  assert.equal(core.inRange('2026-11-30', '2026-12-01', '2026-12-07'), false);
  assert.equal(core.inRange('2026-12-08', '2026-12-01', '2026-12-07'), false);
});
