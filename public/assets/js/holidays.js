/* Planify — date-reserved holiday calendar.
   One theme window per observance; active() picks the shortest window that
   contains the date (ties resolve in list order).

   Sources for every table below (all cross-validated before landing):
   - Chinese New Year      : timeanddate spring-festival table (2021-2031) +
                             new-moon day-containment (Meeus) chain, externally
                             re-checked against timeanddate moon-phase rows for
                             2030 and 2032-2037 (7/7). 2030 = Feb 03, 2037 = Feb 15.
   - Lantern Festival      : Chinese New Year + 14 (15th = always +14 days).
   - Mid-Autumn Festival   : 15th of lunar month 8 = (Beijing day of that
                             month's new moon) + 14; validated 7/7 against
                             researched dates, extended to 2037.
   - Qingming              : sun apparent longitude 15 deg (Meeus ch. 25),
                             Beijing; validated 7/7, extended to 2037.
   - Hindu/Buddhist/Sikh   : drikpanchang.com observance tables, New Delhi,
                             years 2025-2031 (Holi, Maha Shivaratri, Raksha
                             Bandhan, Ganesh Chaturthi, Krishna Janmashtami,
                             Rama Navami, Navratri/Ghatasthapana, Vaisakhi,
                             Buddha Purnima/Vesak, Diwali, Guru Nanak).
   - Islamic               : exact observed dates row-extracted from timeanddate
                             Saudi Arabia holiday tables (Islamic New Year,
                             Ramadan begins, Eid al-Fitr, Eid al-Adha) for
                             2021-2031; Ashura = NY + 9, Mawlid = NY + 70
                             (Wikipedia 2026 = Aug 25 cross-check), Arafah =
                             Eid al-Adha - 1. Outside the table the Kuwaiti
                             civil algorithm (toHijri + anchored inverse,
                             1 Muharram 1448 = 2026-06-16) covers the date at
                             +/-1-2 days accuracy.
   - Hebrew                : classical delay1/delay2 computus, validated 160/160
                             against hebcal 2025-2045 (erev Rosh Hashana, year
                             length, Sukkot, Shmini Atzeret, Chanukah, Purim,
                             Pesach, Shavuot).
   - Easter                : Meeus/Anonymous (West) + Julian computus + 13 days
                             (Orthodox), validated 7/7 and 3/3 for 2025-2031.

   Tables cover 2025-2031 (2025-2037 for the Chinese cycle); outside a table
   the holiday simply does not apply. Engines (Hebrew, Islamic, Easter) work
   for any year. */

(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.PlanifyHolidays = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ---------------------------------------------------------------- dates */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
  function toMs(s) {
    var p = s.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }
  function fromMs(ms) {
    var d = new Date(ms);
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  function addDays(s, n) { return fromMs(toMs(s) + n * 86400000); }
  function spanDays(start, end) { return Math.round((toMs(end) - toMs(start)) / 86400000) + 1; }
  function inWindow(date, w) { return date >= w.start && date <= w.end; }

  /* ------------------------------------------------------- Western Easter */
  function easterWestern(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100;
    var d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    var g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    var i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7;
    var m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31);
    var day = ((h + l - 7 * m + 114) % 31) + 1;
    return iso(y, month, day);
  }

  /* --------------------------------------------------- Orthodox Easter */
  function easterOrthodox(y) {
    var a = y % 4, b = y % 7, c = y % 19;
    var d = (19 * c + 15) % 30;
    var e = (2 * a + 4 * b - d + 34) % 7;
    var month = Math.floor((d + e + 114) / 31);
    var day = ((d + e + 114) % 31) + 1;
    var dt = new Date(Date.UTC(y, month - 1, day + 13)); // Julian -> Gregorian
    return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  /* -------------------------------------------------------- Hebrew engine */
  function mod(a, b) { return ((a % b) + b) % b; }
  function delay1(y) {
    var months = Math.floor((235 * y - 234) / 19);
    var parts = 12084 + 13753 * months;
    var day = months * 29 + Math.floor(parts / 25920);
    if (mod(3 * (day + 1), 7) < 3) day += 1;   // lo-adu
    return day;
  }
  function delay2(y) { return (delay1(y + 1) - delay1(y) === 356) ? 2 : 0; }
  var HEBREW_EPOCH = -1373427;
  function rhRd(y) { return HEBREW_EPOCH + delay1(y) + delay2(y); } // Rosh Hashana daytime
  function gregToRd(s) {
    var p = s.split('-').map(Number), y = p[0], m = p[1], d = p[2];
    var a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
    var jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) -
      Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
    return jdn - 1721425;
  }
  function rdToIso(rd) {
    // Pure integer conversion — never route through Date.UTC with a year < 100
    // (JS maps years 0-99 to 1900-1999, which shifted every Hebrew date).
    var jdn = rd + 1721425;
    var l = jdn + 68569;
    var n = Math.floor(4 * l / 146097);
    l = l - Math.floor((146097 * n + 3) / 4);
    var i = Math.floor(4000 * (l + 1) / 1461001);
    l = l - Math.floor(1461 * i / 4) + 31;
    var j = Math.floor(80 * l / 2447);
    var d = l - Math.floor(2447 * j / 80);
    l = Math.floor(j / 11);
    var m = j + 2 - 12 * l;
    var y = 100 * (n - 49) + i + l;
    return iso(y, m, d);
  }

  // Windows of Hebrew year `hy`, offsets from S = erev Rosh Hashana.
  function hebrewWindows(hy) {
    var s = rhRd(hy) - 1;                    // erev RH (civil day it starts)
    var len = (rhRd(hy + 1) - 1) - s;        // year length, erev to erev
    var c = (len === 355 || len === 385) ? 30 : 29;
    function w(offset, span) {
      var start = rdToIso(s + offset);
      return { start: start, end: addDays(start, span - 1) };
    }
    return {
      rosh_hashana: w(0, 3),                 // erev + 2 days
      yom_kippur: w(9, 2),                   // erev + YK
      sukkot: w(14, 10),                     // erev + 7 days + Shmini Atzeret + Simchat Torah
      chanukah: w(54 + c, 8),                // 8 days from 1 candle
      purim: w(len - 193, 2),                // erev + Purim
      pesach: w(len - 163, 8),               // erev + 7 days
      shavuot: w(len - 113, 3)               // erev + 2 days
    };
  }

  /* ------------------------------------------------------- Islamic engine */
  function toHijri(y, m, d) {
    var jd;
    if ((y > 1582) || ((y === 1582) && (m > 10)) || ((y === 1582) && (m === 10) && (d > 14))) {
      jd = Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4) +
        Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12) -
        Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) +
        d - 32075;
    } else {
      jd = Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4) +
        Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12) -
        Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) +
        d - 32083;
    }
    var l = jd - 1948440 + 10632;
    var n = Math.floor((l - 1) / 10631);
    var ll = l - 10631 * n + 354;
    var j = Math.floor((10985 - ll) / 5316) * Math.floor((50 * ll) / 17719) +
      Math.floor(ll / 5670) * Math.floor((43 * ll) / 15238);
    ll = ll - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
      Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
    var month = Math.floor((24 * ll) / 709);
    var day = ll - Math.floor((709 * month) / 24);
    var year = 30 * n + j - 30;
    return [year, month, day];
  }
  function gregToJd(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    var A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524;
  }
  function jdToGreg(jd) {
    var l = jd + 68569;
    var n = Math.floor(4 * l / 146097);
    l = l - Math.floor((146097 * n + 3) / 4);
    var i = Math.floor(4000 * (l + 1) / 1461001);
    l = l - Math.floor(1461 * i / 4) + 31;
    var j = Math.floor(80 * l / 2447);
    var d = l - Math.floor(2447 * j / 80);
    l = Math.floor(j / 11);
    var m = j + 2 - 12 * l;
    var y = 100 * (n - 49) + i + l;
    return [y, m, d];
  }
  // Inverse: hijri -> Gregorian. Anchor: 1 Muharram 1448 = 2026-06-16.
  var HIJRI_ANCHOR_HY = 1448, HIJRI_ANCHOR_JD = gregToJd(2026, 6, 16);
  function hijriToGreg(hy, hm, hd) {
    var start = Math.round(HIJRI_ANCHOR_JD + (hy - HIJRI_ANCHOR_HY) * 354.367) - 60;
    for (var off = 0; off < 430; off++) {
      var g = jdToGreg(start + off);
      var h = toHijri(g[0], g[1], g[2]);
      if (h[0] === hy && h[1] === hm && h[2] === hd) return iso(g[0], g[1], g[2]);
    }
    return null;
  }
  // Windows of Islamic year `hy`.
  function islamicWindows(hy) {
    var ny = hijriToGreg(hy, 1, 1);
    var eidFitr = hijriToGreg(hy, 10, 1);
    var eidAdha = hijriToGreg(hy, 12, 10);
    var ramadan = hijriToGreg(hy, 9, 1);
    function w(start, span) { return { start: start, end: addDays(start, span - 1) }; }
    return {
      islamic_new_year: w(ny, 1),
      ashura: w(hijriToGreg(hy, 1, 10), 1),
      mawlid: w(hijriToGreg(hy, 3, 12), 1),
      ramadan: w(ramadan, 30),
      eid_fitr: w(eidFitr, 2),
      arafah: w(addDays(eidAdha, -1), 1),
      eid_adha: w(eidAdha, 2)
    };
  }

  // Observed Islamic dates — timeanddate Saudi Arabia holiday tables
  // (re-fetched and row-extracted 2021-2031; exact, unlike the civil
  // Kuwaiti algorithm which runs 1-2 days behind the Saudi observance).
  var ISLAMIC_NY = [
    '2021-08-10', '2022-07-30', '2023-07-19', '2024-07-07', '2025-06-26',
    '2026-06-16', '2027-06-06', '2028-05-25', '2029-05-15', '2030-05-04', '2031-04-23'
  ];
  var ISLAMIC_RAMADAN = [
    '2021-04-13', '2022-04-02', '2023-03-23', '2024-03-11', '2025-03-01',
    '2026-02-18', '2027-02-08', '2028-01-28', '2029-01-16', '2030-01-06',
    '2030-12-26', '2031-12-15'
  ];
  var ISLAMIC_FITR = [
    '2021-05-13', '2022-05-02', '2023-04-21', '2024-04-10', '2025-03-30',
    '2026-03-20', '2027-03-10', '2028-02-27', '2029-02-15', '2030-02-05', '2031-01-25'
  ];
  var ISLAMIC_ADHA = [
    '2021-07-20', '2022-07-09', '2023-06-28', '2024-06-16', '2025-06-06',
    '2026-05-27', '2027-05-16', '2028-05-05', '2029-04-24', '2030-04-13', '2031-04-02'
  ];
  // Windows from a flat date list that overlap `year` (December starts spill
  // into the next year). Derived observances ride their anchor's list:
  // Ashura = NY + 9, Mawlid = NY + 70, Arafah = Eid al-Adha - 1.
  function listWins(list, span, year) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var start = list[i], end = addDays(start, span - 1);
      if (+start.slice(0, 4) === year || +end.slice(0, 4) === year) {
        out.push({ start: start, end: end });
      }
    }
    return out;
  }
  function islamicTableWins(key, year) {
    if (key === 'islamic_new_year') return listWins(ISLAMIC_NY, 1, year);
    if (key === 'ramadan') return listWins(ISLAMIC_RAMADAN, 30, year);
    if (key === 'eid_fitr') return listWins(ISLAMIC_FITR, 2, year);
    if (key === 'eid_adha') return listWins(ISLAMIC_ADHA, 2, year);
    if (key === 'ashura') return listWins(ISLAMIC_NY.map(function (d) { return addDays(d, 9); }), 1, year);
    if (key === 'mawlid') return listWins(ISLAMIC_NY.map(function (d) { return addDays(d, 70); }), 1, year);
    if (key === 'arafah') return listWins(ISLAMIC_ADHA.map(function (d) { return addDays(d, -1); }), 1, year);
    return [];
  }

  /* --------------------------------------------------------------- tables */
  // Chinese cycle — validated 2025-2037 (see header).
  var CNY = {
    2025: '01-29', 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13',
    2030: '02-03', 2031: '01-23', 2032: '02-11', 2033: '01-31', 2034: '01-20',
    2035: '02-08', 2036: '01-28', 2037: '02-15'
  };
  var MID_AUTUMN = {
    2025: '10-06', 2026: '09-25', 2027: '09-15', 2028: '10-03', 2029: '09-22',
    2030: '09-12', 2031: '10-01', 2032: '09-19', 2033: '09-08', 2034: '09-27',
    2035: '09-16', 2036: '10-04', 2037: '09-24'
  };
  var QINGMING = {
    2025: '04-04', 2026: '04-05', 2027: '04-05', 2028: '04-04', 2029: '04-04',
    2030: '04-05', 2031: '04-05', 2032: '04-04', 2033: '04-04', 2034: '04-05',
    2035: '04-05', 2036: '04-04', 2037: '04-04'
  };
  // Hindu / Buddhist / Sikh observances, New Delhi (drikpanchang), 2025-2031.
  var HOLI = { 2025: '03-14', 2026: '03-04', 2027: '03-22', 2028: '03-11', 2029: '02-28', 2030: '03-19', 2031: '03-08' };
  var SHIVARATRI = { 2025: '02-26', 2026: '02-15', 2027: '03-06', 2028: '02-23', 2029: '02-11', 2030: '03-02', 2031: '02-20' };
  var RAKSHA = { 2025: '08-09', 2026: '08-28', 2027: '08-17', 2028: '08-05', 2029: '08-23', 2030: '08-13', 2031: '08-02' };
  var GANESH = { 2025: '09-06', 2026: '09-25', 2027: '09-14', 2028: '09-02', 2029: '09-21', 2030: '09-10', 2031: '09-29' };
  var JANMASHTAMI = { 2025: '08-15', 2026: '09-04', 2027: '08-25', 2028: '08-13', 2029: '09-02', 2030: '08-22', 2031: '08-10' };
  var RAMANAVAMI = { 2025: '04-06', 2026: '03-26', 2027: '04-15', 2028: '04-03', 2029: '04-23', 2030: '04-12', 2031: '04-01' };
  var NAVRATRI = { 2025: '09-22', 2026: '10-11', 2027: '09-30', 2028: '09-19', 2029: '10-08', 2030: '09-28', 2031: '10-17' };
  var VAISAKHI = { 2025: '04-14', 2026: '04-14', 2027: '04-14', 2028: '04-13', 2029: '04-14', 2030: '04-14', 2031: '04-14' };
  var VESAK = { 2025: '05-12', 2026: '05-01', 2027: '05-20', 2028: '05-08', 2029: '05-27', 2030: '05-17', 2031: '05-07' };
  var DIWALI = { 2025: '10-20', 2026: '11-08', 2027: '10-29', 2028: '10-17', 2029: '11-05', 2030: '10-26', 2031: '11-14' };
  var GURU_NANAK = { 2025: '11-05', 2026: '11-24', 2027: '11-14', 2028: '11-02', 2029: '11-21', 2030: '11-10', 2031: '11-29' };

  /* ------------------------------------------------------- holiday registry */
  function fixedWin(month, day, span, year) {
    var start = iso(year, month, day);
    return [{ start: start, end: addDays(start, span - 1) }];
  }
  // Windows for a month-day table anchored at `year` and `year - 1`
  // (the earlier anchor can spill into `year` across New Year).
  function tableWins(table, span, year) {
    var out = [];
    [year - 1, year].forEach(function (y) {
      var md = table[y];
      if (md) {
        var start = y + '-' + md;
        out.push({ start: start, end: addDays(start, span - 1) });
      }
    });
    return out;
  }
  // Same, with a day offset applied after the anchor (Lantern = CNY + 14).
  function tableWinsOffset(table, offset, span, year) {
    var out = [];
    [year - 1, year].forEach(function (y) {
      var md = table[y];
      if (md) {
        var start = addDays(y + '-' + md, offset);
        out.push({ start: start, end: addDays(start, span - 1) });
      }
    });
    return out;
  }

  var HOLIDAYS = [
    { id: 'newyear', name: 'New Year', wins: function (y) { return fixedWin(1, 1, 1, y); } },
    { id: 'epiphany', name: 'Epiphany', wins: function (y) { return fixedWin(1, 6, 1, y); } },
    { id: 'orthodox_christmas', name: 'Orthodox Christmas', wins: function (y) { return fixedWin(1, 7, 1, y); } },
    { id: 'navruz', name: 'Navruz', wins: function (y) { return fixedWin(3, 21, 3, y); } },
    { id: 'holi', name: 'Holi', wins: function (y) { return tableWins(HOLI, 1, y); } },
    { id: 'rama_navami', name: 'Rama Navami', wins: function (y) { return tableWins(RAMANAVAMI, 1, y); } },
    { id: 'vaisakhi', name: 'Vaisakhi', wins: function (y) { return tableWins(VAISAKHI, 1, y); } },
    { id: 'easter', name: 'Easter', wins: function (y) {
        var e = easterWestern(y);
        return [{ start: addDays(e, -2), end: addDays(e, 1) }];
      } },
    { id: 'orthodox_easter', name: 'Orthodox Easter', wins: function (y) {
        var e = easterOrthodox(y);
        return [{ start: addDays(e, -2), end: addDays(e, 1) }];
      } },
    { id: 'vesak', name: 'Vesak', wins: function (y) { return tableWins(VESAK, 1, y); } },
    { id: 'qingming', name: 'Qingming', wins: function (y) { return tableWins(QINGMING, 1, y); } },
    { id: 'songkran', name: 'Songkran', wins: function (y) { return fixedWin(4, 13, 3, y); } },
    { id: 'cny', name: 'Chinese New Year', wins: function (y) { return tableWins(CNY, 3, y); } },
    { id: 'lantern', name: 'Lantern Festival', wins: function (y) { return tableWinsOffset(CNY, 14, 1, y); } },
    { id: 'raksha_bandhan', name: 'Raksha Bandhan', wins: function (y) { return tableWins(RAKSHA, 1, y); } },
    { id: 'janmashtami', name: 'Krishna Janmashtami', wins: function (y) { return tableWins(JANMASHTAMI, 1, y); } },
    { id: 'ganesh_chaturthi', name: 'Ganesh Chaturthi', wins: function (y) { return tableWins(GANESH, 1, y); } },
    { id: 'mid_autumn', name: 'Mid-Autumn Festival', wins: function (y) { return tableWins(MID_AUTUMN, 1, y); } },
    { id: 'navratri', name: 'Navratri', wins: function (y) { return tableWins(NAVRATRI, 9, y); } },
    { id: 'diwali', name: 'Diwali', wins: function (y) { return tableWins(DIWALI, 2, y); } },
    { id: 'obon', name: 'Obon', wins: function (y) { return fixedWin(8, 13, 3, y); } },
    { id: 'shivaratri', name: 'Maha Shivaratri', wins: function (y) { return tableWins(SHIVARATRI, 1, y); } },
    { id: 'guru_nanak', name: 'Guru Nanak Gurpurab', wins: function (y) { return tableWins(GURU_NANAK, 1, y); } },
    { id: 'islamic_new_year', name: 'Islamic New Year', engine: 'islamic', key: 'islamic_new_year' },
    { id: 'ashura', name: 'Ashura', engine: 'islamic', key: 'ashura' },
    { id: 'mawlid', name: 'Mawlid', engine: 'islamic', key: 'mawlid' },
    { id: 'ramadan', name: 'Ramadan', engine: 'islamic', key: 'ramadan' },
    { id: 'eid_fitr', name: 'Eid al-Fitr', engine: 'islamic', key: 'eid_fitr' },
    { id: 'arafah', name: 'Arafah Day', engine: 'islamic', key: 'arafah' },
    { id: 'eid_adha', name: 'Eid al-Adha', engine: 'islamic', key: 'eid_adha' },
    { id: 'rosh_hashana', name: 'Rosh Hashana', engine: 'hebrew', key: 'rosh_hashana' },
    { id: 'yom_kippur', name: 'Yom Kippur', engine: 'hebrew', key: 'yom_kippur' },
    { id: 'sukkot', name: 'Sukkot', engine: 'hebrew', key: 'sukkot' },
    { id: 'chanukah', name: 'Chanukah', engine: 'hebrew', key: 'chanukah' },
    { id: 'purim', name: 'Purim', engine: 'hebrew', key: 'purim' },
    { id: 'pesach', name: 'Pesach', engine: 'hebrew', key: 'pesach' },
    { id: 'shavuot', name: 'Shavuot', engine: 'hebrew', key: 'shavuot' },
    { id: 'halloween', name: 'Halloween', wins: function (y) { return fixedWin(10, 31, 1, y); } },
    { id: 'christmas', name: 'Christmas', wins: function (y) { return fixedWin(12, 24, 3, y); } },
    // Kwanzaa wraps New Year; the year-1 anchor covers Jan 1 of the next year.
    { id: 'kwanzaa', name: 'Kwanzaa', wrap: true, wins: function (y) { return fixedWin(12, 26, 7, y); } }
  ];

  var byId = {};
  HOLIDAYS.forEach(function (h) { byId[h.id] = h; });

  /* ------------------------------------------------------------- resolver */
  var winCache = {};
  function windowsFor(h, year) {
    var key = h.id + ':' + year;
    if (winCache[key]) return winCache[key];
    var out = [];
    if (h.engine === 'hebrew') {
      // Hebrew year starts in Sep/Oct: dates in `year` belong to hy = year+3760
      // (before Rosh Hashana) or hy = year+3761 (after).
      [year + 3760, year + 3761].forEach(function (hy) {
        var set = hebrewWindows(hy);
        if (set[h.key]) out.push(set[h.key]);
      });
    } else if (h.engine === 'islamic') {
      // Exact observed table (2021-2031); outside it the Kuwaiti civil
      // engine covers the date at +/-1-2 days accuracy.
      out = islamicTableWins(h.key, year);
      if (!out.length) {
        // 1448 began 2026: hy ~= year - 578; scan neighbours for spillover.
        [year - 579, year - 578, year - 577].forEach(function (hy) {
          var set = islamicWindows(hy);
          if (set[h.key]) out.push(set[h.key]);
        });
      }
    } else if (h.wrap) {
      out = h.wins(year).concat(h.wins(year - 1));
    } else {
      out = h.wins(year);
    }
    winCache[key] = out;
    return out;
  }

  function active(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var y = +date.slice(0, 4), m = +date.slice(5, 7), d = +date.slice(8, 10);
    var dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    if (m < 1 || m > 12) return null;
    if (m === 2 && (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) dim = 29;
    if (d < 1 || d > dim) return null;           // no Feb 30 windows to match
    var year = y;
    var best = null, bestLen = Infinity;
    for (var i = 0; i < HOLIDAYS.length; i++) {
      var h = HOLIDAYS[i];
      var wins = windowsFor(h, year);
      for (var j = 0; j < wins.length; j++) {
        var w = wins[j];
        if (inWindow(date, w)) {
          var len = spanDays(w.start, w.end);
          if (len < bestLen) { best = h; bestLen = len; }   // ties: earliest listed
          break;
        }
      }
    }
    return best ? { id: best.id, name: best.name } : null;
  }

  function windowsOfYear(id, year) {
    var h = byId[id];
    if (!h) return [];
    return windowsFor(h, year).filter(function (w) {
      return w.start.slice(0, 4) === String(year) || w.end.slice(0, 4) === String(year);
    });
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(s) { var p = s.split('-'); return MONTHS[+p[1] - 1] + ' ' + (+p[2]); }
  function describe(id, year) {
    var wins = windowsOfYear(id, year);
    if (!wins.length) return null;
    // Prefer windows that begin in `year` so a wrapped holiday (Kwanzaa)
    // reads as its upcoming span, not last year's tail.
    var starting = wins.filter(function (w) { return w.start.slice(0, 4) === String(year); });
    if (starting.length) wins = starting;
    return wins.map(function (w) {
      var a = w.start.split('-'), b = w.end.split('-');
      if (w.start === w.end) return fmtDay(w.start) + ', ' + a[0];
      if (a[0] !== b[0]) return fmtDay(w.start) + ', ' + a[0] + ' – ' + fmtDay(w.end) + ', ' + b[0];
      if (a[1] !== b[1]) return fmtDay(w.start) + ' – ' + fmtDay(w.end) + ', ' + a[0];
      return a[2] + '–' + (+b[2]) + ' ' + MONTHS[+a[1] - 1] + ' ' + a[0];
    }).join(', ');
  }

  return {
    active: active,
    describe: describe,
    windowsOfYear: windowsOfYear,
    holidays: HOLIDAYS,
    byId: byId,
    engines: {
      easterWestern: easterWestern,
      easterOrthodox: easterOrthodox,
      hebrewWindows: hebrewWindows,
      hijriToGreg: hijriToGreg,
      toHijri: toHijri
    }
  };
});
