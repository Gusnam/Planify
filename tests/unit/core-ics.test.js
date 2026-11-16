/* Unit tests — ICS export (buildICS) + import (parseICS), RFC 5545 basics */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../../public/assets/js/planify-core.js');

/* fixture mirrors the app's seed shape: 5 meetings + 6 tasks = 11 VEVENTs */
const MEETINGS = [
  { id: 1, title: 'PHP clinic',   date: '2026-11-16', time: '10:00', with: 'Sara' },
  { id: 2, title: 'Lab review',   date: '2026-11-18', time: '14:00', with: 'Youssef' },
  { id: 3, title: 'Project sync', date: '2026-11-19', time: '09:30', with: 'Team' },
  { id: 4, title: 'Office hours', date: '2026-11-17', time: '16:00', with: 'Prof. Alami' },
  { id: 5, title: 'Defense prep', date: '2026-11-24', time: '11:00', with: 'Group B' }
];
const TASKS = [
  { id: 1, title: 'Finish PHP assignment', deadline: '2026-11-15', priority: 'High',   category: 'Study' },
  { id: 2, title: 'Prepare Unix lab report', deadline: '2026-11-12', priority: 'High', category: 'Study' },
  { id: 3, title: 'Review JavaScript chapter', deadline: '2026-11-13', priority: 'Medium', category: 'Study' },
  { id: 4, title: 'Plan team presentation', deadline: '2026-11-18', priority: 'Medium', category: 'Project' },
  { id: 5, title: 'Update portfolio', deadline: '2026-11-21', priority: 'Low', category: 'Personal' },
  { id: 6, title: 'Submit database exercise', deadline: '2026-11-09', priority: 'Medium', category: 'Study' }
];
const NOW = new Date(Date.UTC(2026, 10, 15, 9, 30, 0));

test('buildICS: 5 meetings + 6 tasks = 11 VEVENTs inside one VCALENDAR', () => {
  const ics = CORE.buildICS({ meetings: MEETINGS, tasks: TASKS, now: NOW });
  const lines = ics.split('\r\n');
  assert.equal(lines.filter(l => l === 'BEGIN:VCALENDAR').length, 1);
  assert.equal(lines.filter(l => l === 'END:VCALENDAR').length, 1);
  assert.equal(lines.filter(l => l === 'BEGIN:VEVENT').length, 11);
  assert.equal(lines.filter(l => l === 'END:VEVENT').length, 11);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('PRODID:-//Planify//Front-end prototype//EN'));
});

test('buildICS: meetings are timed, tasks are all-day VALUE=DATE', () => {
  const ics = CORE.buildICS({ meetings: MEETINGS, tasks: TASKS, now: NOW });
  assert.ok(ics.includes('DTSTART:20261116T100000'), 'meeting start is local time');
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261115'), 'task deadline is an all-day date');
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261116'), 'all-day task ends the next day');
  assert.ok(ics.includes('SUMMARY:Task due: Finish PHP assignment'));
  assert.ok(ics.includes('UID:planify-meeting-1@planify'));
  assert.ok(ics.includes('UID:planify-task-6@planify'));
  assert.ok(ics.includes('DTSTAMP:20261115T093000Z'), 'stamp comes from the fixed now');
});

test('icsEscape / icsUnescape round-trip special characters', () => {
  const raw = 'A, B; C\nD\\E';
  const esc = CORE.icsEscape(raw);
  assert.ok(!esc.includes('\n'), 'newlines become \\n');
  assert.ok(esc.includes('\\,'), 'commas are escaped');
  assert.ok(esc.includes('\\;'), 'semicolons are escaped');
  assert.equal(CORE.icsUnescape(esc), raw);
});

test('parseICS: reads the app export back — 11 events', () => {
  const ics = CORE.buildICS({ meetings: MEETINGS, tasks: TASKS, now: NOW });
  const events = CORE.parseICS(ics);
  assert.equal(events.length, 11);
  assert.ok(events.every(e => e.start instanceof Date && !isNaN(e.start)));
  const summaries = events.map(e => e.summary);
  assert.ok(summaries.includes('PHP clinic'));
  assert.ok(summaries.includes('Task due: Update portfolio'));
});

test('parseICS: unfolds RFC 5545 continuation lines', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:Introduction to da',
    ' tabases and normalisation',
    'DTSTART;VALUE=DATE:20261120',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const [ev] = CORE.parseICS(ics);
  assert.equal(ev.summary, 'Introduction to databases and normalisation');
});

test('parseICS: all-day vs timed, escaping, and garbage tolerance', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:Team\\, sync\\nbring notes',   // RFC 5545 escaped comma + newline
    'DTSTART:20261119T140000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:No start date — dropped',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261117',
    'END:VEVENT',
    'random noise line',
    'END:VCALENDAR'
  ].join('\r\n');
  const events = CORE.parseICS(ics);
  assert.equal(events.length, 1, 'events without a summary or start are dropped');
  assert.equal(events[0].summary, 'Team, sync\nbring notes');
  assert.equal(events[0].allDay, false);
  assert.equal(events[0].start.getHours(), 14);
});

test('parseICS: empty / invalid input yields no events', () => {
  assert.deepEqual(CORE.parseICS(''), []);
  assert.deepEqual(CORE.parseICS(null), []);
  assert.deepEqual(CORE.parseICS('not an ics file at all'), []);
});
