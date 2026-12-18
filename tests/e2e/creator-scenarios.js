'use strict';
/* ============================================================
   Planify — creator scenarios (101-114)
   ------------------------------------------------------------
   The three creators (gusnam, m3, paramos) each own their own
   identification, e-mail and password, land on a creator-only
   dashboard, and hold full authority over the platform.

   Credentials must be supplied via environment variables (never
   hardcoded in source control):
     PLANIFY_CREATOR_GUSNAM_PASSWORD
     PLANIFY_CREATOR_M3_PASSWORD
     PLANIFY_CREATOR_PARAMOS_PASSWORD
     PLANIFY_TEST_MEMBER_USERNAME (default: tester1)
     PLANIFY_TEST_MEMBER_PASSWORD
     PLANIFY_RETIRED_PASSWORD     (optional negative check #111)

     A. the traffic + moderation gates (101-103)
     B. each creator signs in with their own password (104-106)
     C. what a creator can read; where a member lands (107-109)
     D. the credentials are genuinely distinct (110-111)
     E. the reserved identities stay taken (112)
     F. a creator can actually act — verify, then restore (113)
     G. the throttle table ends the run empty (114)

   Needs the dev server (php -S 127.0.0.1:8000 -t <repo root>).
   Override the target with PLANIFY_BASE_URL, the CLI with
   PLANIFY_PHP. Wrong-password probes (110-111) record lockout
   rows on purpose; the harness clears them before and after.
   ============================================================ */
const { spawnSync } = require('child_process');
const nodePath = require('path');

const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8000';
const REPO = nodePath.resolve(__dirname, '..', '..');
const PHP = process.env.PLANIFY_PHP || 'php';

const PASSWORD = process.env.PLANIFY_TEST_MEMBER_PASSWORD || '';
const RETIRED_PASSWORD = process.env.PLANIFY_RETIRED_PASSWORD || 'RetiredCheck1!';
/* the three creators — passwords injected strictly from environment */
const CREATORS = [
  { name: 'gusnam',  password: process.env.PLANIFY_CREATOR_GUSNAM_PASSWORD || '',  email: 'gusnam@planify.app' },
  { name: 'm3',      password: process.env.PLANIFY_CREATOR_M3_PASSWORD || '',      email: 'm3@planify.app' },
  { name: 'paramos', password: process.env.PLANIFY_CREATOR_PARAMOS_PASSWORD || '', email: 'paramos@planify.app' }
];
const MEMBER = { name: process.env.PLANIFY_TEST_MEMBER_USERNAME || 'tester1', password: PASSWORD };

if (!PASSWORD || CREATORS.some(c => !c.password)) {
  console.error('Missing required credential environment variables:');
  console.error('  PLANIFY_CREATOR_GUSNAM_PASSWORD, PLANIFY_CREATOR_M3_PASSWORD,');
  console.error('  PLANIFY_CREATOR_PARAMOS_PASSWORD, PLANIFY_TEST_MEMBER_PASSWORD');
  process.exit(2);
}

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  -  ' + detail : '')); }
};
const section = title => console.log('--- ' + title + ' ---');

function form(fields) {
  return new URLSearchParams(fields).toString();
}

/* Every caller gets its own cookie jar so three creators (and a
   member) can hold parallel sessions without clobbering each other. */
async function request(method, route, opts = {}) {
  const jar = opts.jar || { cookie: '', csrf: '' };
  // Plain bytes only — see the note in smoke.js: Node's fetch can assert on
  // a gzipped close-delimited response from the dev server and abort the run.
  const headers = Object.assign({ accept: '*/*', 'accept-encoding': 'identity' }, opts.headers || {});
  if (jar.cookie) headers.cookie = jar.cookie;
  if (method !== 'GET' && jar.csrf && !headers['x-csrf-token']) {
    headers['x-csrf-token'] = jar.csrf;
  }
  if (opts.form && !headers['content-type']) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
  }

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
  const parsed = safeJson(text);
  if (parsed && typeof parsed.csrfToken === 'string' && parsed.csrfToken) {
    jar.csrf = parsed.csrfToken;
  }
  return { status: res.status, text, json: parsed, headers: res.headers, jar };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

async function ensureCsrf(jar) {
  await request('GET', '/public/session-status.php', { jar });
  return jar.csrf || '';
}

const login = async (identity, password, jar) => {
  const csrf = await ensureCsrf(jar);
  const r = await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity, password, csrf_token: csrf }), jar
  });
  if (r.status === 302) await ensureCsrf(jar);
  return r;
};

/* Wipes (and counts) the throttle rows through the PHP CLI — same
   pattern as rate-limit.js. Never fatal: a missing CLI only means
   stale rows may still be counted. */
function attemptsSql(sql, phase) {
  const code = "require getcwd() . '/config/database.php';"
    + ` echo getCnx()->query(${JSON.stringify(sql)})->fetchColumn();`;
  const r = spawnSync(PHP, ['-r', code], { cwd: REPO, encoding: 'utf8', timeout: 30000 });
  if (r.error || r.status !== 0) {
    console.log('  WARN  login_attempts ' + phase + ' failed: '
      + (r.error ? r.error.message : String(r.stderr || '').trim() || 'exit ' + r.status)
      + ' - set PLANIFY_PHP to a PHP CLI with pdo_mysql');
    return null;
  }
  return String(r.stdout || '').trim();
}
const clearAttempts = phase => attemptsSql('DELETE FROM login_attempts', phase);
const countAttempts = phase => attemptsSql('SELECT COUNT(*) FROM login_attempts', phase);

async function main() {
  clearAttempts('before the run');

  /* ================= A. the gates (101-103) ================= */
  section('A. the gates (101-103)');

  let res = await request('GET', '/public/traffic.php', { jar: { cookie: '' } });
  check('101. traffic.php refuses a guest with 401',
    res.status === 401, 'status=' + res.status);

  const memberJar = { cookie: '' };
  const memberLogin = await login(MEMBER.name, MEMBER.password, memberJar);
  res = await request('GET', '/public/traffic.php', { jar: memberJar });
  check('102. traffic.php refuses a signed-in member with 403',
    memberLogin.status === 302 && res.status === 403,
    'login=' + memberLogin.status + ' traffic=' + res.status);

  res = await request('GET', '/public/moderation.php', { jar: memberJar });
  check('103. moderation.php refuses a signed-in member with 403',
    res.status === 403, 'status=' + res.status);

  /* ================= B. the three sign-ins (104-106) ================= */
  section('B. the three creators sign in (104-106)');

  const creatorJars = {};
  for (const [i, creator] of CREATORS.entries()) {
    const jar = { cookie: '' };
    const r = await login(creator.name, creator.password, jar);
    const location = r.headers.get('location') || '';
    check((104 + i) + '. ' + creator.name + ' signs in with their own password and lands on #creator',
      r.status === 302 && /#creator$/.test(location),
      'status=' + r.status + ' location=' + location);
    creatorJars[creator.name] = jar;
  }

  /* ================= C. what a creator can read (107-109) ================= */
  section('C. creator reads, member landing (107-109)');

  let allReadTraffic = true;
  let trafficDetail = '';
  let allReadModeration = true;
  let modDetail = '';
  for (const creator of CREATORS) {
    const jar = creatorJars[creator.name];

    const t = await request('GET', '/public/traffic.php', { jar });
    const tj = t.json;
    const ok = t.status === 200 && tj && tj.success === true &&
      Array.isArray(tj.traffic && tj.traffic.series) && tj.traffic.series.length === 14 &&
      tj.traffic.who && 'guest' in tj.traffic.who && 'member' in tj.traffic.who && 'creator' in tj.traffic.who &&
      tj.platform && tj.platform.users >= 3 && Array.isArray(tj.recent);
    if (!ok) { allReadTraffic = false; trafficDetail += creator.name + ': status=' + t.status + ' '; }

    const m = await request('GET', '/public/moderation.php', { jar });
    const mj = m.json;
    const names = (mj && mj.users || []).map(u => u.username);
    const okM = m.status === 200 && mj && mj.success === true &&
      names.includes('gusnam') && names.includes('m3') && names.includes('paramos');
    if (!okM) { allReadModeration = false; modDetail += creator.name + ': status=' + m.status + ' '; }
  }
  check('107. every creator reads the full traffic payload (14-day series, audience, platform)',
    allReadTraffic, trafficDetail);
  check('108. every creator reads the account roster with all three creators on it',
    allReadModeration, modDetail);

  res = await login(MEMBER.name, MEMBER.password, { cookie: '' });
  const memberLocation = res.headers.get('location') || '';
  check('109. a member signs in to #dashboard, never #creator',
    res.status === 302 && /#dashboard$/.test(memberLocation) && !/#creator$/.test(memberLocation),
    'status=' + res.status + ' location=' + memberLocation);

  /* ================= D. distinct credentials (110-111) ================= */
  section('D. distinct credentials (110-111)');

  res = await login('m3', CREATORS[0].password, { cookie: '' });
  check('110. gusnam\'s password does not open m3\'s account',
    res.status === 401, 'status=' + res.status);

  res = await login('gusnam', RETIRED_PASSWORD, { cookie: '' });
  check('111. the retired shared password no longer opens gusnam',
    res.status === 401, 'status=' + res.status);

  /* ================= E. reserved identities (112) ================= */
  section('E. reserved identities stay taken (112)');

  const register = async (extra) => {
    const regJar = { cookie: '', csrf: '' };
    const csrf = await ensureCsrf(regJar);
    return request('POST', '/controllers/AuthController.php', {
      jar: regJar,
      form: form(Object.assign({
        action: 'register', first_name: 'Reserve', last_name: 'Check',
        username: 'reservecheck', email: 'reserve.check@example.com',
        password: PASSWORD, confirm_password: PASSWORD,
        registration_type: 'normal', university: '', csrf_token: csrf
      }, extra))
    });
  };
  let reservedOk = true;
  let reservedDetail = '';
  for (const [i, creator] of CREATORS.entries()) {
    const r = await register({ email: creator.email, username: 'reservemail' + i });
    if (r.status !== 409) { reservedOk = false; reservedDetail += creator.email + ': ' + r.status + ' '; }
  }
  for (const username of ['gusnam', 'paramos']) {
    const r = await register({ username, email: 'reserve.' + username + '@example.com' });
    if (r.status !== 409) { reservedOk = false; reservedDetail += username + ': ' + r.status + ' '; }
  }
  check('112. the three creator e-mails and the reserved usernames answer 409',
    reservedOk, reservedDetail);

  /* ================= F. full authority (113) ================= */
  section('F. a creator can act (113)');

  const gusJar = creatorJars['gusnam'];
  const roster = (await request('GET', '/public/moderation.php', { jar: gusJar })).json;
  /* prefer the shared scenario account; any plain member works, because
     the flag is restored to its exact original value below */
  const target = roster && (
    (roster.users || []).find(u => u.username === 'scenariotester') ||
    (roster.users || []).find(u => u.roleKey !== 'creator' && u.username !== 'tester1')
  );
  let verifyOk = false;
  let verifyDetail = '';
  if (!target) {
    verifyDetail = 'no plain member on the roster';
  } else {
    const flip = await request('POST', '/public/moderation.php', {
      jar: gusJar,
      headers: { 'content-type': 'application/json' },
      form: JSON.stringify({ action: 'verify', userId: target.id, on: !target.verified })
    });
    const back = await request('POST', '/public/moderation.php', {
      jar: gusJar,
      headers: { 'content-type': 'application/json' },
      form: JSON.stringify({ action: 'verify', userId: target.id, on: target.verified })
    });
    const after = (await request('GET', '/public/moderation.php', { jar: gusJar })).json;
    const restored = after && (after.users || []).find(u => u.id === target.id);
    verifyOk = flip.status === 200 && flip.json && flip.json.success === true &&
      back.status === 200 && back.json && back.json.success === true &&
      restored && restored.verified === target.verified;
    if (!verifyOk) {
      verifyDetail = 'flip=' + flip.status + ' back=' + back.status +
        ' restored=' + (restored ? restored.verified : 'n/a');
    }
  }
  check('113. gusnam flips ' + (target ? target.username : 'a member') +
    '\'s verify flag and puts it back exactly',
    verifyOk, verifyDetail);

  /* ================= G. invariant (114) ================= */
  section('G. invariant (114)');

  clearAttempts('after the run');
  const left = countAttempts('final count');
  check('114. login_attempts ends the run with 0 rows', left === '0', 'rows=' + left);
}

main()
  .then(() => {
    console.log('---');
    console.log('TOTAL: pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
  })
  .catch(err => {
    console.error('HARNESS ERROR: ' + (err && err.stack || err));
    clearAttempts('after a harness error');
    process.exit(2);
  });
