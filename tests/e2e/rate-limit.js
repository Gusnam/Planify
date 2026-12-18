'use strict';
/* ============================================================
   Planify sign-in throttle (end-to-end)
   ------------------------------------------------------------
   Drives the real login endpoint over HTTP and proves the
   Tier 4 policy end to end:

     * five wrong passwords lock one identity (429 + Retry-After)
     * a locked identity is refused BEFORE the password is checked,
       so even the correct password does not get in
     * one locked name does not lock the machine — a different
       account still signs in from the same address
     * a correct password clears that identity's slate
     * fifty wrong passwords from one address lock the address,
       even for an identity that has never failed

   The test clears login_attempts before and after the run (php
   CLI with pdo_mysql, or PLANIFY_PHP) so repeated runs cannot
   accumulate failures and throttle the dev machine itself.
   Needs the dev server running (php -S 127.0.0.1:8000).
   Override the target with PLANIFY_BASE_URL.
   ============================================================ */
const { spawnSync } = require('child_process');
const nodePath = require('path');

const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8000';
const REPO = nodePath.resolve(__dirname, '..', '..');
const PHP = process.env.PLANIFY_PHP || 'php';

const ACCOUNT = 'smoketester';   // also created by smoke.js
const PASSWORD = 'Testpass1!';
const WRONG = 'not-the-password-';

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  - ' + detail : '')); }
};

/* A cookie jar + CSRF token cache: every response updates the session id and token. */
const jar = { cookie: '', csrf: '' };

async function refreshCsrf() {
  const r = await request('GET', '/public/session-status.php');
  try {
    const j = JSON.parse(r.text);
    if (j && j.csrfToken) jar.csrf = j.csrfToken;
  } catch {}
  return jar.csrf;
}

async function request(method, route, opts = {}) {
  // Plain bytes only — see the note in smoke.js: Node's fetch can assert on
  // a gzipped close-delimited response from the dev server and abort the run.
  const headers = Object.assign({ accept: '*/*', 'accept-encoding': 'identity' }, opts.headers || {});
  if (jar.cookie) headers.cookie = jar.cookie;
  if (opts.form) headers['content-type'] = 'application/x-www-form-urlencoded';

  const res = await fetch(BASE + route, {
    method,
    headers,
    body: opts.form,
    redirect: 'manual'
  });

  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  setCookies.forEach(c => {
    const m = /^(PHPSESSID=[^;]+)/.exec(c);
    if (m) jar.cookie = m[1];
  });

  const text = await res.text();
  return { status: res.status, text, headers: res.headers };
}

function form(fields) {
  return new URLSearchParams(fields).toString();
}

const login = async (identity, password) => {
  if (!jar.csrf) await refreshCsrf();
  const r = await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity, password, csrf_token: jar.csrf })
  });
  if (r.status === 302) await refreshCsrf();
  return r;
};

const retryAfter = res => Number(res.headers.get('retry-after'));

/* n wrong passwords in a row; returns the statuses seen. */
async function wrongPasswords(identity, n) {
  const statuses = [];
  for (let i = 0; i < n; i++) {
    statuses.push((await login(identity, WRONG + i)).status);
  }
  return statuses;
}

const section = title => console.log('--- ' + title + ' ---');

/* Wipes the throttle's rows through the PHP CLI so a run always starts
   (and ends) from a clean slate. Never fatal: a missing CLI just means
   stale rows from an earlier run may still be counted. */
function clearAttempts(phase) {
  const code = "require getcwd() . '/config/database.php';"
    + " getCnx()->exec('DELETE FROM login_attempts'); echo 'ok';";
  const r = spawnSync(PHP, ['-r', code], { cwd: REPO, encoding: 'utf8', timeout: 30000 });
  const ok = !r.error && r.status === 0 && /ok/.test(r.stdout || '');
  if (!ok) {
    console.log('  WARN  could not clear login_attempts (' + phase + '): '
      + (r.error ? r.error.message : String(r.stderr || '').trim() || 'exit ' + r.status)
      + ' - set PLANIFY_PHP to a PHP CLI with pdo_mysql');
  }
  return ok;
}

async function main() {
  /* 0. the app is up, then start from an empty throttle */
  section('app');
  let res;
  try {
    res = await request('GET', '/public/session-status.php');
  } catch (err) {
    console.error('\nCannot reach ' + BASE + ' - start the dev server first:');
    console.error('  php -S 127.0.0.1:8000 -t <repo root>');
    console.error(err.message);
    process.exit(2);
  }
  check('session endpoint answers', res.status === 200, 'status=' + res.status);
  clearAttempts('start');

  /* 1. one identity is throttled after five failures */
  section('identity throttle');
  await refreshCsrf();
  let reg = await request('POST', '/controllers/AuthController.php', {
    form: form({
      action: 'register', first_name: 'Smoke', last_name: 'Tester',
      username: ACCOUNT, email: ACCOUNT + '@example.com',
      password: PASSWORD, confirm_password: PASSWORD,
      registration_type: 'normal', university: '',
      csrf_token: jar.csrf
    })
  });
  if (reg.status === 302) await refreshCsrf();
  check('account exists or was just created', reg.status === 302 || reg.status === 409,
    'register status=' + reg.status + ' body=' + reg.text.slice(0, 120));

  const baseline = await login(ACCOUNT, PASSWORD);
  check('baseline sign-in works', baseline.status === 302, 'status=' + baseline.status);

  const ghost = 'ghost_' + Date.now();
  const five = await wrongPasswords(ghost, 5);
  check('five wrong passwords are refused',
    five.length === 5 && five.every(s => s === 401), five.join(','));

  const locked = await login(ghost, WRONG + 'sixth');
  check('the sixth attempt is throttled', locked.status === 429, 'status=' + locked.status);
  const wait1 = retryAfter(locked);
  check('the throttle says how long to wait', wait1 >= 1 && wait1 <= 900, 'Retry-After=' + wait1);

  const still = await login(ghost, WRONG + 'seventh');
  check('the next attempt is still throttled', still.status === 429, 'status=' + still.status);

  /* 2. the lock is per identity, not per machine */
  section('one name does not lock the machine');
  const other = await login(ACCOUNT, PASSWORD);
  check('a different account still signs in', other.status === 302, 'status=' + other.status);

  const two = await wrongPasswords(ACCOUNT, 2);
  check('two wrong passwords are refused', two.every(s => s === 401), two.join(','));

  const cleared = await login(ACCOUNT, PASSWORD);
  check('a correct password clears that identity', cleared.status === 302, 'status=' + cleared.status);

  const four = await wrongPasswords(ACCOUNT, 4);
  check('the slate really was cleared (four fresh 401s, no 429)',
    four.length === 4 && four.every(s => s === 401), four.join(','));
  // had the old rows survived, failure #4 would have seen five and answered 429

  const clean = await login(ACCOUNT, PASSWORD);
  check('the account signs in clean again', clean.status === 302, 'status=' + clean.status);

  const ghostAgain = await login(ghost, WRONG + 'later');
  check('one success does not unlock another name', ghostAgain.status === 429,
    'status=' + ghostAgain.status);

  /* 3. a real account is locked before its password is checked */
  section('lock precedes verification');
  const fiveReal = await wrongPasswords(ACCOUNT, 5);
  check('five wrong passwords lock the real account',
    fiveReal.length === 5 && fiveReal.every(s => s === 401), fiveReal.join(','));

  const correctButLocked = await login(ACCOUNT, PASSWORD);
  check('even the correct password is refused while locked',
    correctButLocked.status === 429, 'status=' + correctButLocked.status);
  const wait2 = retryAfter(correctButLocked);
  check('the refusal still reports a wait', wait2 >= 1 && wait2 <= 900, 'Retry-After=' + wait2);

  /* 4. fifty failures from one address lock the address itself */
  section('address throttle');
  let addressLocked = false;
  let addressWait = 0;
  let unexpected = '';

  for (let g = 0; g < 12 && !addressLocked && !unexpected; g++) {
    const spray = 'spray_' + Date.now() + '_' + g;
    for (let k = 0; k < 5; k++) {
      const r = await login(spray, WRONG + k);
      if (r.status === 429) {
        // this identity has at most four failures of its own, so only the
        // address bucket can be over its limit
        addressLocked = true;
        addressWait = retryAfter(r);
        break;
      }
      if (r.status !== 401) {
        unexpected = 'spray ' + g + '/' + k + ' answered ' + r.status;
        break;
      }
    }
  }
  check('failing across many names throttles the address', addressLocked, unexpected || 'never locked');
  check('the address lock reports a wait', addressWait >= 1 && addressWait <= 900,
    'Retry-After=' + addressWait);

  /* 5. clean up so the dev machine is usable immediately afterwards */
  section('cleanup');
  clearAttempts('end');
  const restored = await login(ACCOUNT, PASSWORD);
  check('sign-in works again after cleanup', restored.status === 302, 'status=' + restored.status);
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
