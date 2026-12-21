'use strict';
/* ============================================================
   Planify end-to-end smoke
   ------------------------------------------------------------
   Drives the real application over HTTP: the shell, the session,
   guest lock-out, registration, a full task round-trip, the
   collaboration surfaces (shared lists across two sessions, task
   comments with attachments, badges, @mentions) and logout.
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

async function send(method, path, opts = {}) {
  // opts.jar lets a check drive a second signed-in account alongside the
  // main session (shared lists need an owner AND a member).
  const j = opts.jar || jar;
  // Ask for the plain bytes. The dev server gzips large static files and
  // closes the socket after each response; Node's HTTP client can then hit
  // an internal assertion while finalizing a compressed close-delimited
  // stream (it kills the whole test process mid-run). Browsers and the
  // production server are unaffected — they keep the gzip path.
  const headers = Object.assign({ accept: '*/*', 'accept-encoding': 'identity' }, opts.headers || {});
  if (j.cookie) headers.cookie = j.cookie;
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
    if (m) j.cookie = m[1];
  });

  const text = await res.text();
  return { status: res.status, text, json: safeJson(text),
           type: res.headers.get('content-type') || '' };
}

/* CSRF: the security bootstrap rejects state-changing requests without the
   session token, and sign-in/sign-up rotate it - so a fresh token is read
   from session-status right before every mutating request. The X-CSRF-Token
   header satisfies both the form endpoints and the JSON ones. */
async function request(method, path, opts = {}) {
  if (method !== 'GET' && opts.csrf !== false) {
    const st = await send('GET', '/public/session-status.php', { jar: opts.jar });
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
  check('guest cannot read shared lists', (await request('GET', '/public/groups.php')).status === 401);
  check('guest cannot read task comments', (await request('GET', '/public/task-comments.php?taskId=1')).status === 401);
  check('guest cannot read badges', (await request('GET', '/public/badges.php')).status === 401);
  check('guest cannot read messages', (await request('GET', '/public/messages.php')).status === 401);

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

  /* 8. shared lists — one board, two sessions */
  section('8. shared lists');
  const GROUP_NAME = 'SMOKE shared list';
  const SHARED_TITLE = 'SMOKE shared card';
  const MODAL_TITLE = 'SMOKE modal card';

  // start from a known place in case an earlier run died midway
  let myGroups = await request('GET', '/public/groups.php');
  check('shared lists load for a member',
    myGroups.status === 200 && myGroups.json && myGroups.json.success === true &&
    Array.isArray(myGroups.json.groups), 'status=' + myGroups.status);
  for (const g of (myGroups.json.groups || []).filter(g => g.name === GROUP_NAME)) {
    await request('POST', '/public/groups.php', { json: { action: 'disband', groupId: g.id } });
  }
  board = await request('GET', '/public/tasks.php');
  for (const t of (board.json.tasks || []).filter(t => t.title === SHARED_TITLE || t.title === MODAL_TITLE)) {
    await request('DELETE', '/public/tasks.php', { json: { id: t.id } });
  }
  const staleCtl = await request('GET', '/controllers/TaskController.php');
  for (const t of ((staleCtl.json && staleCtl.json.tasks) || []).filter(t => t.title === MODAL_TITLE)) {
    await request('POST', '/controllers/TaskController.php', { form: form({ action: 'delete', id: String(t.id) }) });
  }

  const badGroup = await request('POST', '/public/groups.php', { json: { action: 'create', name: '' } });
  check('an unnamed list is refused', badGroup.status === 400, 'status=' + badGroup.status);

  const made = await request('POST', '/public/groups.php', { json: { action: 'create', name: GROUP_NAME } });
  check('a shared list is created',
    made.status === 200 && made.json && made.json.success === true &&
    made.json.group && typeof made.json.group.id === 'number',
    'status=' + made.status + ' body=' + made.text.slice(0, 120));
  const gid = made.json && made.json.group && made.json.group.id;
  const myId = authed.json.user.id;

  myGroups = await request('GET', '/public/groups.php');
  const listed = (myGroups.json.groups || []).find(g => g.id === gid);
  check('it comes back with me as its only member',
    !!listed && listed.mine === true && listed.members.length === 1 &&
    listed.members[0].id === myId, JSON.stringify(listed && listed.members));

  const ghost = await request('POST', '/public/groups.php', { json: { action: 'invite', groupId: gid, username: 'nosuchuser99' } });
  check('inviting an unknown username is a 404', ghost.status === 404, 'status=' + ghost.status);

  const selfInvite = await request('POST', '/public/groups.php', { json: { action: 'invite', groupId: gid, username: IDENTITY } });
  check('inviting yourself is refused', selfInvite.status === 400, 'status=' + selfInvite.status);

  const invited = await request('POST', '/public/groups.php', { json: { action: 'invite', groupId: gid, username: 'tester1' } });
  check('a second account joins the list',
    invited.status === 200 && invited.json && invited.json.success === true, invited.text.slice(0, 160));

  const twice = await request('POST', '/public/groups.php', { json: { action: 'invite', groupId: gid, username: 'tester1' } });
  check('a double invite reports 409', twice.status === 409, 'status=' + twice.status);

  myGroups = await request('GET', '/public/groups.php');
  const withMember = (myGroups.json.groups || []).find(g => g.id === gid);
  check('both accounts sit on the member row',
    !!withMember && withMember.members.length === 2 &&
    withMember.members.some(m => m.username === 'tester1'),
    JSON.stringify(withMember && withMember.members));

  const shared = await request('POST', '/public/tasks.php', {
    json: {
      action: 'create', title: SHARED_TITLE, description: 'A card for everyone.',
      deadline: '2026-12-24', priority: 'High', status: 'To do', category: 'Project', groupId: gid
    }
  });
  check('a card can be created straight onto the list',
    shared.status === 200 && shared.json && shared.json.task &&
    shared.json.task.groupId === gid && shared.json.task.group === GROUP_NAME,
    shared.text.slice(0, 160));
  const sid = shared.json && shared.json.task && shared.json.task.id;

  // the invited member, in their own session
  const jar2 = { cookie: '' };
  const login2 = await request('POST', '/controllers/AuthController.php', {
    jar: jar2, form: form({ action: 'login', identity: 'tester1', password: PASSWORD })
  });
  check('the second account signs in', login2.status === 302, 'status=' + login2.status);

  let board2 = await request('GET', '/public/tasks.php', { jar: jar2 });
  check('the member sees the shared card on their board',
    !!sid && ((board2.json && board2.json.tasks) || []).some(t =>
      t.id === sid && t.group === GROUP_NAME && t.groupId === gid && t.ownerId === myId),
    'tasks=' + (board2.json ? board2.json.tasks.length : 'n/a'));

  const memberMove = await request('POST', '/public/tasks.php', { jar: jar2, json: { action: 'status', id: sid, status: 'Completed' } });
  check('a member may move the card between columns',
    memberMove.status === 200 && memberMove.json && memberMove.json.success === true,
    memberMove.text.slice(0, 160));

  board2 = await request('GET', '/public/tasks.php', { jar: jar2 });
  const movedRow = (board2.json.tasks || []).find(t => t.id === sid);
  check('the move persisted on both boards', movedRow && movedRow.status === 'Completed',
    movedRow ? movedRow.status : 'missing');

  const memberEdit = await request('POST', '/public/tasks.php', { jar: jar2, json: { action: 'update', id: sid, title: 'Hijacked' } });
  check('a member cannot edit the fields', memberEdit.status === 403, 'status=' + memberEdit.status);

  const memberDelete = await request('DELETE', '/public/tasks.php', { jar: jar2, json: { id: sid } });
  check('a member cannot delete the card', memberDelete.status === 404, 'status=' + memberDelete.status);

  const ownerEdit = await request('POST', '/public/tasks.php', { json: { action: 'update', id: sid, status: 'To do' } });
  check('the owner still edits in full',
    ownerEdit.status === 200 && ownerEdit.json && ownerEdit.json.success === true,
    ownerEdit.text.slice(0, 160));

  // the new-task modal writes through TaskController — same list rules
  const modalCard = await request('POST', '/controllers/TaskController.php', {
    form: form({
      action: 'create', title: MODAL_TITLE, description: 'Made by the modal.',
      due_date: '2026-12-25', priority: 'medium', status: 'pending',
      category: 'Project', repeat: '0', group_id: String(gid)
    })
  });
  check('the modal endpoint lands cards on the list too',
    modalCard.status === 200 && modalCard.json && modalCard.json.success === true &&
    typeof modalCard.json.id === 'number', modalCard.text.slice(0, 160));
  const modalId = modalCard.json && modalCard.json.id;

  const ctlBoard = await request('GET', '/controllers/TaskController.php');
  const ctlRow = ((ctlBoard.json && ctlBoard.json.tasks) || []).find(t => Number(t.id) === modalId);
  check('and reads back with its group name',
    !!ctlRow && ctlRow.group_name === GROUP_NAME && Number(ctlRow.group_id) === gid,
    JSON.stringify(ctlRow && { group: ctlRow.group_name, groupId: ctlRow.group_id }));

  board2 = await request('GET', '/public/tasks.php', { jar: jar2 });
  check('the member sees that card too',
    ((board2.json && board2.json.tasks) || []).some(t => t.id === modalId && t.group === GROUP_NAME));

  const ghostCard = await request('POST', '/controllers/TaskController.php', {
    form: form({
      action: 'create', title: 'Ghost card', description: 'x', due_date: '2026-12-25',
      priority: 'medium', status: 'pending', category: 'Project', repeat: '0', group_id: '99999999'
    })
  });
  check('a list you are not on is refused', ghostCard.status === 403, 'status=' + ghostCard.status);

  const ownerLeave = await request('POST', '/public/groups.php', { json: { action: 'leave', groupId: gid } });
  check('the owner cannot walk away from their own list', ownerLeave.status === 409, 'status=' + ownerLeave.status);

  const memberDisband = await request('POST', '/public/groups.php', { jar: jar2, json: { action: 'disband', groupId: gid } });
  check('only the owner can disband a list', memberDisband.status === 403, 'status=' + memberDisband.status);

  /* 9. the conversation attached to a card */
  section('9. task comments');
  const noThread = await request('GET', '/public/task-comments.php?taskId=99999999');
  check('an unknown card has no thread', noThread.status === 404, 'status=' + noThread.status);

  const emptyThread = await request('GET', '/public/task-comments.php?taskId=' + sid);
  check('the thread starts empty',
    emptyThread.status === 200 && emptyThread.json && emptyThread.json.success === true &&
    emptyThread.json.comments.length === 0, emptyThread.text.slice(0, 160));

  const c1 = await request('POST', '/public/task-comments.php', { json: { taskId: sid, body: 'Owner comment.' } });
  check('the owner comments',
    c1.status === 200 && c1.json && c1.json.success === true &&
    c1.json.comment && c1.json.comment.mine === true, c1.text.slice(0, 160));

  const note = Buffer.from('smoke attachment body').toString('base64');
  const c2 = await request('POST', '/public/task-comments.php', {
    jar: jar2, json: { taskId: sid, body: 'Member comment.', attachment: { data: note, name: 'smoke-note.txt' } }
  });
  const att = c2.json && c2.json.comment && c2.json.comment.attachment;
  check('a member comments with an attachment',
    c2.status === 200 && !!att && /^uploads\/[0-9a-f]{32}\.txt$/.test(att.url) &&
    att.name === 'smoke-note.txt', c2.text.slice(0, 200));
  const attUrl = att ? att.url : '';

  const served = attUrl ? await request('GET', '/public/' + attUrl) : { status: 0, text: '' };
  check('the attachment serves under its random name',
    served.status === 200 && served.text.includes('smoke attachment body'),
    'status=' + served.status);

  const both = await request('GET', '/public/task-comments.php?taskId=' + sid);
  check('both comments sit in the thread',
    both.json && both.json.comments.length === 2 && both.json.comments.some(c => !c.mine),
    'n=' + (both.json ? both.json.comments.length : 'n/a'));

  const crossId = c1.json && c1.json.comment && c1.json.comment.id;
  const cross = await request('DELETE', '/public/task-comments.php', { jar: jar2, json: { id: crossId } });
  check('you cannot delete someone else’s comment', cross.status === 404, 'status=' + cross.status);

  /* 10. streak + collaboration badges */
  section('10. badges');
  const catalog = await request('GET', '/public/badges.php');
  check('the catalogue loads with eight badges',
    catalog.status === 200 && catalog.json && catalog.json.success === true &&
    Array.isArray(catalog.json.badges) && catalog.json.badges.length === 8 &&
    catalog.json.badges.every(b => typeof b.key === 'string' && typeof b.label === 'string' && typeof b.earned === 'boolean'),
    'n=' + (catalog.json ? catalog.json.badges.length : 'n/a'));

  const unearned = await request('POST', '/public/badges.php', { json: { key: 'first_review' } });
  check('a server-checked badge cannot be taken on trust', unearned.status === 403, 'status=' + unearned.status);

  const shape = await request('POST', '/public/badges.php', { json: { key: 'streak_30', days: 'soon' } });
  check('a streak must arrive in whole days', shape.status === 400, 'status=' + shape.status);

  const shortStreak = await request('POST', '/public/badges.php', { json: { key: 'streak_30', days: 29 } });
  check('a streak under the threshold is refused', shortStreak.status === 403, 'status=' + shortStreak.status);

  const streak = await request('POST', '/public/badges.php', { json: { key: 'streak_3', days: 3 } });
  check('a reached streak is earned',
    streak.status === 200 && streak.json && streak.json.earned === true, streak.text.slice(0, 160));

  const againClaim = await request('POST', '/public/badges.php', { json: { key: 'streak_3', days: 3 } });
  check('claiming twice keeps the original stamp',
    againClaim.status === 200 && againClaim.json && againClaim.json.already === true &&
    !!streak.json && againClaim.json.earnedAt === streak.json.earnedAt, againClaim.text.slice(0, 160));

  const sharedBadge = await request('POST', '/public/badges.php', { json: { key: 'list_shared' } });
  check('starting a shared list earns its badge',
    sharedBadge.status === 200 && sharedBadge.json && sharedBadge.json.earned === true,
    sharedBadge.text.slice(0, 160));

  const talked = await request('POST', '/public/badges.php', { json: { key: 'in_the_conversation' } });
  check('commenting on a card earns the conversation badge',
    talked.status === 200 && talked.json && talked.json.earned === true, talked.text.slice(0, 160));

  const rereadBadges = await request('GET', '/public/badges.php');
  const earnedKeys = ((rereadBadges.json && rereadBadges.json.badges) || []).filter(b => b.earned).map(b => b.key);
  check('the earned badges read back with their stamps',
    ['streak_3', 'list_shared', 'in_the_conversation'].every(k => earnedKeys.includes(k)) &&
    !earnedKeys.includes('first_review'), earnedKeys.join(','));

  /* 11. leaving, disbanding, and the cards that survive */
  section('11. leaving and disbanding');
  const left = await request('POST', '/public/groups.php', { jar: jar2, json: { action: 'leave', groupId: gid } });
  check('a member may leave the list',
    left.status === 200 && left.json && left.json.success === true, left.text.slice(0, 160));

  const afterLeaveGroups = await request('GET', '/public/groups.php', { jar: jar2 });
  check('the list is gone from their sidebar',
    afterLeaveGroups.json && !(afterLeaveGroups.json.groups || []).some(g => g.id === gid),
    afterLeaveGroups.text.slice(0, 160));

  board2 = await request('GET', '/public/tasks.php', { jar: jar2 });
  check('and its cards leave their board',
    !((board2.json && board2.json.tasks) || []).some(t => t.id === sid || t.id === modalId),
    'tasks=' + (board2.json ? board2.json.tasks.length : 'n/a'));

  const exMemberCard = await request('POST', '/public/tasks.php', {
    jar: jar2, json: { action: 'create', title: 'Sneak card', description: 'x', deadline: '2026-12-24', groupId: gid }
  });
  check('an ex-member cannot add cards to it', exMemberCard.status === 403, 'status=' + exMemberCard.status);

  const exMemberInvite = await request('POST', '/public/groups.php', {
    jar: jar2, json: { action: 'invite', groupId: gid, username: 'scenariotester' }
  });
  check('an ex-member cannot invite anyone', exMemberInvite.status === 403, 'status=' + exMemberInvite.status);

  const exMemberThread = await request('GET', '/public/task-comments.php?taskId=' + sid, { jar: jar2 });
  check('an ex-member cannot read the thread', exMemberThread.status === 404, 'status=' + exMemberThread.status);

  const disbanded = await request('POST', '/public/groups.php', { json: { action: 'disband', groupId: gid } });
  check('the owner disbands the list',
    disbanded.status === 200 && disbanded.json && disbanded.json.success === true,
    disbanded.text.slice(0, 160));

  const goneGroups = await request('GET', '/public/groups.php');
  check('the list is really gone', !(goneGroups.json.groups || []).some(g => g.id === gid));

  board = await request('GET', '/public/tasks.php');
  const survivedA = (board.json.tasks || []).find(t => t.id === sid);
  const survivedB = (board.json.tasks || []).find(t => t.id === modalId);
  check('disbanding keeps every card, now private',
    !!survivedA && !!survivedB &&
    survivedA.groupId === null && survivedA.group === null &&
    survivedB.groupId === null && survivedB.group === null,
    JSON.stringify([survivedA && { groupId: survivedA.groupId }, survivedB && { groupId: survivedB.groupId }]));

  const ownId = c2.json && c2.json.comment && c2.json.comment.id;
  const ownDelete = await request('DELETE', '/public/task-comments.php', { jar: jar2, json: { id: ownId } });
  check('a member removes their own comment',
    ownDelete.status === 200 && ownDelete.json && ownDelete.json.success === true,
    ownDelete.text.slice(0, 160));

  const afterFile = attUrl ? await request('GET', '/public/' + attUrl) : { status: 200 };
  check('and its attachment is unlinked from disk', afterFile.status === 404, 'status=' + afterFile.status);

  const ownerDeleteId = c1.json && c1.json.comment && c1.json.comment.id;
  const ownerDelete = await request('DELETE', '/public/task-comments.php', { json: { id: ownerDeleteId } });
  check('the owner clears the rest', ownerDelete.status === 200, 'status=' + ownerDelete.status);

  const cleared = await request('GET', '/public/task-comments.php?taskId=' + sid);
  check('the thread reads empty again',
    cleared.json && cleared.json.comments.length === 0,
    'n=' + (cleared.json ? cleared.json.comments.length : 'n/a'));

  const delA = await request('DELETE', '/public/tasks.php', { json: { id: sid } });
  const delModal = await request('POST', '/controllers/TaskController.php', { form: form({ action: 'delete', id: String(modalId) }) });
  check('the fixtures come back out',
    delA.status === 200 && delModal.status === 200 &&
    delA.json && delA.json.success === true && delModal.json && delModal.json.success === true,
    'a=' + delA.status + ' modal=' + delModal.status);

  board = await request('GET', '/public/tasks.php');
  check('no smoke cards remain on the board',
    !((board.json && board.json.tasks) || []).some(t => t.title === SHARED_TITLE || t.title === MODAL_TITLE));

  /* 12. @mentions travel with the message and clear on read */
  section('12. mentions');
  const people = await request('GET', '/public/messages.php?people=1');
  check('the people directory answers',
    people.status === 200 && people.json && people.json.success === true && Array.isArray(people.json.people),
    'status=' + people.status);
  const p1 = (people.json && people.json.people || []).find(p => p.username === 'tester1');
  check('it resolves the other account to an id', !!p1 && typeof p1.id === 'number',
    JSON.stringify(p1));
  check('it never lists yourself',
    !((people.json && people.json.people) || []).some(p => p.username === IDENTITY));
  const tid = p1 && p1.id;

  // clear any leftover unread state from an interrupted earlier run: the
  // legacy ?with= open clears @mentions, and like the real client (chat.js
  // posts action=read when a thread opens) the messages are marked read too,
  // so the badge below counts only the message this run is about to send
  await request('GET', '/public/messages.php?with=' + tid);
  await request('POST', '/public/messages.php', { json: { action: 'read', userId: tid } });

  const sent = await request('POST', '/public/messages.php', {
    jar: jar2, json: { to: myId, body: 'Ping @' + IDENTITY + ' — the shared list is ready.' }
  });
  check('the second account sends a message that mentions you',
    sent.status === 200 && sent.json && sent.json.success === true, sent.text.slice(0, 160));

  const inbox = await request('GET', '/public/messages.php?mentions=1');
  check('the mention lands in your inbox',
    inbox.status === 200 && inbox.json && Array.isArray(inbox.json.mentions) &&
    inbox.json.mentions.length === 1 &&
    inbox.json.mentions[0].from.username === 'tester1' &&
    inbox.json.mentions[0].body.includes('@' + IDENTITY),
    'n=' + (inbox.json ? inbox.json.mentions.length : 'n/a'));

  const partners = await request('GET', '/public/messages.php');
  check('the partner list counts it for the badge',
    partners.json && partners.json.mentions === 1 &&
    (partners.json.conversations || []).some(c => c.userId === tid && c.unread === 1),
    'mentions=' + (partners.json ? partners.json.mentions : 'n/a'));

  const thread = await request('GET', '/public/messages.php?with=' + tid);
  check('opening the thread shows the message',
    thread.status === 200 && thread.json &&
    (thread.json.messages || []).some(m => m.body.includes('the shared list is ready')),
    thread.text.slice(0, 160));

  const inbox2 = await request('GET', '/public/messages.php?mentions=1');
  check('reading clears the mention',
    inbox2.json && Array.isArray(inbox2.json.mentions) && inbox2.json.mentions.length === 0,
    'n=' + (inbox2.json ? inbox2.json.mentions.length : 'n/a'));

  const partners2 = await request('GET', '/public/messages.php');
  check('and the badge count drops to zero',
    partners2.json && partners2.json.mentions === 0,
    'mentions=' + (partners2.json ? partners2.json.mentions : 'n/a'));

  /* 13. sign out */
  section('13. sign out');
  await request('POST', '/public/logout.php');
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
