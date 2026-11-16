/* Unit tests — university e-mail validators (the auth forms' rulebook) */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { UNIVERSITIES, find, emailError, optionsHTML, hint } = require('../../public/assets/js/universities.js');

test('the list holds all 7 verified institutions with unique ids', () => {
  assert.equal(UNIVERSITIES.length, 7);
  assert.equal(new Set(UNIVERSITIES.map(u => u.id)).size, 7);
  UNIVERSITIES.forEach(u => {
    assert.ok(u.id && u.label && u.domain && u.example && u.source, u.id + ' has its metadata');
    assert.ok(['.', '_'].includes(u.sep), u.id + ' uses a known separator');
    assert.ok(['lower', 'pascal'].includes(u.case), u.id + ' uses a known case rule');
  });
});

test('find returns the entry or null', () => {
  assert.equal(find('emsi').domain, 'emsi-edu.ma');
  assert.equal(find('um5').sep, '_');
  assert.equal(find('nope'), null);
});

test('no university selected → generic addresses stay valid', () => {
  assert.equal(emailError('', 'someone@gmail.com'), '');
  assert.equal(emailError(null, 'someone@gmail.com'), '');
});

test('valid addresses pass for every institution', () => {
  const valid = {
    emsi: 'Prenom.Nom@emsi-edu.ma',
    uca: 'prenom.nom@uca.ac.ma',
    ucaMassar: 'prenom.nom1234@uca.ac.ma',
    um5: 'ahmed_benamar@um5.ac.ma',
    uae: 'prenom.nom@etu.uae.ac.ma',
    usmba: 'prenom.nom@usmba.ac.ma',
    h2c: 'prenom.nom@etu.univh2c.ma',
    uit: 'prenom.nom@uit.ac.ma'
  };
  assert.equal(emailError('emsi', valid.emsi), '');
  assert.equal(emailError('uca', valid.uca), '');
  assert.equal(emailError('uca', valid.ucaMassar), '', 'the 4-digit Massar suffix is optional');
  assert.equal(emailError('um5', valid.um5), '');
  assert.equal(emailError('uae', valid.uae), '');
  assert.equal(emailError('usmba', valid.usmba), '');
  assert.equal(emailError('h2c', valid.h2c), '');
  assert.equal(emailError('uit', valid.uit), '');
});

test('wrong domain is rejected with the expected domain in the message', () => {
  const err = emailError('um5', 'ahmed_benamar@gmail.com');
  assert.match(err, /@um5\.ac\.ma/);
});

test('case rules: pascal requires capitals, lower forbids them', () => {
  assert.match(emailError('emsi', 'prenom.nom@emsi-edu.ma'), /Capitalise/);
  assert.equal(emailError('emsi', 'Prenom.Nom@emsi-edu.ma'), '');
  assert.match(emailError('usmba', 'Prenom.Nom@usmba.ac.ma'), /All lowercase/);
  assert.equal(emailError('usmba', 'prenom.nom@usmba.ac.ma'), '');
});

test('separator rules: each institution splits on its own sep', () => {
  assert.match(emailError('um5', 'ahmed.benamar@um5.ac.ma'), /prenom_nom/);
  assert.equal(emailError('um5', 'ahmed_benamar@um5.ac.ma'), '');
  assert.match(emailError('uae', 'ahmed_benamar@etu.uae.ac.ma'), /prenom\.nom/);
});

test('empty or malformed addresses are rejected', () => {
  assert.match(emailError('uca', ''), /Enter your university e-mail/);
  assert.match(emailError('uca', 'not-an-email'), /university format|@/);
  assert.match(emailError('uca', 'a@b@uca.ac.ma'), /Write it as prenom\.nom/); // only the last @ splits
  assert.match(emailError('uca', 'justone@uca.ac.ma'), /Write it as prenom\.nom/);
});

test('optionsHTML renders a blank + 7 options, marking the selection', () => {
  const html = optionsHTML('um5', 'Pick your university');
  assert.ok(html.startsWith('<option value="">Pick your university</option>'));
  assert.equal((html.match(/<option /g) || []).length, 8);
  assert.ok(html.includes('<option value="um5" selected>'));
  assert.equal((optionsHTML(null).match(/<option /g) || []).length, 8, 'default blank label works too');
});

test('hint exposes the placeholder + format line', () => {
  assert.equal(hint('um5').placeholder, 'prenom_nom@um5.ac.ma');
  assert.match(hint('um5').hint, /^Format: /);
  assert.equal(hint(null).placeholder, 'you@example.com');
});
