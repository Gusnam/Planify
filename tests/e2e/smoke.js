/* ============================================================
   PLANIFY — self-contained e2e smoke battery
   ------------------------------------------------------------
   Starts an embedded static server for public/ on a random port,
   then drives Chromium through the app: routing, insights,
   "Up next", sorting, keyboard kanban, sound/reminders seams,
   mobile overflow — and fails on any console error.

   CI:  npm install --no-save playwright && npx playwright install chromium
   Local: falls back to playwright-core (CHROME_EXE to override).
   Run:  node tests/e2e/smoke.js
   ============================================================ */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', 'public');
const ENTRY = fs.existsSync(path.join(ROOT, 'index.html')) ? 'index.html' : 'index.php';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.php': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ics': 'text/calendar; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

async function launch() {
  try {
    const { chromium } = require('playwright');           // CI
    return await chromium.launch({ headless: true });
  } catch { /* not installed — fall through */ }
  let chromium;
  try {
    ({ chromium } = require('playwright-core'));          // sibling install
  } catch {
    ({ chromium } = require('C:/Users/Hp/Desktop/planify-verify/node_modules/playwright-core')); // local dev fallback
  }
  const exe = process.env.CHROME_EXE ||
    'C:/Users/Hp/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';
  return chromium.launch({ executablePath: exe, headless: true });
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    let file = path.join(ROOT, url === '/' ? ENTRY : url);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, ENTRY);
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/`;
  console.log(`serving ${ROOT} (${ENTRY}) on ${base}`);

  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  try {
    await page.goto(base + '#' + 'dashboard', { waitUntil: 'load' });
    await sleep(800);

    // ---- boot seams ----
    const boot = await page.evaluate(() => ({
      core: !!window.PLANIFY_CORE,
      sounds: !!window.__sounds,
      reminders: !!window.__reminders,
      active: document.querySelector('.page.active')?.id
    }));
    console.log('BOOT:', JSON.stringify(boot));
    assert(boot.core, 'window.PLANIFY_CORE missing — planify-core.js did not load');
    assert(boot.sounds, 'window.__sounds seam missing');
    assert(boot.reminders, 'window.__reminders seam missing');
    assert(boot.active === 'page-dashboard', 'boots on the dashboard, got ' + boot.active);

    // ---- routing: every nav page activates ----
    const PAGES = ['dashboard', 'insights', 'tasks', 'calendar', 'booking', 'availability', 'settings'];
    for (const p of PAGES) {
      await page.evaluate(name => { location.hash = name; }, p);
      await sleep(250);
      const ok = await page.evaluate(name =>
        document.querySelector('#page-' + name)?.classList.contains('active') &&
        document.querySelector(`.nav-item[data-page="${name}"]`)?.classList.contains('active'), p);
      assert(ok, 'route failed for #' + p);
    }

    // ---- insights (#1 + #7) ----
    await page.evaluate(() => { location.hash = 'insights'; });
    await sleep(400);
    const ins = await page.evaluate(() => ({
      bars: document.querySelectorAll('#focus-chart i').length,
      axis: document.querySelectorAll('#focus-chart-axis span').length,
      streak: document.querySelector('#focus-streak')?.textContent,
      ring: document.querySelector('#review-ring')?.textContent,
      verdict: document.querySelector('#review-verdict')?.textContent
    }));
    console.log('INSIGHTS:', JSON.stringify(ins));
    assert(ins.bars === 14 && ins.axis === 14, 'focus chart renders 14 days: ' + JSON.stringify(ins));
    assert(/^\d+$/.test(ins.streak), 'streak is numeric: ' + ins.streak);
    assert(/^\d+%$/.test(ins.ring), 'review ring shows a percent: ' + ins.ring);
    assert(ins.verdict && ins.verdict !== '—', 'review verdict filled: ' + ins.verdict);

    // ---- dashboard "Up next" (#2) ----
    await page.evaluate(() => { location.hash = 'dashboard'; });
    await sleep(350);
    const up = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#dashboard-task-list .task-row')];
      return {
        count: rows.length,
        reasons: rows.map(r => r.querySelector('small')?.textContent || ''),
        chips: rows.map(r => r.querySelector('.priority-pill')?.textContent || '')
      };
    });
    console.log('UP NEXT:', JSON.stringify(up));
    assert(up.count >= 3, 'up-next has rows: ' + up.count);
    assert(up.reasons.every(r => /Due|Overdue/.test(r)), 'reason lines: ' + JSON.stringify(up.reasons));
    assert(up.chips.every(c => /^P[123]$/.test(c)), 'P-chips: ' + JSON.stringify(up.chips));

    // ---- tasks: sorting + P-chips (#2) ----
    await page.evaluate(() => { location.hash = 'tasks'; });
    await sleep(350);
    const before = await page.evaluate(() =>
      [...document.querySelectorAll('#task-table-body tr td:first-child strong')].map(e => e.textContent));
    await page.selectOption('#task-sort', 'priority');
    await sleep(250);
    const after = await page.evaluate(() => ({
      titles: [...document.querySelectorAll('#task-table-body tr td:first-child strong')].map(e => e.textContent),
      chips: [...document.querySelectorAll('#task-table-body .priority-pill')].map(e => e.textContent)
    }));
    console.log('SORT:', JSON.stringify(after.titles));
    assert(JSON.stringify(before) !== JSON.stringify(after.titles), 'priority sort reorders the table');
    assert(after.chips.every(c => /^P[123]$/.test(c)), 'table P-chips: ' + JSON.stringify(after.chips));
    await page.selectOption('#task-sort', 'smart');
    await sleep(200);

    // ---- keyboard kanban (#10) ----
    const kb = await page.evaluate(() => {
      const card = document.querySelector('.kanban-card[data-task-id]');
      card.focus();
      return { id: card.dataset.taskId, focused: document.activeElement === card, tab: card.getAttribute('tabindex') };
    });
    assert(kb.focused && kb.tab === '0', 'card focusable: ' + JSON.stringify(kb));
    const kbBefore = await page.evaluate(id =>
      document.querySelector(`.kanban-card[data-task-id="${id}"]`)?.closest('.kanban-column')?.dataset.status, kb.id);
    await page.keyboard.press('ArrowRight');
    await sleep(450);
    const kbAfter = await page.evaluate(id => {
      const c = document.querySelector(`.kanban-card[data-task-id="${id}"]`);
      return { status: c?.closest('.kanban-column')?.dataset.status, focused: document.activeElement === c };
    }, kb.id);
    console.log('KEYBOARD:', kbBefore, '->', JSON.stringify(kbAfter));
    assert(kbAfter.status && kbAfter.status !== kbBefore, `arrow moves card (${kbBefore} -> ${kbAfter.status})`);
    assert(kbAfter.focused, 'focus follows the moved card');
    await page.keyboard.press('ArrowLeft');
    await sleep(300);

    // ---- sound + reminder seams (#4 + #6) ----
    const seams = await page.evaluate(() => ({
      sound: window.__sounds.state(),
      remind: window.__reminders.state()
    }));
    console.log('SEAMS:', JSON.stringify(seams));
    assert(seams.sound.cue === 'chime', 'default timer cue is chime');
    assert(seams.sound.taskCue === 'ding', 'default task cue is ding');
    assert(seams.sound.quietOn === false, 'quiet hours default off');
    assert(['default', 'granted', 'denied', 'unsupported'].includes(seams.remind.permission), 'notification permission readable');

    // ---- mobile: no horizontal overflow at 390px ----
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { location.hash = 'insights'; });
    await sleep(450);
    const mob = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      width: document.documentElement.scrollWidth,
      inner: window.innerWidth
    }));
    console.log('MOBILE:', JSON.stringify(mob));
    assert(!mob.overflow, `no horizontal overflow at 390px (${mob.width} > ${mob.inner})`);

    // ---- console must stay clean ----
    assert(errors.length === 0, 'console/page errors: ' + JSON.stringify(errors));
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.log('\nFAILURES:');
    failures.forEach(f => console.log('  x ' + f));
    process.exit(1);
  }
  console.log('\nE2E SMOKE: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
