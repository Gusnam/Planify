'use strict';
/* ============================================================
   Planify — 100-scenario sweep, part 1 (scenarios 1-70)
   ------------------------------------------------------------
   Server-side and markup scenarios behind the product owner's
   three complaints:
     A. the Email <-> University sign-up toggle
     B. the university field on Profile & Settings
     C. editing the banner from the profile
   plus regression coverage for task category/repeat, the auth
   envelope and the guest lock-out.

   Scenarios 71-100 are the browser (UI) half — see
   tests/e2e/browser-scenarios.md; they are executed against the
   running page and their results are recorded there.

   Needs the dev server (php -S 127.0.0.1:8000 -t <repo root>).
   Override the target with PLANIFY_BASE_URL.
   ============================================================ */
const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8000';

const IDENTITY = 'scenariotester';
const PASSWORD = 'Testpass1!';
const EMAIL = IDENTITY + '@example.com';

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  - ' + detail : '')); }
};

/* A cookie jar: every response updates the session id we send back. */
const jar = { cookie: '' };

async function send(method, path, opts = {}) {
  // Plain bytes only — see the note in smoke.js: Node's fetch can assert on
  // a gzipped close-delimited response from the dev server and abort the run.
  const headers = Object.assign({ accept: '*/*', 'accept-encoding': 'identity' }, opts.headers || {});
  if (jar.cookie) headers.cookie = jar.cookie;
  if (opts.form) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (opts.json) headers['content-type'] = 'application/json';

  const res = await fetch(BASE + path, {
    method,
    headers,
    body: opts.form ? opts.form : opts.json ? JSON.stringify(opts.json) : undefined,
    redirect: 'manual'
  });

  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  setCookies.forEach(c => {
    const m = /^(PHPSESSID=[^;]+)/.exec(c);
    if (m) jar.cookie = m[1];
  });

  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

/* CSRF: state-changing requests must carry the session token, which the
   sign-in / sign-up handlers rotate - read a fresh one right before each
   mutating request and send it as X-CSRF-Token (works for forms and JSON). */
async function request(method, path, opts = {}) {
  if (method !== 'GET' && opts.csrf !== false) {
    const st = await send('GET', '/public/session-status.php');
    const token = st.json && st.json.csrfToken;
    if (token) {
      opts = Object.assign({}, opts, {
        headers: Object.assign({}, opts.headers, { 'X-CSRF-Token': token })
      });
    }
  }
  return send(method, path, opts);
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function form(fields) {
  return new URLSearchParams(fields).toString();
}

const section = title => console.log('--- ' + title + ' ---');

/* The shared university library — loadable straight from node. */
const uniLib = require('../../public/assets/js/universities.js');

/* Full profile save with known-good identity fields (the profile
   controller treats first_name as the "this is a full save" marker). */
function fullSave(extra) {
  return form(Object.assign({
    first_name: 'Scenario',
    last_name: 'Sweep',
    username: IDENTITY,
    email: EMAIL
  }, extra));
}

async function main() {
  /* ================= 1. guest session (1-4) ================= */
  section('1. guest session (1-4)');
  let res;
  try {
    res = await request('GET', '/public/session-status.php');
  } catch (err) {
    console.error('\nCannot reach ' + BASE + ' - start the dev server first:');
    console.error('  php -S 127.0.0.1:8000 -t <repo root>');
    console.error(err.message);
    process.exit(2);
  }
  check('1. guest session-status answers JSON with authenticated:false',
    res.status === 200 && res.json && res.json.authenticated === false, res.text.slice(0, 120));
  check('2. guest cannot read the profile (401)',
    (await request('GET', '/controllers/UserController.php')).status === 401);
  check('3. guest cannot read tasks (401)',
    (await request('GET', '/public/tasks.php')).status === 401);
  res = await request('POST', '/controllers/UserController.php', { form: fullSave({}) });
  check('4. guest profile save is refused with the shared envelope',
    res.status === 401 && res.json && res.json.success === false,
    'status=' + res.status + ' body=' + res.text.slice(0, 120));

  /* ================= 2. university library (5-11) ================= */
  section('2. university library (5-11)');
  check('5. the library exposes seven institutions and its helpers',
    Array.isArray(uniLib.UNIVERSITIES) && uniLib.UNIVERSITIES.length === 7 &&
    typeof uniLib.find === 'function' && typeof uniLib.emailError === 'function' &&
    typeof uniLib.optionsHTML === 'function' && typeof uniLib.hint === 'function');
  check('6. EMSI resolves to its confirmed domain',
    uniLib.find('emsi') && uniLib.find('emsi').domain === 'emsi-edu.ma');
  check('7. a correct EMSI address passes the format rule',
    uniLib.emailError('emsi', 'Prenom.Nom@emsi-edu.ma') === '');
  check('8. gmail on a university sign-up is refused',
    uniLib.emailError('emsi', 'someone@gmail.com') !== '');
  check('9. the wrong casing is refused (EMSI wants Prenom.Nom)',
    uniLib.emailError('emsi', 'prenom.nom@emsi-edu.ma') !== '');
  check('10. no university selected falls back to the plain e-mail rule',
    uniLib.emailError('', 'person@gmail.com') === '');
  check('11. the select always leads with a blank entry (register label / settings label)',
    /^<option value="">Select your university<\/option>/.test(uniLib.optionsHTML('', 'Select your university')) &&
    /^<option value="">Other \/ Not listed<\/option>/.test(uniLib.optionsHTML('')));

  /* ================= 3. register page contract (12-18) ================= */
  section('3. register page contract (12-18)');
  const regPage = await request('GET', '/public/register.php');
  check('12. register.php serves the form with registration_type=normal',
    regPage.status === 200 &&
    /id="register-form"/.test(regPage.text) &&
    /name="registration_type" value="normal"/.test(regPage.text));
  check('13. the university field exists and starts hidden',
    /<label id="uni-field" hidden>/.test(regPage.text) &&
    /<select name="university">/.test(regPage.text));
  check('14. the e-mail field starts as a plain "Email address"',
    /<label id="email-field">Email address/.test(regPage.text));
  check('15. the register blank entry reads "Select your university"',
    /planifyUniversityOptions\('', 'Select your university'\)/.test(regPage.text));
  check('16. university mode disables the blank entry (no dead-end lock)',
    /uni\.options\[0\]\.disabled = mode === 'university'/.test(regPage.text));
  check('17. switching back to Email restores the normal placeholder and label',
    /EMAIL_PLACEHOLDER = 'yourMail@example\.com'/.test(regPage.text) &&
    /emailFieldLabel\.firstChild\.nodeValue = 'Email address'/.test(regPage.text) &&
    /emailFieldLabel\.firstChild\.nodeValue = 'University email'/.test(regPage.text));
  check('18. the password checklist mirrors the server rules',
    /id="pw-checks"/.test(regPage.text) &&
    (regPage.text.match(/data-rule="/g) || []).length === 5 &&
    /aria-describedby="pw-checks"/.test(regPage.text));

  /* ================= 4. register refusals (19-28) ================= */
  section('4. register refusals (19-28)');
  const register = (extra) => request('POST', '/controllers/AuthController.php', {
    form: form(Object.assign({
      action: 'register', first_name: 'No', last_name: 'Way',
      username: 'nowayuser', email: 'noway.user@example.com',
      password: PASSWORD, confirm_password: PASSWORD,
      registration_type: 'normal', university: ''
    }, extra))
  });
  const refused = r => r.status >= 400 && r.status < 500 && r.status !== 302;

  res = await register({ registration_type: 'university', university: 'emsi', email: 'someone@gmail.com', username: 'scnuni1' });
  check('19. university sign-up with a gmail address is refused', refused(res), 'status=' + res.status);
  res = await register({ registration_type: 'university', university: '', email: 'Prenom.Nom@emsi-edu.ma', username: 'scnuni2' });
  check('20. university sign-up without a university is refused', refused(res), 'status=' + res.status);
  res = await register({ registration_type: 'university', university: 'emsi', email: 'prenom.nom@emsi-edu.ma', username: 'scnuni3' });
  check('21. university sign-up with the wrong casing is refused', refused(res), 'status=' + res.status);
  res = await register({ registration_type: 'university', university: 'emsi', email: 'prenom_nom@um5.ac.ma', username: 'scnuni4' });
  check('22. university sign-up with another university\'s domain is refused', refused(res), 'status=' + res.status);
  res = await register({ email: 'not-an-email', username: 'scnuni5' });
  check('23. a plain invalid e-mail is refused', refused(res), 'status=' + res.status);
  res = await register({ password: 'testpass', confirm_password: 'testpass', username: 'scnuni6' });
  check('24. a weak password is refused', refused(res), 'status=' + res.status);
  res = await register({ confirm_password: PASSWORD + 'x', username: 'scnuni7' });
  check('25. a confirmation mismatch is refused', refused(res), 'status=' + res.status);
  res = await register({ username: 'ab' });
  check('26. a too-short username is refused', refused(res), 'status=' + res.status);
  res = await register({ registration_type: 'email', username: 'scnuni8' });
  check('27. the old bogus registration_type "email" is refused', refused(res), 'status=' + res.status);
  res = await register({ username: 'tester1', email: 'fresh.scenario@example.com' });
  check('28. a duplicate username answers 409', res.status === 409, 'status=' + res.status);

  /* ================= 5. register success (29-32) ================= */
  section('5. register success (29-32)');
  res = await request('POST', '/controllers/AuthController.php', {
    form: form({
      action: 'register', first_name: 'Scenario', last_name: 'Sweep',
      username: IDENTITY, email: EMAIL,
      password: PASSWORD, confirm_password: PASSWORD,
      registration_type: 'normal', university: 'emsi'
    })
  });
  check('29. the scenario account registers (or already exists from a rerun)',
    res.status === 302 || res.status === 409, 'status=' + res.status);
  const login = await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity: IDENTITY, password: PASSWORD })
  });
  check('30. login redirects and issues a session cookie',
    login.status === 302 && /PHPSESSID=/.test(jar.cookie), 'status=' + login.status);
  const authed = await request('GET', '/public/session-status.php');
  check('31. the session reports an authenticated user',
    authed.json && authed.json.authenticated === true, authed.text.slice(0, 160));
  let profile = await request('GET', '/controllers/UserController.php');
  check('32. the stored shape is normal + emsi + the scenario name',
    profile.json && profile.json.success === true &&
    profile.json.user.registration_type === 'normal' &&
    profile.json.user.university === 'emsi' &&
    profile.json.user.first_name === 'Scenario',
    profile.text.slice(0, 200));

  /* ================= 6. settings, normal account (33-42) ================= */
  section('6. settings, normal account (33-42)');
  profile = await request('GET', '/controllers/UserController.php');
  check('33. profile GET answers the success envelope with our username',
    profile.status === 200 && profile.json && profile.json.success === true &&
    profile.json.user.username === IDENTITY, profile.text.slice(0, 160));

  res = await request('POST', '/controllers/UserController.php', { form: fullSave({ university: 'um5' }) });
  let after = await request('GET', '/controllers/UserController.php');
  check('34. a normal account can change its university (emsi -> um5)',
    res.status === 200 && res.json && res.json.success === true &&
    after.json && after.json.user.university === 'um5',
    'save=' + res.status + ' stored=' + (after.json && after.json.user.university));

  res = await request('POST', '/controllers/UserController.php', { form: fullSave({ university: '' }) });
  after = await request('GET', '/controllers/UserController.php');
  check('35. clearing the university persists as empty',
    res.status === 200 && after.json && !after.json.user.university,
    'stored=' + JSON.stringify(after.json && after.json.user.university));

  res = await request('POST', '/controllers/UserController.php', { form: fullSave({ university: 'emsi' }) });
  after = await request('GET', '/controllers/UserController.php');
  check('36. the university is restored to emsi for the reruns',
    res.status === 200 && after.json && after.json.user.university === 'emsi',
    'stored=' + (after.json && after.json.user.university));

  res = await request('POST', '/controllers/UserController.php', { form: form({ banner_style: 'violet' }) });
  after = await request('GET', '/controllers/UserController.php');
  check('37. a banner style saves and persists',
    res.status === 200 && res.json && res.json.success === true &&
    after.json && after.json.user.banner_style === 'violet',
    'save=' + res.status + ' stored=' + (after.json && after.json.user.banner_style));

  res = await request('POST', '/controllers/UserController.php', { form: form({ banner_style: 'badge' }) });
  check('38. an unknown banner style is refused with 400',
    res.status === 400 && res.json && res.json.success === false, 'status=' + res.status);

  res = await request('POST', '/controllers/UserController.php', { form: form({ timezone: 'Europe/Paris' }) });
  after = await request('GET', '/controllers/UserController.php');
  check('39. a valid timezone saves and persists',
    res.status === 200 && after.json && after.json.user.timezone === 'Europe/Paris',
    'stored=' + (after.json && after.json.user.timezone));

  res = await request('POST', '/controllers/UserController.php', { form: form({ timezone: 'Mars/Olympus' }) });
  check('40. an unknown timezone is refused with 400',
    res.status === 400 && res.json && res.json.success === false, 'status=' + res.status);

  res = await request('POST', '/controllers/UserController.php', { form: form({ bio: 'x'.repeat(500) }) });
  check('41. a 500-character bio is accepted', res.status === 200 && res.json && res.json.success === true,
    'status=' + res.status);
  res = await request('POST', '/controllers/UserController.php', { form: form({ bio: 'x'.repeat(501) }) });
  check('42. a 501-character bio is refused with 400',
    res.status === 400 && res.json && res.json.success === false, 'status=' + res.status);

  /* ================= 7. frozen university account (43-49) ================= */
  section('7. frozen university account (43-49)');
  const unitestLogin = await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity: 'unitest', password: PASSWORD })
  });
  check('43. unitest (university account) signs in',
    unitestLogin.status === 302, 'status=' + unitestLogin.status);
  profile = await request('GET', '/controllers/UserController.php');
  check('44. its shape is university + emsi',
    profile.json && profile.json.user.registration_type === 'university' &&
    profile.json.user.university === 'emsi', profile.text.slice(0, 160));

  res = await request('POST', '/controllers/UserController.php', {
    form: form({ first_name: 'Unit', last_name: 'Tester', username: 'unitest',
      email: 'Unitest.Student@emsi-edu.ma', university: 'uca' })
  });
  check('45. a forced university change is ignored (still emsi)',
    res.status === 200 && res.json && res.json.user && res.json.user.university === 'emsi',
    'status=' + res.status + ' university=' + (res.json && res.json.user && res.json.user.university));

  res = await request('POST', '/controllers/UserController.php', {
    form: form({ first_name: 'Unit', last_name: 'Tester', username: 'unitest',
      email: 'intruder@emsi-edu.ma', university: 'emsi' })
  });
  check('46. a forced e-mail change is ignored (still the registered address)',
    res.status === 200 && res.json && res.json.user &&
    res.json.user.email === 'Unitest.Student@emsi-edu.ma',
    'status=' + res.status + ' email=' + (res.json && res.json.user && res.json.user.email));

  const bannerBefore = (profile.json && profile.json.user.banner_style) || 'aurora';
  const bannerSet = bannerBefore === 'ocean' ? 'mono' : 'ocean';
  res = await request('POST', '/controllers/UserController.php', { form: form({ banner_style: bannerSet }) });
  after = await request('GET', '/controllers/UserController.php');
  check('47. the banner stays editable while the account is frozen',
    res.status === 200 && after.json && after.json.user.banner_style === bannerSet,
    'stored=' + (after.json && after.json.user.banner_style));
  await request('POST', '/controllers/UserController.php', { form: form({ banner_style: bannerBefore }) });

  res = await request('POST', '/controllers/UserController.php', {
    form: form({ first_name: 'Unit', last_name: 'Tester', username: 'unitest',
      email: 'Unitest.Student@emsi-edu.ma', university: 'emsi', bio: 'Still editable.' })
  });
  check('48. ordinary profile fields still save while frozen',
    res.status === 200 && res.json && res.json.success === true, 'status=' + res.status);
  await request('POST', '/public/logout.php');
  const afterLogout = await request('GET', '/public/session-status.php');
  check('49. signing out clears the frozen account session',
    afterLogout.json && afterLogout.json.authenticated === false, afterLogout.text.slice(0, 120));

  /* ================= 8. task API, category + repeat (50-57) ================= */
  section('8. task API, category + repeat (50-57)');
  await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity: IDENTITY, password: PASSWORD })
  });
  // start from a clean board for this account
  let board = await request('GET', '/controllers/TaskController.php');
  for (const t of (board.json && board.json.tasks || [])) {
    await request('POST', '/controllers/TaskController.php', { form: form({ action: 'delete', id: String(t.id) }) });
  }

  res = await request('POST', '/controllers/TaskController.php', {
    form: form({ action: 'create', title: 'SCN100 category task', description: 'sweep',
      due_date: '2026-12-24', priority: 'high', status: 'pending',
      category: 'Personal', repeat: '1' })
  });
  check('50. create accepts category=Personal and repeat=1',
    res.status === 200 && res.json && res.json.success === true, res.text.slice(0, 160));
  board = await request('GET', '/controllers/TaskController.php');
  let task = (board.json && board.json.tasks || []).find(t => t.title === 'SCN100 category task');
  check('51. the round-trip returns category Personal and repeat true',
    task && task.category === 'Personal' && Number(task.repeat) === 1,
    task ? 'category=' + task.category + ' repeat=' + task.repeat : 'task missing');

  const tid = task && task.id;
  res = await request('POST', '/controllers/TaskController.php', {
    form: form({ action: 'update', id: String(tid), title: 'SCN100 category task',
      description: 'sweep', due_date: '2026-12-24', priority: 'high', status: 'pending',
      category: 'Project', repeat: '0' })
  });
  board = await request('GET', '/controllers/TaskController.php');
  task = (board.json && board.json.tasks || []).find(t => t.id === tid);
  check('52. a full update moves it to Project with repeat off',
    res.status === 200 && task && task.category === 'Project' && Number(task.repeat) === 0,
    task ? 'category=' + task.category + ' repeat=' + task.repeat : 'status=' + res.status);

  res = await request('POST', '/controllers/TaskController.php', {
    form: form({ action: 'update', id: String(tid), status: 'completed' })
  });
  check('53. a partial update is refused instead of wiping fields (400)',
    res.status === 400 && res.json && res.json.success === false, 'status=' + res.status);
  board = await request('GET', '/controllers/TaskController.php');
  task = (board.json && board.json.tasks || []).find(t => t.id === tid);
  check('54. the refusal left category and repeat untouched',
    task && task.category === 'Project' && Number(task.repeat) === 0,
    task ? 'category=' + task.category + ' repeat=' + task.repeat : 'task missing');

  res = await request('POST', '/controllers/TaskController.php', {
    form: form({ action: 'create', title: 'SCN100 bad cat', description: 'x',
      due_date: '2026-12-24', priority: 'high', status: 'pending', category: 'Chore' })
  });
  check('55. an unknown category is refused with 400',
    res.status === 400 && res.json && res.json.success === false, 'status=' + res.status);

  res = await request('POST', '/controllers/TaskController.php', { form: form({ action: 'delete', id: String(tid) }) });
  check('56. the task deletes cleanly',
    res.status === 200 && res.json && res.json.success === true, 'status=' + res.status);
  res = await request('POST', '/controllers/TaskController.php', { form: form({ action: 'delete', id: String(tid) }) });
  check('57. deleting twice reports 404', res.status === 404, 'status=' + res.status);

  /* ================= 9. index.php markup contract (58-65) ================= */
  section('9. index.php markup contract (58-65)');
  const page = await request('GET', '/public/index.php');
  check('58. the shell serves as a guest document',
    page.status === 200 && /data-auth="guest"/.test(page.text));
  check('59. the profile university field is present and not hidden',
    /<label>University<select name="university" id="profile-university"/.test(page.text) &&
    !/<label[^>]*hidden[^>]*>\s*<select name="university"/.test(page.text));
  check('60. twelve banner swatches across both rows, all inert buttons (no accidental submits)',
    (page.text.match(/class="banner-swatch/g) || []).length === 12 &&
    (page.text.match(/<button type="button" class="banner-swatch/g) || []).length === 12 &&
    (page.text.match(/data-banner="/g) || []).length === 8 &&
    (page.text.match(/data-db-style="/g) || []).length === 4 &&
    /data-banner="aurora"/.test(page.text) && /data-banner="none"/.test(page.text) &&
    /data-db-style="forest"/.test(page.text) && /id="dash-banner-choices"/.test(page.text));
  check('61. the profile e-mail label starts as "Email address"',
    /<label>Email address<input name="email"/.test(page.text));
  check('62. bio is capped at 500 with a live counter',
    /name="bio" rows="3" maxlength="500"/.test(page.text) && /id="bio-count"/.test(page.text));
  check('63. timezone and role controls are wired',
    /id="profile-timezone"/.test(page.text) && /id="profile-role"/.test(page.text));
  check('64. the task modal carries category and repeat controls',
    /id="new-task-category"/.test(page.text) && /id="new-task-repeat"/.test(page.text) &&
    (page.text.match(/<option>Study<\/option><option>Personal<\/option><option>Project<\/option>/g) || []).length >= 1);
  const css = await request('GET', '/public/assets/css/planify.css');
  check('65. the polish CSS ships with its reduced-motion guards',
    css.status === 200 && /prefers-reduced-motion/.test(css.text) &&
    /\.hero-rules/.test(css.text) && /\.theme-fade/.test(css.text));

  /* ================= 10. source contracts (66-70) ================= */
  section('10. source contracts (66-70)');
  const appJs = (await request('GET', '/public/assets/js/planify.js')).text;
  const profileJs = (await request('GET', '/public/assets/js/profile.js')).text;
  check('66. the university select no longer preselects a fake emsi',
    /planifyUniversityOptions\(''\)/.test(appJs) && !/planifyUniversityOptions\('emsi'\)/.test(appJs));
  check('67. profile.js never hides the university field again',
    !/universityLabel\.hidden = true/.test(profileJs) &&
    /universityLabel\.hidden = false/.test(profileJs));
  check('68. every task save carries category and repeat',
    /category: task\.category \|\| 'Study'/.test(appJs) &&
    /repeat: task\.repeat \? '1' : '0'/.test(appJs) &&
    /category,\s*\n\s*repeat: String\(repeat\)/.test(appJs));
  check('69. the guest identity only lands on unauthenticated visitors',
    /if \(!session\?\.authenticated\)/.test(appJs) && /applyGuestIdentity\(\);/.test(appJs));
  const ctrlSrc = require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', 'controllers', 'UserController.php'), 'utf8');
  check('70. the university freeze is conditional and the register mapping is normal/university',
    /\$currentUniversity !== ''/.test(ctrlSrc) &&
    /registrationType.value = mode === 'email' \? 'normal' : 'university'/.test(regPage.text));

  await request('POST', '/public/logout.php');
}

main()
  .then(() => {
    console.log('---');
    console.log('TOTAL: pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
  })
  .catch(err => {
    console.error('HARNESS ERROR: ' + (err && err.stack || err));
    process.exit(2);
  });
