'use strict';
/* ============================================================
   Planify E2E HTTP suite — OAuth Endpoints & Custom/Animated Banners
   ------------------------------------------------------------
   Drives real HTTP endpoints (BannerController.php, banner.php,
   UserController.php, oauth-start.php, oauth-callback-google.php,
   oauth-callback-microsoft.php, oauth-complete.php, OAuthLinkController.php)
   against a running PHP server. Override target with PLANIFY_BASE_URL.
   ============================================================ */

const zlib = require('zlib');

const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8000';
const USER = 'banner_oauth_e2e';
const EMAIL = USER + '@example.com';
const PASS = 'Testpass1!';

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  - ' + detail : '')); }
};
const section = t => console.log('--- ' + t + ' ---');

function makeJar() { return { cookie: '', csrf: '' }; }

async function req(method, route, opts = {}) {
  const jar = opts.jar || null;
  const headers = Object.assign({ accept: '*/*' }, opts.headers || {});
  if (jar && jar.cookie) headers.cookie = jar.cookie;
  if (jar && method !== 'GET' && method !== 'HEAD' && jar.csrf && !headers['x-csrf-token'] && !opts.omitCsrf) {
    headers['x-csrf-token'] = jar.csrf;
  }

  let body;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  } else if (opts.json) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.multipart) {
    const boundary = '----PlanifyBoundary' + Math.random().toString(16).slice(2);
    headers['content-type'] = 'multipart/form-data; boundary=' + boundary;
    const parts = [];
    for (const part of opts.multipart) {
      let head = `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"`;
      if (part.filename) head += `; filename="${part.filename}"`;
      head += '\r\n';
      if (part.contentType) head += `Content-Type: ${part.contentType}\r\n`;
      head += '\r\n';
      parts.push(Buffer.from(head, 'utf8'));
      parts.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(String(part.data), 'utf8'));
      parts.push(Buffer.from('\r\n', 'utf8'));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
    body = Buffer.concat(parts);
  }

  const res = await fetch(BASE + route, { method, headers, body, redirect: 'manual' });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (jar) {
    for (const c of setCookies) {
      const m = /^(PHPSESSID=[^;]+)/.exec(c);
      if (m) jar.cookie = m[1];
    }
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, json, buf };
}

async function refreshCsrf(jar) {
  const r = await req('GET', '/public/session-status.php', { jar });
  if (r.json && r.json.csrfToken) jar.csrf = r.json.csrfToken;
  return r;
}

// Pure-Node minimal valid PNG generator (RGB solid color, exact width x height)
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makeSolidPng(width, height, r, g, b) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + width * 3);
  row[0] = 0;
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function makeAnimatedGif(width, height, frames = 3) {
  const parts = [
    Buffer.from('GIF89a', 'ascii'),
    Buffer.from([width & 0xFF, width >> 8, height & 0xFF, height >> 8, 0x80, 0, 0]),
    Buffer.from([0x1F, 0x6F, 0x50, 0x6C, 0x5C, 0xE7]),
    Buffer.from([0x21, 0xFF, 0x0B, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00])
  ];
  for (let i = 0; i < frames; i++) {
    parts.push(Buffer.from([0x21, 0xF9, 0x04, 0x04, 0x0A, 0x00, 0x00, 0x00]));
    parts.push(Buffer.from([0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0]));
    parts.push(Buffer.from([0x02, 0x02, 0x4C, 0x01, 0x00]));
  }
  parts.push(Buffer.from([0x3B]));
  return Buffer.concat(parts);
}

async function main() {
  const jar = makeJar();
  const guestJar = makeJar();

  section('setup authenticated test account');
  await refreshCsrf(jar);
  const reg = await req('POST', '/controllers/AuthController.php', {
    jar,
    form: {
      action: 'register',
      first_name: 'Banner',
      last_name: 'Tester',
      username: USER,
      email: EMAIL,
      password: PASS,
      confirm_password: PASS,
      registration_type: 'normal',
      university: '',
      csrf_token: jar.csrf
    }
  });
  check('test account registered or already exists', reg.status === 302 || reg.status === 409, 'status=' + reg.status);

  await refreshCsrf(jar);
  const login = await req('POST', '/controllers/AuthController.php', {
    jar,
    form: { action: 'login', identity: USER, password: PASS, csrf_token: jar.csrf }
  });
  check('password login works cleanly', login.status === 302, 'status=' + login.status);
  const sess = await refreshCsrf(jar);
  check('authenticated session established', sess.json && sess.json.authenticated === true);

  section('banner capabilities & security gates');
  const guestCaps = await req('GET', '/controllers/BannerController.php', { jar: guestJar });
  check('guest cannot query BannerController capabilities (401)', guestCaps.status === 401);

  const caps = await req('GET', '/controllers/BannerController.php', { jar });
  check('authenticated user receives banner capabilities JSON',
    caps.status === 200 && caps.json && caps.json.success === true && caps.json.static && caps.json.animated,
    caps.text.slice(0, 180));

  const png1 = makeSolidPng(800, 200, 31, 111, 80);
  const noCsrf = await req('POST', '/controllers/BannerController.php', {
    jar,
    omitCsrf: true,
    multipart: [{ name: 'banner', filename: 'test.png', contentType: 'image/png', data: png1 }]
  });
  check('banner upload without CSRF rejected (403)', noCsrf.status === 403);

  const evilSvg = await req('POST', '/controllers/BannerController.php', {
    jar,
    multipart: [{ name: 'banner', filename: 'evil.png', contentType: 'image/png', data: '<svg onload="alert(1)"></svg>' }]
  });
  check('SVG disguised as .png rejected (400)', evilSvg.status === 400);

  section('static banner upload, hardened proxy, replacement, removal & 6 built-in themes');
  const up1 = await req('POST', '/controllers/BannerController.php', {
    jar,
    multipart: [{ name: 'banner', filename: 'first.png', contentType: 'image/png', data: png1 }]
  });
  check('valid static PNG banner uploaded (200)',
    up1.status === 200 && up1.json && up1.json.success === true && /^[0-9a-f]{32}\.png$/.test(up1.json.banner_path),
    up1.text.slice(0, 180));

  const firstUrl = '/public/' + up1.json.bannerUrl;
  const guestProxy = await req('GET', firstUrl, { jar: guestJar });
  check('guest cannot access banner proxy (401)', guestProxy.status === 401);

  const authedProxy = await req('GET', firstUrl, { jar });
  check('authenticated user fetches uploaded banner with hardened headers',
    authedProxy.status === 200
    && authedProxy.headers.get('content-type') === 'image/png'
    && authedProxy.headers.get('x-content-type-options') === 'nosniff'
    && authedProxy.headers.get('cross-origin-resource-policy') === 'same-origin'
    && (authedProxy.headers.get('content-security-policy') || '').includes('sandbox'),
    'status=' + authedProxy.status + ' ct=' + authedProxy.headers.get('content-type'));

  // Replace banner with a second PNG
  const png2 = makeSolidPng(900, 225, 108, 92, 231);
  const up2 = await req('POST', '/controllers/BannerController.php', {
    jar,
    multipart: [{ name: 'banner', filename: 'second.png', contentType: 'image/png', data: png2 }]
  });
  check('replacing banner returns a new randomized filename',
    up2.status === 200 && up2.json && up2.json.banner_path && up2.json.banner_path !== up1.json.banner_path,
    up2.text.slice(0, 180));

  // Animated GIF test (depends on whether host has ImageMagick/Imagick installed)
  const gifBuf = makeAnimatedGif(800, 200, 3);
  const upGif = await req('POST', '/controllers/BannerController.php', {
    jar,
    multipart: [{ name: 'banner', filename: 'anim.gif', contentType: 'image/gif', data: gifBuf }]
  });
  if (caps.json.animated.enabled) {
    check('animated GIF upload succeeds and returns animated=true',
      upGif.status === 200 && upGif.json && upGif.json.animated === true && /\.gif$/.test(upGif.json.banner_path),
      upGif.text.slice(0, 180));
  } else {
    check('animated GIF fails closed (503) when ImageMagick/Imagick is not installed',
      upGif.status === 503 && upGif.json && upGif.json.success === false,
      'status=' + upGif.status + ' body=' + upGif.text.slice(0, 180));
  }

  // Remove banner and verify returning to all 6 built-in themes
  const del = await req('DELETE', '/controllers/BannerController.php', { jar });
  check('DELETE BannerController removes custom banner',
    del.status === 200 && del.json && del.json.success === true && del.json.banner_path === null,
    del.text.slice(0, 180));

  const afterRemoveProxy = await req('GET', '/public/' + up2.json.bannerUrl, { jar });
  check('removed banner returns 404 from proxy', afterRemoveProxy.status === 404);

  const builtInThemes = ['aurora', 'sunset', 'ocean', 'violet', 'mono', 'none'];
  for (const theme of builtInThemes) {
    const tr = await req('POST', '/controllers/UserController.php', {
      jar,
      form: { banner_style: theme }
    });
    check(`built-in banner theme '${theme}' saves cleanly`,
      tr.status === 200 && tr.json && tr.json.user && tr.json.user.banner_style === theme && tr.json.user.banner_path === null,
      tr.text.slice(0, 140));
  }

  section('OAuth HTTP endpoints, query-free callbacks & CSRF');
  const startG = await req('GET', '/public/oauth-start.php?provider=google&intent=login', { jar: guestJar });
  check('oauth-start.php redirects safely (302) when unconfigured', startG.status === 302);

  const cbG = await req('GET', '/public/oauth-callback-google.php?state=bad&code=abc', { jar: guestJar });
  check('query-free oauth-callback-google.php rejects invalid state (302 -> login.php)',
    cbG.status === 302 && (cbG.headers.get('location') || '').includes('login.php'));

  const cbM = await req('GET', '/public/oauth-callback-microsoft.php?state=bad&code=abc', { jar: guestJar });
  check('query-free oauth-callback-microsoft.php rejects invalid state (302 -> login.php)',
    cbM.status === 302 && (cbM.headers.get('location') || '').includes('login.php'));

  const completeNoSession = await req('GET', '/public/oauth-complete.php', { jar: guestJar });
  check('oauth-complete.php without pending session redirects to register.php',
    completeNoSession.status === 302 && (completeNoSession.headers.get('location') || '').includes('register.php'));

  const linksGet = await req('GET', '/controllers/OAuthLinkController.php', { jar });
  check('OAuthLinkController GET reports schemaReady=true & providers',
    linksGet.status === 200 && linksGet.json && linksGet.json.schemaReady === true && linksGet.json.hasPassword === true,
    linksGet.text.slice(0, 180));

  const linksNoCsrf = await req('POST', '/controllers/OAuthLinkController.php', {
    jar,
    omitCsrf: true,
    json: { action: 'unlink', provider: 'google', current_password: PASS }
  });
  check('OAuthLinkController POST without CSRF rejected (403)', linksNoCsrf.status === 403);

  const linksWrongPw = await req('POST', '/controllers/OAuthLinkController.php', {
    jar,
    json: { action: 'unlink', provider: 'google', current_password: 'WrongPassword1!' }
  });
  check('OAuthLinkController POST rejects wrong current password (403)', linksWrongPw.status === 403);
}

main()
  .then(() => {
    console.log('---');
    console.log('TOTAL: pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
  })
  .catch(err => {
    console.error('HARNESS ERROR:', err && err.stack || err);
    process.exit(2);
  });
