/* Unit tests — quiet hours + desktop reminder planning */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../../public/assets/js/planify-core.js');

test('toMinutes parses HH:MM and rejects nonsense', () => {
  assert.equal(CORE.toMinutes('00:00'), 0);
  assert.equal(CORE.toMinutes('07:30'), 450);
  assert.equal(CORE.toMinutes('23:59'), 1439);
  assert.equal(CORE.toMinutes('24:00'), null);
  assert.equal(CORE.toMinutes('07:60'), null);
  assert.equal(CORE.toMinutes(''), null);
  assert.equal(CORE.toMinutes(null), null);
});

const at = iso => new Date(iso);

test('inQuietHours: plain window [start, end)', () => {
  assert.equal(CORE.inQuietHours(at('2026-11-15T22:00:00'), '22:00', '07:00'), true, 'start is inclusive');
  assert.equal(CORE.inQuietHours(at('2026-11-15T21:59:00'), '22:00', '07:00'), false);
  assert.equal(CORE.inQuietHours(at('2026-11-15T12:00:00'), '12:00', '13:00'), true);
  assert.equal(CORE.inQuietHours(at('2026-11-15T13:00:00'), '12:00', '13:00'), false, 'end is exclusive');
});

test('inQuietHours: the window wraps midnight', () => {
  assert.equal(CORE.inQuietHours(at('2026-11-15T23:30:00'), '22:00', '07:00'), true);
  assert.equal(CORE.inQuietHours(at('2026-11-16T06:59:00'), '22:00', '07:00'), true);
  assert.equal(CORE.inQuietHours(at('2026-11-16T07:00:00'), '22:00', '07:00'), false);
  assert.equal(CORE.inQuietHours(at('2026-11-16T10:00:00'), '22:00', '07:00'), false);
});

test('inQuietHours: start === end means never quiet', () => {
  assert.equal(CORE.inQuietHours(at('2026-11-15T22:00:00'), '22:00', '22:00'), false);
  assert.equal(CORE.inQuietHours(at('2026-11-15T22:00:00'), 'bogus', '07:00'), false, 'invalid input never silences');
});

const TASKS = [
  { id: 1, title: 'Due tomorrow', deadline: '2026-11-16', priority: 'High',   category: 'Study', status: 'To do' },
  { id: 2, title: 'Due next month', deadline: '2026-12-20', priority: 'Low',  category: 'Study', status: 'To do' },
  { id: 3, title: 'Done task', deadline: '2026-11-16', priority: 'High',      category: 'Study', status: 'Completed' }
];
const MEETINGS = [
  { id: 1, title: 'PHP clinic', date: '2026-11-16', time: '10:00', with: 'Sara' },
  { id: 2, title: 'Far off', date: '2026-12-01', time: '10:00', with: 'Sara' }
];

test('planReminders: fires 24h before a deadline, at the deadline stops', () => {
  const inWindow = CORE.planReminders({
    tasks: TASKS, meetings: [],
    now: new Date('2026-11-15T12:00:00'), seen: []
  });
  const taskAlerts = inWindow.filter(r => r.key.startsWith('task:1'));
  assert.equal(taskAlerts.length, 1, '24 h warning window is open');
  assert.match(taskAlerts[0].title, /Task due tomorrow: Due tomorrow/);
  assert.equal(inWindow.filter(r => r.key.startsWith('task:2')).length, 0, 'far deadline stays silent');
  assert.equal(inWindow.filter(r => r.key.startsWith('task:3')).length, 0, 'completed tasks never alert');

  const after = CORE.planReminders({ tasks: TASKS, meetings: [], now: new Date('2026-11-16T09:00:01'), seen: [] });
  assert.equal(after.filter(r => r.key.startsWith('task:')).length, 0, 'window closed at 09:00 on the due day');
});

test('planReminders: fires in the 30 minutes before a meeting starts', () => {
  const soon = CORE.planReminders({
    tasks: [], meetings: MEETINGS,
    now: new Date('2026-11-16T09:45:00'), seen: []
  });
  assert.equal(soon.length, 1);
  assert.equal(soon[0].key, 'meeting:1:2026-11-16T10:00');
  assert.match(soon[0].title, /Starting in 30 min: PHP clinic/);

  const early = CORE.planReminders({ tasks: [], meetings: MEETINGS, now: new Date('2026-11-16T08:00:00'), seen: [] });
  assert.equal(early.length, 0, 'too early to alert');

  const started = CORE.planReminders({ tasks: [], meetings: MEETINGS, now: new Date('2026-11-16T10:00:01'), seen: [] });
  assert.equal(started.length, 0, 'no alert after the start');
});

test('planReminders: seen keys suppress duplicates, mixed data works', () => {
  const now = new Date('2026-11-15T12:00:00');
  const first = CORE.planReminders({ tasks: TASKS, meetings: [], now, seen: [] });
  assert.equal(first.length, 1);
  const second = CORE.planReminders({ tasks: TASKS, meetings: [], now, seen: first.map(r => r.key) });
  assert.equal(second.length, 0, 'the same occurrence never fires twice');
  const mixed = CORE.planReminders({
    tasks: TASKS, meetings: MEETINGS,
    now: new Date('2026-11-16T09:45:00'),
    seen: ['task:1:2026-11-16']
  });
  assert.equal(mixed.length, 1, 'meeting alert survives while the seen task stays quiet');
  assert.match(mixed[0].title, /PHP clinic/);
});

test('planReminders: every alert carries a stable key + readable body', () => {
  const alerts = CORE.planReminders({ tasks: TASKS, meetings: MEETINGS, now: new Date('2026-11-16T09:45:00'), seen: [] });
  alerts.forEach(a => {
    assert.ok(a.key && a.title && a.body, 'key/title/body present');
    assert.equal(typeof a.key, 'string');
  });
});
