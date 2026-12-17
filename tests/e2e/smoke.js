'use strict';
/* ============================================================
   Planify end-to-end smoke
   ------------------------------------------------------------
   Drives the real application over HTTP: the shell, the session,
   guest lock-out, registration, a full task round-trip and logout.
   No browser and no dependencies — it needs the dev server
   running (php -S 127.0.0.1:8000), which is what `npm test`
   expects. Override the target with PLANIFY_BASE_URL.
   ============================================================ */
const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8000';

const IDENTITY = 'smoketester';
const PASSWORD = 'Testpass1!';
const TASK_TITLE = 'SMOKE round-trip task';

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  - ' + detail : '')); }
};

/* A cookie jar: every response updates the session id we send back. */
const jar = { cookie: '' };

async function request(method, path, opts = {}) {
  const headers = Object.assign({ accept: '*/*' }, opts.headers || {});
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
  return { status: res.status, text, json: safeJson(text),
           type: res.headers.get('content-type') || '' };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function form(fields) {
  return new URLSearchParams(fields).toString();
}

const section = title => console.log('--- ' + title + ' ---');

async function main() {
  /* 1. the app is up and serving the shell */
  section('app');
  let res;
  try {
    res = await request('GET', '/public/index.php');
  } catch (err) {
    console.error('\nCannot reach ' + BASE + ' - start the dev server first:');
    console.error('  php -S 127.0.0.1:8000 -t <repo root>');
    console.error(err.message);
    process.exit(2);
  }
  check('shell serves', res.status === 200 && /<title>Planify/.test(res.text), 'status=' + res.status);
  check('the shell declares a guest session',
    /data-auth="guest"/.test(res.text), 'data-auth missing');

  const core = await request('GET', '/public/assets/js/planify-core.js');
  check('planify-core.js serves', core.status === 200, 'status=' + core.status);
  const app = await request('GET', '/public/assets/js/planify.js');
  check('planify.js serves', app.status === 200, 'status=' + app.status);
  const sw = await request('GET', '/public/sw.js');
  check('the service worker serves',
    sw.status === 200 && /self\.addEventListener\('fetch'/.test(sw.text), 'status=' + sw.status);
  const manifest = await request('GET', '/public/manifest.json');
  check('the install manifest serves',
    manifest.status === 200 && manifest.json && manifest.json.display === 'standalone',
    'status=' + manifest.status);

  /* 2. a guest is locked out of everything private */
  section('guest lock-out');
  const guestStatus = await request('GET', '/public/session-status.php');
  check('session-status answers JSON', guestStatus.status === 200 && guestStatus.json !== null,
    'status=' + guestStatus.status);
  check('guest is not authenticated', guestStatus.json && guestStatus.json.authenticated === false,
    guestStatus.text.slice(0, 120));

  check('guest cannot read tasks', (await request('GET', '/public/tasks.php')).status === 401);
  check('guest cannot read availability', (await request('GET', '/public/availability.php')).status === 401);
  check('guest cannot read appointments', (await request('GET', '/public/appointments.php')).status === 401);
  check('guest cannot read notification prefs', (await request('GET', '/public/prefs.php')).status === 401);

  /* 3. sign in (register on the very first run) */
  section('authentication');
  let reg = await request('POST', '/controllers/AuthController.php', {
    form: form({
      action: 'register', first_name: 'Smoke', last_name: 'Tester',
      username: IDENTITY, email: IDENTITY + '@example.com',
      password: PASSWORD, confirm_password: PASSWORD,
      registration_type: 'normal', university: ''
    })
  });
  const known = reg.status === 409;
  check('account exists or was just created', reg.status === 302 || known,
    'register status=' + reg.status + ' body=' + reg.text.slice(0, 120));

  const login = await request('POST', '/controllers/AuthController.php', {
    form: form({ action: 'login', identity: IDENTITY, password: PASSWORD })
  });
  check('login redirects', login.status === 302, 'status=' + login.status + ' body=' + login.text.slice(0, 120));
  check('session cookie issued', /PHPSESSID=/.test(jar.cookie), jar.cookie);

  const authed = await request('GET', '/public/session-status.php');
  check('session reports an authenticated user',
    authed.json && authed.json.authenticated === true, authed.text.slice(0, 160));

  /* 4. a full task round-trip against the database */
  section('task round-trip');
  let board = await request('GET', '/public/tasks.php');
  check('board loads', board.status === 200 && board.json && board.json.success === true,
    'status=' + board.status);
  check('board is an array', board.json && Array.isArray(board.json.tasks));
  check('a first visit is seeded', (board.json && board.json.tasks.length > 0) === true,
    'tasks=' + (board.json ? board.json.tasks.length : 'n/a'));

  // start from a known place in case an earlier run died midway
  for (const t of (board.json.tasks || []).filter(t => t.title === TASK_TITLE)) {
    await request('DELETE', '/public/tasks.php', { json: { id: t.id } });
  }

  const created = await request('POST', '/public/tasks.php', {
    json: {
      action: 'create', title: TASK_TITLE, description: 'Made by the smoke test.',
      deadline: '2026-12-24', priority: 'High', status: 'To do', category: 'Project', repeat: false
    }
  });
  check('create answers 200 + success',
    created.status === 200 && created.json && created.json.success === true,
    'status=' + created.status + ' body=' + created.text.slice(0, 160));
  const id = created.json && created.json.task && created.json.task.id;
  check('create returns a real id', typeof id === 'number', String(id));

  board = await request('GET', '/public/tasks.php');
  check('the task survives a reload',
    (board.json.tasks || []).some(t => t.id === id && t.title === TASK_TITLE));

  const moved = await request('POST', '/public/tasks.php', { json: { action: 'status', id, status: 'Completed' } });
  check('status change accepted', moved.status === 200 && moved.json && moved.json.success === true,
    moved.text.slice(0, 160));

  board = await request('GET', '/public/tasks.php');
  const stored = (board.json.tasks || []).find(t => t.id === id);
  check('status change persisted', stored && stored.status === 'Completed',
    stored ? stored.status : 'not found');

  const removed = await request('DELETE', '/public/tasks.php', { json: { id } });
  check('delete accepted', removed.status === 200 && removed.json && removed.json.success === true,
    removed.text.slice(0, 160));

  board = await request('GET', '/public/tasks.php');
  check('the task is gone', !(board.json.tasks || []).some(t => t.id === id));

  const again = await request('DELETE', '/public/tasks.php', { json: { id } });
  check('deleting twice reports 404', again.status === 404, 'status=' + again.status);

  /* 5. bad input is refused, not stored */
  section('validation');
  const bad = await request('POST', '/public/tasks.php', {
    json: { action: 'create', title: '', description: 'x', deadline: '2026-12-24' }
  });
  check('an empty title is refused', bad.status === 400, 'status=' + bad.status);
  check('the refusal uses the shared envelope',
    bad.json && bad.json.success === false && typeof bad.json.message === 'string', bad.text.slice(0, 160));

  /* 6. notification prefs + the ICS subscription feed */
  section('prefs and calendar feed');
  const prefs = await request('GET', '/public/prefs.php');
  check('prefs load for a member',
    prefs.status === 200 && prefs.json && prefs.json.success === true &&
    prefs.json.prefs && typeof prefs.json.prefs.weekly === 'boolean',
    'status=' + prefs.status);

  const saved = await request('POST', '/public/prefs.php', {
    json: { action: 'save', weekly: !prefs.json.prefs.weekly }
  });
  const reread = await request('GET', '/public/prefs.php');
  check('a flipped toggle survives a reload',
    saved.status === 200 && reread.json &&
    reread.json.prefs.weekly === !prefs.json.prefs.weekly,
    'saved=' + saved.status + ' weekly=' + (reread.json && reread.json.prefs.weekly));

  const minted = await request('POST', '/public/prefs.php', { json: { action: 'ics', op: 'create' } });
  const feedUrl = minted.json && minted.json.ics && minted.json.ics.url;
  check('an ICS token is minted with a feed URL',
    minted.status === 200 && typeof feedUrl === 'string' && /\/public\/feed\.php\?t=[0-9a-f]{40}$/.test(feedUrl),
    String(feedUrl));

  // the feed is a capability URL: fetch it with no session at all
  const feedPath = feedUrl ? feedUrl.replace(/^https?:\/\/[^/]+/, '') : '';
  const feed = feedPath ? await request('GET', feedPath) : { status: 0, type: '' };
  check('the feed answers text/calendar without a session',
    feed.status === 200 && /^text\/calendar/.test(feed.type) && /BEGIN:VCALENDAR/.test(feed.text),
    'status=' + feed.status + ' type=' + feed.type);

  const badFeed = await request('GET', '/public/feed.php?t=' + 'a'.repeat(40));
  check('an unknown token is a plain 404', badFeed.status === 404, 'status=' + badFeed.status);
  check('a missing token is a plain 404', (await request('GET', '/public/feed.php')).status === 404);

  const revoked = await request('POST', '/public/prefs.php', { json: { action: 'ics', op: 'revoke' } });
  const afterRevoke = feedPath ? await request('GET', feedPath) : { status: 0 };
  check('revoking the token kills the feed',
    revoked.status === 200 && revoked.json && revoked.json.ics && revoked.json.ics.url === null &&
    afterRevoke.status === 404,
    'revoke=' + revoked.status + ' feed=' + afterRevoke.status);

  /* 7. reviews — the post-meeting flow's read side */
  section('reviews');
  const mine = await request('GET', '/public/ratings.php?mine=1');
  check('a member can read the reviews they posted',
    mine.status === 200 && mine.json && mine.json.success === true && Array.isArray(mine.json.mine),
    'status=' + mine.status);
  const noProvider = await request('GET', '/public/ratings.php');
  check('reading provider ratings still needs a provider id',
    noProvider.status === 400, 'status=' + noProvider.status);

  /* 8. sign out */
  section('logout');
  await request('GET', '/public/logout.php');
  const after = await request('GET', '/public/session-status.php');
  check('session is cleared', after.json && after.json.authenticated === false, after.text.slice(0, 160));
  check('the private board locks again', (await request('GET', '/public/tasks.php')).status === 401);
  const guestMine = await request('GET', '/public/ratings.php?mine=1');
  check('a guest cannot read private rating data', guestMine.status === 401, 'status=' + guestMine.status);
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
