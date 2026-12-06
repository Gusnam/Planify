'use strict';
/* Desktop reminders — the 24h task warning and the 30min meeting warning. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/assets/js/planify-core.js');

const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi);

const dueTask = { id: 7, title: 'Essay', deadline: '2026-12-07', status: 'To do', priority: 'High', category: 'Study' };
const meeting = { id: 'm1', date: '2026-12-06', time: '14:30', title: 'Sync', with: 'Ali' };

test('a task reminder fires inside its 24 hour window', () => {
  const out = core.planReminders({ tasks: [dueTask], meetings: [], now: at(2026, 12, 6, 12, 0) });
  assert.equal(out.length, 1);
  assert.equal(out[0].key, 'task:7:2026-12-07');
  assert.equal(out[0].title, 'Task due tomorrow: Essay');
  assert.equal(out[0].body, 'High priority · Study — due 7 Dec');
});

test('a task reminder stays silent outside its window', () => {
  // too early: more than 24h before the 09:00 deadline
  assert.equal(core.planReminders({ tasks: [dueTask], now: at(2026, 12, 5, 12, 0) }).length, 0);
  // exactly at the deadline — the moment has passed
  assert.equal(core.planReminders({ tasks: [dueTask], now: at(2026, 12, 7, 9, 0) }).length, 0);
  // long past it
  assert.equal(core.planReminders({ tasks: [dueTask], now: at(2026, 12, 9, 9, 0) }).length, 0);
});

test('a task opens its window exactly 24 hours before it is due', () => {
  const out = core.planReminders({ tasks: [dueTask], now: at(2026, 12, 6, 9, 0) });
  assert.equal(out.length, 1);
});

test('completed tasks never remind', () => {
  const done = Object.assign({}, dueTask, { status: 'Completed' });
  assert.equal(core.planReminders({ tasks: [done], now: at(2026, 12, 6, 12, 0) }).length, 0);
});

test('a meeting reminder covers the half hour before it starts', () => {
  const out = core.planReminders({ tasks: [], meetings: [meeting], now: at(2026, 12, 6, 14, 15) });
  assert.equal(out.length, 1);
  assert.equal(out[0].key, 'meeting:m1:2026-12-06T14:30');
  assert.equal(out[0].title, 'Starting in 30 min: Sync');
  assert.equal(out[0].body, 'with Ali · 14:30');
});

test('a meeting stops reminding the moment it begins', () => {
  assert.equal(core.planReminders({ tasks: [], meetings: [meeting], now: at(2026, 12, 6, 14, 30) }).length, 0);
  assert.equal(core.planReminders({ tasks: [], meetings: [meeting], now: at(2026, 12, 6, 15, 0) }).length, 0);
});

test('a meeting stays silent before its 30 minute window', () => {
  assert.equal(core.planReminders({ tasks: [], meetings: [meeting], now: at(2026, 12, 6, 13, 59) }).length, 0);
  assert.equal(core.planReminders({ tasks: [], meetings: [meeting], now: at(2026, 12, 6, 13, 0) }).length, 0);
});

test('every reminder fires exactly once per occurrence', () => {
  const now = at(2026, 12, 6, 12, 0);
  const first = core.planReminders({ tasks: [dueTask], meetings: [], now });
  assert.equal(first.length, 1);

  const again = core.planReminders({ tasks: [dueTask], meetings: [], now, seen: [first[0].key] });
  assert.equal(again.length, 0);

  // the same task, moved to a later deadline, is a fresh occurrence —
  // and the clock has to be inside the new window for it to fire
  const moved = Object.assign({}, dueTask, { deadline: '2026-12-08' });
  const later = core.planReminders({
    tasks: [moved],
    meetings: [],
    now: at(2026, 12, 7, 12, 0),
    seen: [first[0].key]
  });
  assert.equal(later.length, 1);
  assert.equal(later[0].key, 'task:7:2026-12-08');
});

test('a meeting and a task due together both fire', () => {
  const out = core.planReminders({
    tasks: [dueTask],
    meetings: [meeting],
    now: at(2026, 12, 6, 14, 15)
  });
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(o => o.key).sort(), ['meeting:m1:2026-12-06T14:30', 'task:7:2026-12-07']);
});

test('empty input produces no reminders', () => {
  assert.deepEqual(core.planReminders({ now: at(2026, 12, 6, 12, 0) }), []);
  assert.deepEqual(core.planReminders({ tasks: [], meetings: [], now: at(2026, 12, 6, 12, 0) }), []);
});
