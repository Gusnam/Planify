/* ============================================================
   PLANIFY — pure logic core (no DOM, no storage, no timers)
   ------------------------------------------------------------
   Loaded by the browser app as `window.PLANIFY_CORE` (script tag
   before planify.js) and required directly by the node unit
   tests (`module.exports`). Every function is side-effect free:
   plain values in, plain values out.
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PLANIFY_CORE = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------------- dates ---------------- */
  function isoDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  /* ISO → Date at midday (avoids DST edge cases when adding days) */
  function parseIso(iso) { return new Date(String(iso) + 'T12:00:00'); }
  function addDays(iso, n) { var d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); }
  function daysBetween(from, to) { return Math.round((parseIso(to) - parseIso(from)) / 86400000); }
  function formatShort(iso) { var d = parseIso(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function todayIso(now) { return isoDate(now || new Date()); }
  /* Monday-based [start, end] bounds of the week containing `iso` */
  function weekBounds(iso) {
    var d = parseIso(iso);
    var offset = (d.getDay() + 6) % 7; // 0 = Monday
    var start = addDays(iso, -offset);
    return { start: start, end: addDays(start, 6) };
  }
  function inRange(iso, start, end) { return iso >= start && iso <= end; }

  /* ---------------- priorities + sorting ---------------- */
  function priorityRank(p) { return p === 'High' ? 1 : p === 'Medium' ? 2 : p === 'Low' ? 3 : 4; }
  /* P1/P2/P3 chip label — the data keeps High/Medium/Low for filters */
  function priorityChip(p) { var r = priorityRank(p); return r === 4 ? 'P?' : 'P' + r; }

  /* mode: 'smart' (default — due date, ties broken by priority),
           'due'      — due date only,
           'priority' — priority first, ties broken by due date,
           'manual'   — keep the incoming order */
  function sortTasks(list, mode) {
    var arr = (list || []).slice();
    if (mode === 'manual') return arr;
    if (mode === 'priority') {
      arr.sort(function (a, b) { return priorityRank(a.priority) - priorityRank(b.priority) || a.deadline.localeCompare(b.deadline); });
      return arr;
    }
    if (mode === 'due') {
      arr.sort(function (a, b) { return a.deadline.localeCompare(b.deadline); });
      return arr;
    }
    /* smart */
    arr.sort(function (a, b) {
      return a.deadline.localeCompare(b.deadline) || priorityRank(a.priority) - priorityRank(b.priority);
    });
    return arr;
  }

  /* Human reason line for why a task is next in line */
  function reasonFor(task, today) {
    var n = daysBetween(today, task.deadline); // negative → overdue
    if (n < 0) { var d = -n; return 'Overdue by ' + d + ' day' + (d === 1 ? '' : 's'); }
    if (n === 0) return 'Due today';
    if (n === 1) return 'Due tomorrow';
    return 'Due ' + formatShort(task.deadline);
  }

  /* The dashboard "Up next" queue: open tasks, soonest due first,
     priority breaking ties. Returns [{task, reason}] top-first. */
  function rankTasks(list, today) {
    return sortTasks((list || []).filter(function (t) { return t.status !== 'Completed'; }), 'smart')
      .map(function (t) { return { task: t, reason: reasonFor(t, today) }; });
  }

  /* ---------------- focus statistics ---------------- */
  /* days: {'YYYY-MM-DD': minutes} */
  function focusStats(days, sessions, today) {
    days = days || {};
    var i, iso;
    var chart = [];
    for (i = 13; i >= 0; i--) {
      iso = addDays(today, -i);
      chart.push({ iso: iso, mins: Number(days[iso]) || 0 });
    }
    var total = 0, activeDays = 0, weekMins = 0;
    var bounds = weekBounds(today);
    for (iso in days) {
      var m = Number(days[iso]) || 0;
      if (m > 0) { total += m; activeDays++; }
      if (inRange(iso, bounds.start, bounds.end)) weekMins += m;
    }
    /* current streak: consecutive days with focus, counting back from
       today — an empty today does not break it (the day isn't over) */
    var streak = 0, cursor = today;
    if (!(Number(days[cursor]) > 0)) cursor = addDays(cursor, -1);
    while (Number(days[cursor]) > 0) { streak++; cursor = addDays(cursor, -1); }
    /* best streak anywhere in the stored history */
    var active = Object.keys(days).filter(function (k) { return Number(days[k]) > 0; }).sort();
    var best = 0, run = 0, prev = null;
    for (i = 0; i < active.length; i++) {
      run = (prev && daysBetween(prev, active[i]) === 1) ? run + 1 : 1;
      if (run > best) best = run;
      prev = active[i];
    }
    var last14 = chart.reduce(function (s, c) { return s + c.mins; }, 0);
    return {
      chart: chart,
      total: total,
      sessions: Number(sessions) || 0,
      streak: streak,
      best: best,
      weekMins: weekMins,
      last14: last14,
      avg14: Math.round(last14 / 14),
      activeDays: activeDays
    };
  }

  /* ---------------- weekly review ---------------- */
  function weekReview(opts) {
    var tasks = opts.tasks || [], meetings = opts.meetings || [];
    var focusDays = opts.focusDays || {};
    var today = opts.today;
    var bounds = weekBounds(today);
    var planned = tasks.filter(function (t) { return inRange(t.deadline, bounds.start, bounds.end); });
    var completed = planned.filter(function (t) { return t.status === 'Completed'; });
    var slipped = tasks
      .filter(function (t) { return t.status !== 'Completed' && t.deadline < today; })
      .sort(function (a, b) { return a.deadline.localeCompare(b.deadline); })
      .map(function (t) {
        return {
          id: t.id, title: t.title, deadline: t.deadline, priority: t.priority,
          daysOverdue: -daysBetween(today, t.deadline)
        };
      });
    var focusMins = 0;
    for (var iso in focusDays) if (inRange(iso, bounds.start, bounds.end)) focusMins += Number(focusDays[iso]) || 0;
    var weekMeetings = meetings.filter(function (m) { return inRange(m.date, bounds.start, bounds.end); });
    return {
      start: bounds.start,
      end: bounds.end,
      planned: planned.length,
      completed: completed.length,
      pct: planned.length ? Math.round(completed.length / planned.length * 100) : 0,
      slipped: slipped,
      focusMins: focusMins,
      meetings: weekMeetings.length,
      open: planned.length - completed.length
    };
  }

  /* ---------------- quiet hours ---------------- */
  function toMinutes(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return null;
    var h = Number(m[1]), min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }
  /* true when `date` falls inside [start, end) — the window may wrap
     midnight (22:00 → 07:00). start === end means "never". */
  function inQuietHours(date, start, end) {
    var s = toMinutes(start), e = toMinutes(end);
    if (s === null || e === null || s === e) return false;
    var now = date.getHours() * 60 + date.getMinutes();
    return s < e ? (now >= s && now < e) : (now >= s || now < e);
  }

  /* ---------------- recurring tasks ---------------- */
  /* next week's copy of a weekly task (pure — caller inserts it) */
  function recurringCopy(task, newId) {
    return Object.assign({}, task, {
      id: newId,
      deadline: addDays(task.deadline, 7),
      status: 'To do',
      spawnedBy: task.id
    });
  }

  /* ---------------- productivity metrics ---------------- */
  function productivity(completed, total) { return total ? Math.round(completed / total * 100) : 0; }

  /* ---------------- ICS export ---------------- */
  function icsEscape(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function buildICS(data) {
    var meetings = (data && data.meetings) || [];
    var tasks = (data && data.tasks) || [];
    var now = (data && data.now) || new Date();
    var fmtLocal = function (d) {
      return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00';
    };
    var fmtDate = function (d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); };
    var stamp = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) + 'T' +
      pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z';
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planify//Task and Appointment Management System//EN',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Planify'];
    meetings.forEach(function (m) {
      var start = new Date(m.date + 'T' + m.time + ':00');
      var end = new Date(start.getTime() + 60 * 60 * 1000);
      lines.push('BEGIN:VEVENT', 'UID:planify-meeting-' + m.id + '@planify', 'DTSTAMP:' + stamp,
        'DTSTART:' + fmtLocal(start), 'DTEND:' + fmtLocal(end),
        'SUMMARY:' + icsEscape(m.title), 'DESCRIPTION:' + icsEscape('with ' + m.with), 'END:VEVENT');
    });
    tasks.forEach(function (t) {
      var start = new Date(t.deadline + 'T12:00:00');
      var end = new Date(start); end.setDate(end.getDate() + 1);
      lines.push('BEGIN:VEVENT', 'UID:planify-task-' + t.id + '@planify', 'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + fmtDate(start), 'DTEND;VALUE=DATE:' + fmtDate(end),
        'SUMMARY:' + icsEscape('Task due: ' + t.title),
        'DESCRIPTION:' + icsEscape(t.priority + ' priority · ' + t.category),
        'CATEGORIES:' + icsEscape(t.category), 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  /* ---------------- ICS import ---------------- */
  function icsUnescape(s) {
    return String(s).replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
  }
  function parseIcsDate(v) { // YYYYMMDD → Date at midday
    return new Date(Number(v.slice(0, 4)), Number(v.slice(4, 6)) - 1, Number(v.slice(6, 8)), 12);
  }
  function parseIcsDateTime(v) { // YYYYMMDDTHHMMSS[Z] → Date (local wall time, or UTC when Z)
    var m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(String(v));
    if (!m) return null;
    if (m[7]) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  }
  /* RFC 5545 reader: unfolds continuation lines and pulls the VEVENTs
     out of a .ics file (Google / Outlook / Apple all export these). */
  function parseICS(text) {
    if (!text) return [];
    var lines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var unfolded = [];
    lines.forEach(function (ln) {
      if ((ln.charAt(0) === ' ' || ln.charAt(0) === '\t') && unfolded.length) unfolded[unfolded.length - 1] += ln.slice(1);
      else unfolded.push(ln);
    });
    var events = [], cur = null;
    unfolded.forEach(function (ln) {
      if (ln === 'BEGIN:VEVENT') { cur = { summary: '', description: '', start: null, end: null, allDay: false }; return; }
      if (ln === 'END:VEVENT') { if (cur && cur.start) events.push(cur); cur = null; return; }
      if (!cur) return;
      var idx = ln.indexOf(':');
      if (idx < 0) return;
      var head = ln.slice(0, idx), value = ln.slice(idx + 1);
      var key = head.split(';')[0].toUpperCase();
      var params = head.split(';').slice(1);
      if (key === 'SUMMARY') cur.summary = icsUnescape(value);
      else if (key === 'DESCRIPTION') cur.description = icsUnescape(value);
      else if (key === 'DTSTART') {
        cur.allDay = params.some(function (p) { return p.toUpperCase() === 'VALUE=DATE'; }) || /^\d{8}$/.test(value);
        cur.start = cur.allDay ? parseIcsDate(value) : parseIcsDateTime(value);
      } else if (key === 'DTEND') {
        cur.end = (/^\d{8}$/.test(value)) ? parseIcsDate(value) : parseIcsDateTime(value);
      }
    });
    return events.filter(function (e) { return e.start && e.summary; });
  }

  /* ---------------- desktop reminders ---------------- */
  /* Which alerts should fire right now? `seen` holds keys already
     notified, so every reminder fires exactly once per occurrence. */
  function planReminders(opts) {
    var tasks = opts.tasks || [], meetings = opts.meetings || [];
    var now = opts.now || new Date(), seen = opts.seen || [];
    var out = [];
    tasks.forEach(function (t) {
      if (t.status === 'Completed') return;
      var due = new Date(t.deadline + 'T09:00:00');       // assignment day, 09:00
      var from = new Date(due.getTime() - 24 * 3600 * 1000); // 24 h warning
      if (now < from || now >= due) return;
      var key = 'task:' + t.id + ':' + t.deadline;
      if (seen.indexOf(key) !== -1) return;
      out.push({ key: key, title: 'Task due tomorrow: ' + t.title, body: t.priority + ' priority · ' + t.category + ' — due ' + formatShort(t.deadline) });
    });
    meetings.forEach(function (m) {
      var start = new Date(m.date + 'T' + m.time + ':00');
      var from = new Date(start.getTime() - 30 * 60 * 1000); // 30 min warning
      if (now < from || now >= start) return;
      var key = 'meeting:' + m.id + ':' + m.date + 'T' + m.time;
      if (seen.indexOf(key) !== -1) return;
      out.push({ key: key, title: 'Starting in 30 min: ' + m.title, body: 'with ' + m.with + ' · ' + m.time });
    });
    return out;
  }

  return {
    isoDate: isoDate, parseIso: parseIso, addDays: addDays, daysBetween: daysBetween,
    formatShort: formatShort, todayIso: todayIso, weekBounds: weekBounds, inRange: inRange,
    priorityRank: priorityRank, priorityChip: priorityChip, sortTasks: sortTasks,
    reasonFor: reasonFor, rankTasks: rankTasks, focusStats: focusStats, weekReview: weekReview,
    toMinutes: toMinutes, inQuietHours: inQuietHours, recurringCopy: recurringCopy,
    productivity: productivity, icsEscape: icsEscape, buildICS: buildICS, icsUnescape: icsUnescape,
    parseICS: parseICS, planReminders: planReminders
  };
});
