'use strict';
/* Date-reserved holiday calendar — every table traceable to a source
   (timeanddate, drikpanchang, hebcal, Chinese new-moon chain; see the
   header of holidays.js). Locks the windows so a date can never drift. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../public/assets/js/holidays.js');

function windows(id, year) {
  return H.windowsOfYear(id, year);
}
function firstStart(id, year) {
  const w = windows(id, year);
  assert.ok(w.length, `${id} has no window in ${year}`);
  return w[0].start;
}

/* ------------------------------------------------------- fixed dates */

test('New Year is Jan 1', () => {
  for (const y of [2025, 2026, 2027, 2031]) {
    assert.deepEqual(windows('newyear', y), [{ start: `${y}-01-01`, end: `${y}-01-01` }]);
  }
});

test('Epiphany Jan 6, Orthodox Christmas Jan 7, Navruz Mar 21-23', () => {
  assert.equal(firstStart('epiphany', 2026), '2026-01-06');
  assert.equal(firstStart('orthodox_christmas', 2026), '2026-01-07');
  assert.deepEqual(windows('navruz', 2026), [{ start: '2026-03-21', end: '2026-03-23' }]);
});

test('Songkran Apr 13-15, Obon Aug 13-15, Halloween Oct 31', () => {
  assert.deepEqual(windows('songkran', 2026), [{ start: '2026-04-13', end: '2026-04-15' }]);
  assert.deepEqual(windows('obon', 2026), [{ start: '2026-08-13', end: '2026-08-15' }]);
  assert.deepEqual(windows('halloween', 2026), [{ start: '2026-10-31', end: '2026-10-31' }]);
});

test('Christmas Dec 24-26; Kwanzaa Dec 26 - Jan 1 (wraps the year)', () => {
  assert.deepEqual(windows('christmas', 2026), [{ start: '2026-12-24', end: '2026-12-26' }]);
  const k = windows('kwanzaa', 2026);
  assert.deepEqual(k[0], { start: '2026-12-26', end: '2027-01-01' });
  assert.deepEqual(k[1], { start: '2025-12-26', end: '2026-01-01' });
});

/* ------------------------------------------------------------ Easter */

test('Western Easter 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28',
    2028: '2028-04-16', 2029: '2029-04-01', 2030: '2030-04-21', 2031: '2031-04-13',
  };
  for (const [y, want] of Object.entries(truth)) {
    assert.equal(H.engines.easterWestern(+y), want, `western ${y}`);
    const w = windows('easter', +y)[0];
    assert.deepEqual(w, { start: addDays(want, -2), end: addDays(want, 1) }, `easter window ${y}`);
  }
});

test('Orthodox Easter 3/3 (2025-2027)', () => {
  // 2027 = May 2 (Wikipedia Date of Easter: Julian Apr 19 + 13; the Western
  // gap that year is the maximum 35 days).
  const truth = { 2025: '2025-04-20', 2026: '2026-04-12', 2027: '2027-05-02' };
  for (const [y, want] of Object.entries(truth)) {
    assert.equal(H.engines.easterOrthodox(+y), want, `orthodox ${y}`);
    assert.equal(windows('orthodox_easter', +y)[0].start, addDays(want, -2));
  }
});

function addDays(s, n) {
  const ms = Date.parse(s + 'T00:00:00Z') + n * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/* ------------------------------------------------- Chinese calendar */

test('Chinese New Year 13/13 (2025-2037, timeanddate + new-moon chain)', () => {
  const truth = {
    2025: '2025-01-29', 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26',
    2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23', 2032: '2032-02-11',
    2033: '2033-01-31', 2034: '2034-01-20', 2035: '2035-02-08', 2036: '2036-01-28',
    2037: '2037-02-15',
  };
  for (const [y, want] of Object.entries(truth)) {
    assert.equal(firstStart('cny', +y), want, `cny ${y}`);
    const w = windows('cny', +y)[0];
    assert.equal(w.end, addDays(want, 2), `cny span ${y}`);
  }
});

test('Lantern Festival = CNY + 14 (13/13)', () => {
  for (let y = 2025; y <= 2037; y++) {
    const cny = firstStart('cny', y);
    assert.equal(firstStart('lantern', y), addDays(cny, 14), `lantern ${y}`);
  }
});

test('Mid-Autumn 13/13 (2025-2037, month-8 new moon + 14)', () => {
  const truth = {
    2025: '2025-10-06', 2026: '2026-09-25', 2027: '2027-09-15', 2028: '2028-10-03',
    2029: '2029-09-22', 2030: '2030-09-12', 2031: '2031-10-01', 2032: '2032-09-19',
    2033: '2033-09-08', 2034: '2034-09-27', 2035: '2035-09-16', 2036: '2036-10-04',
    2037: '2037-09-24',
  };
  for (const [y, want] of Object.entries(truth)) {
    assert.equal(firstStart('mid_autumn', +y), want, `mid-autumn ${y}`);
  }
});

test('Qingming 13/13 (2025-2037, sun longitude 15 deg)', () => {
  const truth = {
    2025: '2025-04-04', 2026: '2026-04-05', 2027: '2027-04-05', 2028: '2028-04-04',
    2029: '2029-04-04', 2030: '2030-04-05', 2031: '2031-04-05', 2032: '2032-04-04',
    2033: '2033-04-04', 2034: '2034-04-05', 2035: '2035-04-05', 2036: '2036-04-04',
    2037: '2037-04-04',
  };
  for (const [y, want] of Object.entries(truth)) {
    assert.equal(firstStart('qingming', +y), want, `qingming ${y}`);
  }
});

/* ------------------------------------------- Hindu / Buddhist / Sikh */

test('Holi 7/7 (2025-2031, drikpanchang)', () => {
  const truth = {
    2025: '2025-03-14', 2026: '2026-03-04', 2027: '2027-03-22', 2028: '2028-03-11',
    2029: '2029-02-28', 2030: '2030-03-19', 2031: '2031-03-08',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('holi', +y), want, `holi ${y}`);
});

test('Maha Shivaratri 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-02-26', 2026: '2026-02-15', 2027: '2027-03-06', 2028: '2028-02-23',
    2029: '2029-02-11', 2030: '2030-03-02', 2031: '2031-02-20',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('shivaratri', +y), want, `shivaratri ${y}`);
});

test('Raksha Bandhan 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-08-09', 2026: '2026-08-28', 2027: '2027-08-17', 2028: '2028-08-05',
    2029: '2029-08-23', 2030: '2030-08-13', 2031: '2031-08-02',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('raksha_bandhan', +y), want, `raksha ${y}`);
});

test('Ganesh Chaturthi 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-09-06', 2026: '2026-09-25', 2027: '2027-09-14', 2028: '2028-09-02',
    2029: '2029-09-21', 2030: '2030-09-10', 2031: '2031-09-29',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('ganesh_chaturthi', +y), want, `ganesh ${y}`);
});

test('Krishna Janmashtami 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-08-15', 2026: '2026-09-04', 2027: '2027-08-25', 2028: '2028-08-13',
    2029: '2029-09-02', 2030: '2030-08-22', 2031: '2031-08-10',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('janmashtami', +y), want, `janmashtami ${y}`);
});

test('Rama Navami 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-04-06', 2026: '2026-03-26', 2027: '2027-04-15', 2028: '2028-04-03',
    2029: '2029-04-23', 2030: '2030-04-12', 2031: '2031-04-01',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('rama_navami', +y), want, `rama-navami ${y}`);
});

test('Navratri (Ghatasthapana) 7/7, nine-day span', () => {
  const truth = {
    2025: '2025-09-22', 2026: '2026-10-11', 2027: '2027-09-30', 2028: '2028-09-19',
    2029: '2029-10-08', 2030: '2030-09-28', 2031: '2031-10-17',
  };
  for (const [y, want] of Object.entries(truth)) {
    const w = windows('navratri', +y)[0];
    assert.equal(w.start, want, `navratri ${y}`);
    assert.equal(w.end, addDays(want, 8), `navratri span ${y}`);
  }
});

test('Vaisakhi Apr 13-14 (Drik, 7/7)', () => {
  const truth = {
    2025: ['04-14', '04-14'], 2026: ['04-14', '04-14'], 2027: ['04-14', '04-14'],
    2028: ['04-13', '04-13'], 2029: ['04-14', '04-14'], 2030: ['04-14', '04-14'],
    2031: ['04-14', '04-14'],
  };
  for (const [y, [s, e]] of Object.entries(truth)) {
    const w = windows('vaisakhi', +y)[0];
    assert.equal(w.start, `${y}-${s}`, `vaisakhi start ${y}`);
    assert.equal(w.end, `${y}-${e}`, `vaisakhi end ${y}`);
  }
});

test('Vesak / Buddha Purnima 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-05-12', 2026: '2026-05-01', 2027: '2027-05-20', 2028: '2028-05-08',
    2029: '2029-05-27', 2030: '2030-05-17', 2031: '2031-05-07',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('vesak', +y), want, `vesak ${y}`);
});

test('Diwali 7/7, two-day span (2025-2031)', () => {
  const truth = {
    2025: '2025-10-20', 2026: '2026-11-08', 2027: '2027-10-29', 2028: '2028-10-17',
    2029: '2029-11-05', 2030: '2030-10-26', 2031: '2031-11-14',
  };
  for (const [y, want] of Object.entries(truth)) {
    const w = windows('diwali', +y)[0];
    assert.equal(w.start, want, `diwali ${y}`);
    assert.equal(w.end, addDays(want, 1), `diwali span ${y}`);
  }
});

test('Guru Nanak Gurpurab 7/7 (2025-2031, day of the full moon)', () => {
  const truth = {
    2025: '2025-11-05', 2026: '2026-11-24', 2027: '2027-11-14', 2028: '2028-11-02',
    2029: '2029-11-21', 2030: '2030-11-10', 2031: '2031-11-29',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('guru_nanak', +y), want, `guru-nanak ${y}`);
});

/* ------------------------------------------------------ Islamic dates */

test('Islamic New Year 7/7 (2025-2031, timeanddate Saudi)', () => {
  const truth = {
    2025: '2025-06-26', 2026: '2026-06-16', 2027: '2027-06-06', 2028: '2028-05-25',
    2029: '2029-05-15', 2030: '2030-05-04', 2031: '2031-04-23',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('islamic_new_year', +y), want, `ny ${y}`);
});

test('Ramadan begins 6/6 (2025-2030) and spills across New Year', () => {
  const truth = {
    2025: '2025-03-01', 2026: '2026-02-18', 2027: '2027-02-08',
    2028: '2028-01-28', 2029: '2029-01-16', 2030: '2030-01-06',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('ramadan', +y), want, `ramadan ${y}`);
  // Two ramadans touch 2031: the one that began Dec 26 2030 and Dec 15 2031.
  const w31 = windows('ramadan', 2031).map((w) => w.start);
  assert.deepEqual(w31, ['2030-12-26', '2031-12-15']);
});

test('Eid al-Fitr 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-03-30', 2026: '2026-03-20', 2027: '2027-03-10', 2028: '2028-02-27',
    2029: '2029-02-15', 2030: '2030-02-05', 2031: '2031-01-25',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('eid_fitr', +y), want, `fitr ${y}`);
});

test('Eid al-Adha 7/7 (2025-2031)', () => {
  const truth = {
    2025: '2025-06-06', 2026: '2026-05-27', 2027: '2027-05-16', 2028: '2028-05-05',
    2029: '2029-04-24', 2030: '2030-04-13', 2031: '2031-04-02',
  };
  for (const [y, want] of Object.entries(truth)) assert.equal(firstStart('eid_adha', +y), want, `adha ${y}`);
});

test('Arafah = Eid al-Adha - 1, Ashura = NY + 9, Mawlid = NY + 70 (2025-2031)', () => {
  for (let y = 2025; y <= 2031; y++) {
    const adha = firstStart('eid_adha', y);
    assert.equal(firstStart('arafah', y), addDays(adha, -1), `arafah ${y}`);
  }
  const ny = {
    2025: '2025-06-26', 2026: '2026-06-16', 2027: '2027-06-06', 2028: '2028-05-25',
    2029: '2029-05-15', 2030: '2030-05-04', 2031: '2031-04-23',
  };
  for (const [y, start] of Object.entries(ny)) {
    assert.equal(firstStart('ashura', +y), addDays(start, 9), `ashura ${y}`);
    assert.equal(firstStart('mawlid', +y), addDays(start, 70), `mawlid ${y}`);
  }
  // Mawlid 2026 cross-checked against Wikipedia: Aug 25.
  assert.equal(firstStart('mawlid', 2026), '2026-08-25');
});

test('Ramadan spans 30 days', () => {
  const w = windows('ramadan', 2026)[0];
  assert.equal(w.start, '2026-02-18');
  assert.equal(w.end, '2026-03-19');
});

/* ------------------------------------------------------- Hebrew dates */
// hebcal ground truths (test-heb3.js, validated 160/160): each value is the
// erev — the civil date the Hebrew day begins at sunset — so it IS the
// window start for RH/Purim/Pesach/Shavuot/Chanukah/Sukkot; Yom Kippur's
// window starts S+9 from the year's RH erev.
const T = {
  2025: { rh: '2025-09-22', suk: '2025-10-06', chan: '2025-12-14', pur: '2025-03-13', pes: '2025-04-12', shav: '2025-06-01' },
  2026: { rh: '2026-09-11', suk: '2026-09-25', chan: '2026-12-04', pur: '2026-03-02', pes: '2026-04-01', shav: '2026-05-21' },
  2027: { rh: '2027-10-01', suk: '2027-10-15', chan: '2027-12-24', pur: '2027-03-22', pes: '2027-04-21', shav: '2027-06-10' },
};

test('Rosh Hashana 3/3 (2025-2027, erev + 2 days)', () => {
  for (const y of [2025, 2026, 2027]) {
    const w = windows('rosh_hashana', y)[0];
    assert.deepEqual(w, { start: T[y].rh, end: addDays(T[y].rh, 2) }, `rh ${y}`);
  }
});

test('Yom Kippur = RH erev + 9, Sukkot 10 days from its erev (2025-2027)', () => {
  for (const y of [2025, 2026, 2027]) {
    const yk = windows('yom_kippur', y)[0];
    assert.deepEqual(yk, { start: addDays(T[y].rh, 9), end: addDays(T[y].rh, 10) }, `yk ${y}`);
    const sk = windows('sukkot', y)[0];
    assert.deepEqual(sk, { start: T[y].suk, end: addDays(T[y].suk, 9) }, `sukkot ${y}`);
  }
});

test('Chanukah 8 days from the first candle (2025-2027)', () => {
  for (const y of [2025, 2026, 2027]) {
    const w = windows('chanukah', y).find((x) => x.start.startsWith(String(y)));
    assert.ok(w, `chanukah ${y} occurrence`);
    assert.deepEqual(w, { start: T[y].chan, end: addDays(T[y].chan, 7) }, `chanukah ${y}`);
  }
});

test('Purim 2 days, Pesach 8 days, Shavuot 3 days (2025-2027)', () => {
  for (const y of [2025, 2026, 2027]) {
    assert.deepEqual(windows('purim', y)[0], { start: T[y].pur, end: addDays(T[y].pur, 1) }, `purim ${y}`);
    assert.deepEqual(windows('pesach', y)[0], { start: T[y].pes, end: addDays(T[y].pes, 7) }, `pesach ${y}`);
    assert.deepEqual(windows('shavuot', y)[0], { start: T[y].shav, end: addDays(T[y].shav, 2) }, `shavuot ${y}`);
  }
});

/* -------------------------------------------------------- resolution */

test('active() picks the shortest containing window', () => {
  // Dec 26 2026: Kwanzaa (7d) and Christmas (3d) both contain it -> Christmas.
  assert.equal(H.active('2026-12-26').id, 'christmas');
  // Dec 27 2026: only Kwanzaa.
  assert.equal(H.active('2026-12-27').id, 'kwanzaa');
  // Feb 17 2026: Chinese New Year's day 1.
  assert.equal(H.active('2026-02-17').id, 'cny');
  // Feb 18 2026: CNY day 2 AND Ramadan begins — CNY's 3-day window beats
  // Ramadan's 30-day window under the shortest-window rule.
  assert.equal(H.active('2026-02-18').id, 'cny');
  // Feb 20 2026: past CNY, inside Ramadan.
  assert.equal(H.active('2026-02-20').id, 'ramadan');
  // Apr 4 2026: inside Easter's Good-Friday-to-Easter-Monday window.
  assert.equal(H.active('2026-04-04').id, 'easter');
  // Apr 5 2026: Easter Sunday AND Qingming — the one-day festival wins the
  // day (shortest window beats Easter's 4-day span; no observance is ever
  // fully erased by a longer neighbour).
  assert.equal(H.active('2026-04-05').id, 'qingming');
  // Jan 7 2026: Orthodox Christmas.
  assert.equal(H.active('2026-01-07').id, 'orthodox_christmas');
  // Dec 15 2026: nothing active (Chanukah ended Dec 11).
  assert.equal(H.active('2026-12-15'), null);
  // Bad input never throws.
  assert.equal(H.active('nonsense'), null);
  assert.equal(H.active('2026-13-45'), null);
  assert.equal(H.active('2026-02-30'), null);
});

test('describe() formats the reserved dates for the chip toast', () => {
  assert.equal(H.describe('cny', 2026), '17–19 Feb 2026');
  assert.equal(H.describe('newyear', 2026), 'Jan 1, 2026');
  assert.equal(H.describe('kwanzaa', 2026), 'Dec 26, 2026 – Jan 1, 2027');
  assert.equal(H.describe('ramadan', 2026), 'Feb 18 – Mar 19, 2026');
  assert.equal(H.describe('cny', 1999), null);   // outside the table
});

test('tables degrade gracefully outside their year range', () => {
  assert.equal(H.active('1999-01-01').id, 'newyear');      // fixed dates always work
  assert.equal(H.active('1999-06-15'), null);              // no observance that day
  assert.equal(H.describe('holi', 1999), null);
  assert.deepEqual(H.windowsOfYear('holi', 1999), []);
  // Engines still work for any year.
  assert.equal(H.engines.easterWestern(1990), '1990-04-15');
  assert.equal(H.engines.easterOrthodox(1990), '1990-04-15');
  // Kuwaiti civil fallback outside the observed table (the observed
  // 1 Muharram 1448 is Jun 16; the civil algorithm lands a day earlier).
  assert.equal(H.engines.hijriToGreg(1448, 1, 1), '2026-06-15');
});
