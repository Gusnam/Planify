/* Unit tests — priorities, sorting, the "Up next" ranking, recurring copies */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../../public/assets/js/planify-core.js');

const TASKS = [
  { id: 1, title: 'Late task',      deadline: '2026-11-10', priority: 'Low',    status: 'To do' },
  { id: 2, title: 'High and soon',  deadline: '2026-11-16', priority: 'High',   status: 'To do' },
  { id: 3, title: 'Medium soon',    deadline: '2026-11-16', priority: 'Medium', status: 'To do' },
  { id: 4, title: 'Done already',   deadline: '2026-11-12', priority: 'High',   status: 'Completed' },
  { id: 5, title: 'Far away',       deadline: '2026-11-25', priority: 'Low',    status: 'In progress' }
];

test('priorityRank orders High < Medium < Low < unknown', () => {
  assert.equal(CORE.priorityRank('High'), 1);
  assert.equal(CORE.priorityRank('Medium'), 2);
  assert.equal(CORE.priorityRank('Low'), 3);
  assert.equal(CORE.priorityRank('Weird'), 4);
});

test('priorityChip maps to P1/P2/P3 display labels', () => {
  assert.equal(CORE.priorityChip('High'), 'P1');
  assert.equal(CORE.priorityChip('Medium'), 'P2');
  assert.equal(CORE.priorityChip('Low'), 'P3');
  assert.equal(CORE.priorityChip('???'), 'P?');
});

test('sortTasks smart = due date, priority breaks ties', () => {
  const out = CORE.sortTasks(TASKS, 'smart').map(t => t.title);
  assert.deepEqual(out, ['Late task', 'Done already', 'High and soon', 'Medium soon', 'Far away']);
  // tie on 2026-11-16: High before Medium
  assert.ok(out.indexOf('High and soon') < out.indexOf('Medium soon'));
});

test('sortTasks priority mode puts High first', () => {
  const out = CORE.sortTasks(TASKS, 'priority').map(t => t.priority);
  assert.deepEqual(out, ['High', 'High', 'Medium', 'Low', 'Low']);
});

test('sortTasks due mode ignores priority', () => {
  const out = CORE.sortTasks(TASKS, 'due').map(t => t.deadline);
  assert.deepEqual(out, [...out].sort());
});

test('sortTasks manual keeps the incoming order and never mutates input', () => {
  const input = [...TASKS];
  const out = CORE.sortTasks(input, 'manual');
  assert.deepEqual(out.map(t => t.id), input.map(t => t.id));
  assert.notEqual(out, input);
  assert.deepEqual(TASKS.map(t => t.id), [1, 2, 3, 4, 5]);
});

test('reasonFor reads overdue / today / tomorrow / date', () => {
  assert.equal(CORE.reasonFor({ deadline: '2026-11-12' }, '2026-11-15'), 'Overdue by 3 days');
  assert.equal(CORE.reasonFor({ deadline: '2026-11-14' }, '2026-11-15'), 'Overdue by 1 day');
  assert.equal(CORE.reasonFor({ deadline: '2026-11-15' }, '2026-11-15'), 'Due today');
  assert.equal(CORE.reasonFor({ deadline: '2026-11-16' }, '2026-11-15'), 'Due tomorrow');
  assert.equal(CORE.reasonFor({ deadline: '2026-11-21' }, '2026-11-15'), 'Due 21 Nov');
});

test('rankTasks: open only, overdue first, with reasons', () => {
  const ranked = CORE.rankTasks(TASKS, '2026-11-15');
  assert.equal(ranked.length, 4, 'completed tasks are excluded');
  assert.equal(ranked[0].task.title, 'Late task', 'overdue comes first');
  assert.match(ranked[0].reason, /Overdue/);
  assert.equal(ranked[1].task.title, 'High and soon', 'priority breaks the tie');
  assert.ok(ranked.every(r => r.reason.length > 0), 'every row carries a reason');
});

test('recurringCopy: +7 days, resets status, links back to the parent', () => {
  const parent = { id: 42, title: 'Weekly lab', deadline: '2026-11-16', status: 'Completed', repeat: true, priority: 'High' };
  const copy = CORE.recurringCopy(parent, 99);
  assert.equal(copy.id, 99);
  assert.equal(copy.deadline, '2026-11-23');
  assert.equal(copy.status, 'To do');
  assert.equal(copy.spawnedBy, 42);
  assert.equal(copy.title, 'Weekly lab');
  assert.notEqual(copy, parent, 'copy is a new object');
});

test('productivity rounds to whole percent and guards divide-by-zero', () => {
  assert.equal(CORE.productivity(12, 18), 67);
  assert.equal(CORE.productivity(13, 18), 72);
  assert.equal(CORE.productivity(0, 0), 0);
});
