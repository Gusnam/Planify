'use strict';
/* Priorities, sorting and the "Up next" queue. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/assets/js/planify-core.js');

test('priorityRank orders High first and unknown priorities last', () => {
  assert.equal(core.priorityRank('High'), 1);
  assert.equal(core.priorityRank('Medium'), 2);
  assert.equal(core.priorityRank('Low'), 3);
  assert.equal(core.priorityRank('Urgent'), 4);
  assert.equal(core.priorityRank(undefined), 4);
});

test('priorityChip mirrors the rank', () => {
  assert.equal(core.priorityChip('High'), 'P1');
  assert.equal(core.priorityChip('Medium'), 'P2');
  assert.equal(core.priorityChip('Low'), 'P3');
  assert.equal(core.priorityChip('Urgent'), 'P?');
});

/* A: far off but urgent. B: soon and casual. C: soon and urgent. */
const sample = () => ([
  { id: 1, title: 'Far off but urgent', deadline: '2026-12-20', priority: 'High', status: 'To do' },
  { id: 2, title: 'Soon and casual', deadline: '2026-12-10', priority: 'Low', status: 'To do' },
  { id: 3, title: 'Soon and urgent', deadline: '2026-12-10', priority: 'High', status: 'To do' }
]);

test('sortTasks smart uses the due date, then priority', () => {
  assert.deepEqual(core.sortTasks(sample(), 'smart').map(t => t.id), [3, 2, 1]);
});

test('sortTasks defaults to smart when no mode is given', () => {
  assert.deepEqual(core.sortTasks(sample()).map(t => t.id), [3, 2, 1]);
});

test('sortTasks due ignores priority', () => {
  assert.deepEqual(core.sortTasks(sample(), 'due').map(t => t.id), [2, 3, 1]);
});

test('sortTasks priority puts High first regardless of date', () => {
  assert.deepEqual(core.sortTasks(sample(), 'priority').map(t => t.id), [3, 1, 2]);
});

test('sortTasks manual keeps the incoming order', () => {
  assert.deepEqual(core.sortTasks(sample(), 'manual').map(t => t.id), [1, 2, 3]);
});

test('sortTasks never reorders the array it was handed', () => {
  const input = sample();
  core.sortTasks(input, 'smart');
  assert.deepEqual(input.map(t => t.id), [1, 2, 3]);
});

test('sortTasks tolerates an empty list', () => {
  assert.deepEqual(core.sortTasks([], 'smart'), []);
  assert.deepEqual(core.sortTasks(null, 'smart'), []);
});

test('reasonFor explains why a task is next in line', () => {
  assert.equal(core.reasonFor({ deadline: '2026-12-01' }, '2026-12-06'), 'Overdue by 5 days');
  assert.equal(core.reasonFor({ deadline: '2026-12-05' }, '2026-12-06'), 'Overdue by 1 day');
  assert.equal(core.reasonFor({ deadline: '2026-12-06' }, '2026-12-06'), 'Due today');
  assert.equal(core.reasonFor({ deadline: '2026-12-07' }, '2026-12-06'), 'Due tomorrow');
  assert.equal(core.reasonFor({ deadline: '2026-12-20' }, '2026-12-06'), 'Due 20 Dec');
});

test('rankTasks drops completed work and keeps soonest first', () => {
  const out = core.rankTasks([
    { id: 1, title: 'a', deadline: '2026-12-20', priority: 'Low', status: 'To do' },
    { id: 2, title: 'b', deadline: '2026-12-10', priority: 'Low', status: 'Completed' },
    { id: 3, title: 'c', deadline: '2026-12-08', priority: 'High', status: 'To do' },
    { id: 4, title: 'd', deadline: '2026-12-12', priority: 'High', status: 'In progress' }
  ], '2026-12-06');
  assert.deepEqual(out.map(x => x.task.id), [3, 4, 1]);
  assert.equal(out[0].reason, 'Due 8 Dec');
  assert.ok(out.every(x => typeof x.reason === 'string'));
});

test('recurringCopy schedules next week without touching the original', () => {
  const original = { id: 9, title: 'Weekly', deadline: '2026-12-07', status: 'Completed', repeat: true, priority: 'High', category: 'Study' };
  const copy = core.recurringCopy(original, 100);

  assert.equal(copy.id, 100);
  assert.equal(copy.deadline, '2026-12-14');
  assert.equal(copy.status, 'To do');
  assert.equal(copy.spawnedBy, 9);
  assert.equal(copy.title, 'Weekly');
  assert.equal(copy.repeat, true);

  assert.equal(original.id, 9);
  assert.equal(original.deadline, '2026-12-07');
  assert.equal(original.status, 'Completed');
});

test('productivity rounds to a whole percent and never divides by zero', () => {
  assert.equal(core.productivity(3, 4), 75);
  assert.equal(core.productivity(1, 3), 33);
  assert.equal(core.productivity(0, 5), 0);
  assert.equal(core.productivity(0, 0), 0);
});
