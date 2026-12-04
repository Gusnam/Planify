/* ============================================================
   PLANIFY — Moroccan university student-email formats
   ------------------------------------------------------------
   One entry per institution; the UI reads this list for the
   University select on Profile & Settings and on the auth pages.
   Each entry:
     id       stable key (localStorage / select value)
     label    display name
     domain   required e-mail domain (sub-domains like etu. are kept)
     sep      local-part separator: '.' or '_'
     case     'lower'  prenom.nom  (all lowercase)
              'pascal' Prenom.Nom  (each part capitalised)
     massar   true → an optional 4-digit Massar code may follow
              the local part (UCA issues p.nom1234@uca.ac.ma)
     example  placeholder + error-message example
     source   where the format was confirmed

   Verified formats:
     emsi  — spec from the product owner; domain confirmed
             (Helpdesk@emsi-edu.ma).
     um5   — fmd.um5.ac.ma / flshr-um5.ac.ma: "prenom_nom@um5.ac.ma
             (ahmed_benamar@um5.ac.ma)".
     uae   — ENSAT guide: "prenom.nom@etu.uae.ac.ma".
     usmba — fst-usmba.ac.ma / fsdm.usmba.ac.ma:
             "prenom.nom@usmba.ac.ma".
     uca   — spec from the product owner; ESTS Safi confirms the
             @uca.ac.ma domain and the Massar variant p.nom1234.
     h2c   — univh2c.ma G-Suite (@etu.univh2c.ma); FMPC confirms
             the student domain.
     uit   — uit.ac.ma "eMail Institutionnel":
             "prenom.nom@uit.ac.ma".
   ============================================================ */
(function () {
  'use strict';

  var UNIVERSITIES = [
    { id: 'emsi',  label: 'EMSI — École Marocaine des Sciences de l’Ingénieur', domain: 'emsi-edu.ma',     sep: '.', case: 'pascal', example: 'Prenom.Nom@emsi-edu.ma', source: 'product spec + domain confirmed' },
    { id: 'uca',   label: 'Université Cadi Ayyad (Marrakech)',                  domain: 'uca.ac.ma',       sep: '.', case: 'lower',  massar: true, example: 'prenom.nom@uca.ac.ma',           source: 'product spec + ests.uca.ma' },
    { id: 'um5',   label: 'Université Mohammed V (Rabat)',                      domain: 'um5.ac.ma',       sep: '_', case: 'lower',  example: 'prenom_nom@um5.ac.ma',           source: 'fmd.um5.ac.ma' },
    { id: 'uae',   label: 'Université Abdelmalek Essaâdi (Tétouan / Tanger)',   domain: 'etu.uae.ac.ma',   sep: '.', case: 'lower',  example: 'prenom.nom@etu.uae.ac.ma',       source: 'ENSAT guide' },
    { id: 'usmba', label: 'Université Sidi Mohamed Ben Abdellah (Fès)',         domain: 'usmba.ac.ma',     sep: '.', case: 'lower',  example: 'prenom.nom@usmba.ac.ma',         source: 'fst-usmba.ac.ma' },
    { id: 'h2c',   label: 'Université Hassan II (Casablanca)',                  domain: 'etu.univh2c.ma',  sep: '.', case: 'lower',  example: 'prenom.nom@etu.univh2c.ma',      source: 'univh2c.ma G-Suite' },
    { id: 'uit',   label: 'Université Ibn Tofaïl (Kénitra)',                    domain: 'uit.ac.ma',       sep: '.', case: 'lower',  example: 'prenom.nom@uit.ac.ma',           source: 'uit.ac.ma' }
  ];

  var NAME_PART = /^[a-z][a-z'’-]*$/i;

  function find(id) {
    for (var i = 0; i < UNIVERSITIES.length; i++) if (UNIVERSITIES[i].id === id) return UNIVERSITIES[i];
    return null;
  }

  /* Returns '' when the address is acceptable, otherwise the message
     shown as the input's validation error. No university selected →
     the plain e-mail rule applies (generic addresses stay valid). */
  function emailError(id, value) {
    var u = find(id);
    if (!u) return '';
    var v = String(value || '').trim();
    if (!v) return 'Enter your university e-mail address — e.g. ' + u.example;

    var at = v.lastIndexOf('@');
    if (at < 1) return 'Use the university format ' + u.example;

    var local = v.slice(0, at);
    var domain = v.slice(at + 1).toLowerCase();
    if (domain !== u.domain) return 'University addresses end in @' + u.domain + ' — e.g. ' + u.example;

    var head = local;
    if (u.massar) head = head.replace(/\d{4}$/, ''); // optional Massar suffix
    var parts = head.split(u.sep);
    if (parts.length !== 2 || !NAME_PART.test(parts[0]) || !NAME_PART.test(parts[1])) {
      return 'Write it as ' + (u.sep === '_' ? 'prenom_nom' : 'prenom.nom') + ' — e.g. ' + u.example;
    }
    if (u.case === 'lower' && head !== head.toLowerCase()) {
      return 'All lowercase, like ' + u.example;
    }
    if (u.case === 'pascal' && (parts[0][0] !== parts[0][0].toUpperCase() || parts[1][0] !== parts[1][0].toUpperCase() ||
        parts[0].slice(1) !== parts[0].slice(1).toLowerCase() || parts[1].slice(1) !== parts[1].slice(1).toLowerCase())) {
      return 'Capitalise each part, like ' + u.example;
    }
    return '';
  }

  /* <option> markup for a University select. */
  function optionsHTML(selected, blankLabel) {
    var html = '<option value="">' + (blankLabel || 'Other / Not listed') + '</option>'; // Gusnam changed it from Personal or other e-mail to Other / Not listed.
    for (var i = 0; i < UNIVERSITIES.length; i++) {
      var u = UNIVERSITIES[i];
      html += '<option value="' + u.id + '"' + (u.id === selected ? ' selected' : '') + '>' + u.label + '</option>';
    }
    return html;
  }

  /* Placeholder + helper line for the e-mail field of a given university. */
  function hint(id) {
    var u = find(id);
    if (!u) return { placeholder: 'you@example.com', hint: 'Any valid e-mail address.' };
    return { placeholder: u.example, hint: 'Format: ' + u.example };
  }

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.PLANIFY_UNIVERSITIES = UNIVERSITIES;
  root.planifyUniversityFind = find;
  root.planifyEmailError = emailError;
  root.planifyUniversityOptions = optionsHTML;
  root.planifyUniversityHint = hint;
  if (typeof module === 'object' && module.exports) {
    module.exports = {
      UNIVERSITIES: UNIVERSITIES, find: find, emailError: emailError,
      optionsHTML: optionsHTML, hint: hint
    };
  }
})();
