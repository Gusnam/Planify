'use strict';
/* ICS export/import — the calendar feed and the .ics file reader. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/assets/js/planify-core.js');

const feed = () => core.buildICS({
  now: new Date(2026, 11, 6, 10, 0, 0),
  meetings: [{ id: 'm1', date: '2026-12-06', time: '14:30', title: 'Sync, weekly', with: 'Ali' }],
  tasks: [{ id: 1, deadline: '2026-12-07', title: 'Essay', priority: 'High', category: 'Study' }]
});

test('icsEscape shields the characters ICS treats as syntax', () => {
  assert.equal(core.icsEscape('a,b'), 'a\\,b');
  assert.equal(core.icsEscape('a;b'), 'a\\;b');
  assert.equal(core.icsEscape('line1\nline2'), 'line1\\nline2');
  assert.equal(core.icsEscape('C:\\path'), 'C:\\\\path');
});

test('icsEscape and icsUnescape round-trip real text', () => {
  ['Sync, weekly', 'Phase 1; then phase 2', 'two\nlines', 'plain text'].forEach(s => {
    assert.equal(core.icsUnescape(core.icsEscape(s)), s, s);
  });
});

test('buildICS writes a well-formed calendar', () => {
  const ics = feed();
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'must open the calendar');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'), 'must close the calendar');
  assert.match(ics, /VERSION:2\.0/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.equal((ics.match(/END:VEVENT/g) || []).length, 2);
});

test('buildICS writes meetings as timed events', () => {
  const ics = feed();
  assert.match(ics, /DTSTART:20261206T143000/);
  assert.match(ics, /DTEND:20261206T153000/);           // meetings run an hour
  assert.match(ics, /SUMMARY:Sync\\, weekly/);           // comma escaped
  assert.match(ics, /DESCRIPTION:with Ali/);
});

test('buildICS writes tasks as all-day events the day they are due', () => {
  const ics = feed();
  assert.match(ics, /DTSTART;VALUE=DATE:20261207/);
  assert.match(ics, /DTEND;VALUE=DATE:20261208/);
  assert.match(ics, /SUMMARY:Task due: Essay/);
  assert.match(ics, /CATEGORIES:Study/);
});

test('buildICS copes with an empty calendar', () => {
  const ics = core.buildICS({ now: new Date(2026, 11, 6) });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 0);
});

test('parseICS reads back what buildICS wrote', () => {
  const events = core.parseICS(feed());
  assert.equal(events.length, 2);

  const meeting = events[0];
  assert.equal(meeting.summary, 'Sync, weekly');         // unescaped
  assert.equal(meeting.description, 'with Ali');
  assert.equal(meeting.allDay, false);

  const task = events[1];
  assert.equal(task.summary, 'Task due: Essay');
  assert.equal(task.description, 'High priority · Study');
  assert.equal(task.allDay, true);

  assert.ok(events.every(e => e.start instanceof Date));
});

test('parseICS unfolds continuation lines', () => {
  const text = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:Folded title',
    'DESCRIPTION:line one',
    '  line two',
    'DTSTART:20261206T143000',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const events = core.parseICS(text);
  assert.equal(events.length, 1);
  assert.equal(events[0].summary, 'Folded title');
  assert.equal(events[0].description, 'line one line two');
});

test('parseICS ignores anything without a start or a title', () => {
  assert.deepEqual(core.parseICS(''), []);
  assert.deepEqual(core.parseICS(null), []);
  assert.deepEqual(core.parseICS(undefined), []);
  assert.deepEqual(core.parseICS('BEGIN:VEVENT\r\nSUMMARY:Orphan\r\nEND:VEVENT\r\n'), []);
  assert.deepEqual(core.parseICS('BEGIN:VEVENT\r\nDTSTART:20261206T143000\r\nEND:VEVENT\r\n'), []);
});

test('parseICS reads a feed it did not write (Google/Outlook shape)', () => {
  const text = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'BEGIN:VEVENT',
    'DTSTART:20261206T140000Z',
    'DTEND:20261206T150000Z',
    'SUMMARY:Office hours',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const events = core.parseICS(text);
  assert.equal(events.length, 1);
  assert.equal(events[0].summary, 'Office hours');
  assert.equal(events[0].allDay, false);
  assert.equal(events[0].start.toISOString(), '2026-12-06T14:00:00.000Z');
});
