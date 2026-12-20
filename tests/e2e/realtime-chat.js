'use strict';
/* ============================================================
   Planify Real-Time Chat Comprehensive E2E & Security Suite
   ------------------------------------------------------------
   Exercises BOTH the live PHP HTTP API (`PLANIFY_BASE_URL`) AND
   the live Node.js Socket.IO server (`PLANIFY_WS_URL`) with 3
   real accounts (Alice, Bob, Charlie) and multiple simultaneous
   browser sessions.
   ============================================================ */

const zlib = require('zlib');
const crypto = require('crypto');
const path = require('path');
const { io } = require(path.resolve(__dirname, '..', '..', 'chat-server', 'node_modules', 'socket.io-client'));

const BASE = process.env.PLANIFY_BASE_URL || 'http://127.0.0.1:8097';
const WS_URL = process.env.PLANIFY_WS_URL || 'http://127.0.0.1:3097';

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
    const boundary = '----PlanifyChatBoundary' + Math.random().toString(16).slice(2);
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

async function createAndLogin(username, first, last) {
  const jar = makeJar();
  const passw = 'Testpass1!';
  await refreshCsrf(jar);
  await req('POST', '/controllers/AuthController.php', {
    jar,
    form: {
      action: 'register',
      first_name: first,
      last_name: last,
      username,
      email: username + '@example.com',
      password: passw,
      confirm_password: passw,
      registration_type: 'normal',
      university: '',
      csrf_token: jar.csrf
    }
  });
  await refreshCsrf(jar);
  const lg = await req('POST', '/controllers/AuthController.php', {
    jar,
    form: { action: 'login', identity: username, password: passw, csrf_token: jar.csrf }
  });
  const st = await refreshCsrf(jar);
  return { jar, userId: st.json && st.json.user ? Number(st.json.user.id) : 0, loginStatus: lg.status };
}

async function connectSocket(jar, opts = {}) {
  const tkRes = await req('GET', '/public/chat-token.php', { jar });
  if (tkRes.status !== 200 || !tkRes.json || !tkRes.json.token) {
    throw new Error('Failed to obtain chat token: ' + tkRes.text);
  }
  return new Promise((resolve, reject) => {
    const s = io(WS_URL, {
      auth: Object.assign({ token: tkRes.json.token }, opts.authExtra || {}),
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000
    });
    const timer = setTimeout(() => { s.disconnect(); reject(new Error('WS connect timeout')); }, 5000);
    s.once('connect', () => { clearTimeout(timer); resolve(s); });
    s.once('connect_error', err => { clearTimeout(timer); s.disconnect(); reject(err); });
  });
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, onEv);
      reject(new Error(`Timeout waiting for ${eventName}`));
    }, timeoutMs);
    function onEv(payload) {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, onEv);
        resolve(payload);
      }
    }
    socket.on(eventName, onEv);
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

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
function makeSolidPng(w, h) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = 31; row[2 + x * 3] = 111; row[3 + x * 3] = 80; }
  const idat = zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)));
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function makeFakeJwt(sub) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'planify-php', aud: 'planify-chat-ws', sub, exp: Math.floor(Date.now() / 1000) + 120 })).toString('base64url');
  const sig = crypto.createHmac('sha256', 'wrong-secret-forged-token-1234567890').update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

async function main() {
  const sockets = [];
  try {
    section('1. Setup real authenticated accounts (Alice, Bob, Charlie)');
    const alice = await createAndLogin('rt_alice01', 'Alice', 'Student');
    const bob = await createAndLogin('rt_bob0002', 'Bob', 'Provider');
    const charlie = await createAndLogin('rt_charlie3', 'Charlie', 'Intruder');
    check('all 3 accounts authenticated with real user IDs',
      alice.userId > 0 && bob.userId > 0 && charlie.userId > 0 && alice.userId !== bob.userId,
      `ids=${alice.userId},${bob.userId},${charlie.userId}`);

    section('2. WebSocket authentication & internal bridge security');
    const unauthWsErr = await new Promise(resolve => {
      const s = io(WS_URL, { transports: ['websocket'], reconnection: false, timeout: 3000 });
      s.once('connect', () => { s.disconnect(); resolve(null); });
      s.once('connect_error', err => { s.disconnect(); resolve(err && err.message); });
    });
    check('unauthenticated WebSocket rejected', unauthWsErr === 'UNAUTHORIZED', String(unauthWsErr));

    const forgedWsErr = await new Promise(resolve => {
      const s = io(WS_URL, { auth: { token: makeFakeJwt(bob.userId) }, transports: ['websocket'], reconnection: false, timeout: 3000 });
      s.once('connect', () => { s.disconnect(); resolve(null); });
      s.once('connect_error', err => { s.disconnect(); resolve(err && err.message); });
    });
    check('forged JWT WebSocket rejected', forgedWsErr === 'UNAUTHORIZED', String(forgedWsErr));

    const extBridgePhp = await req('POST', '/public/chat-internal.php', {
      json: { action: 'touch_presence', userId: alice.userId }
    });
    check('external caller blocked from public/chat-internal.php (403)', extBridgePhp.status === 403);

    const extBridgeNode = await fetch(WS_URL + '/internal/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Planify-Bridge-Secret': 'wrong-secret' },
      body: JSON.stringify({ event: 'message:new', targets: [bob.userId], payload: {} })
    });
    check('external caller blocked from Node /internal/event (403)', extBridgeNode.status === 403);

    section('3. Canonical conversation creation & duplicate prevention');
    const start1 = await req('POST', '/public/messages.php', { jar: alice.jar, json: { action: 'start', to: bob.userId } });
    const start2 = await req('POST', '/public/messages.php', { jar: bob.jar, json: { action: 'start', to: alice.userId } });
    const convId = start1.json && start1.json.conversationId;
    check('Alice & Bob resolve to single canonical conversation ID',
      start1.status === 200 && start2.status === 200 && convId > 0 && start2.json.conversationId === convId,
      `c1=${convId} c2=${start2.json && start2.json.conversationId}`);

    section('4. Real-time multi-session connections & online presence');
    const aliceTab1 = await connectSocket(alice.jar); sockets.push(aliceTab1);
    const aliceTab2 = await connectSocket(alice.jar); sockets.push(aliceTab2);
    const bobTab1 = await connectSocket(bob.jar); sockets.push(bobTab1);
    const charlieTab1 = await connectSocket(charlie.jar); sockets.push(charlieTab1);

    const bobPresence = await new Promise(resolve => {
      bobTab1.emit('presence:query', { userIds: [alice.userId] }, resolve);
    });
    check('Bob sees Alice online while both tabs connected',
      bobPresence && bobPresence.ok && bobPresence.onlineUserIds.includes(alice.userId),
      JSON.stringify(bobPresence));

    // Close Alice's first tab — Alice MUST remain online because aliceTab2 is still active!
    let prematureOffline = false;
    const onOfflineCheck = p => { if (p && p.userId === alice.userId && p.online === false) prematureOffline = true; };
    bobTab1.on('presence:update', onOfflineCheck);
    aliceTab1.disconnect();
    await sleep(650);
    bobTab1.off('presence:update', onOfflineCheck);
    check('closing 1 of 2 sessions keeps user online (multi-device presence)', !prematureOffline);

    // Now close Alice's final session — Bob MUST receive offline update after grace period
    const offlineWait = waitForEvent(bobTab1, 'presence:update', p => p && p.userId === alice.userId && p.online === false, 6500);
    aliceTab2.disconnect();
    const offEv = await offlineWait;
    check('closing last session marks user offline with lastSeen', offEv && offEv.online === false && Boolean(offEv.lastSeen));

    // Reconnect Alice on 2 fresh tabs for messaging tests
    const aliceLive1 = await connectSocket(alice.jar); sockets.push(aliceLive1);
    const aliceLive2 = await connectSocket(alice.jar); sockets.push(aliceLive2);

    section('5. Instant delivery, multi-device sync, idempotency & 3-stage receipts');
    const bobRecvP = waitForEvent(bobTab1, 'message:new', p => p && p.message && p.message.clientMsgId === 'idem_msg_001');
    const aliceSyncP = waitForEvent(aliceLive2, 'message:new', p => p && p.message && p.message.clientMsgId === 'idem_msg_001');

    const send1 = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      json: {
        action: 'send',
        conversationId: convId,
        body: 'Hello Bob! Multiline\nwith emoji 🚀 and <script>alert(1)</script>',
        clientMsgId: 'idem_msg_001',
        sender_id: charlie.userId // Forged sender_id MUST be ignored!
      }
    });
    const m1 = send1.json && send1.json.message;
    check('message persisted cleanly as SENT (not prematurely delivered/read) and forged sender_id ignored',
      send1.status === 200 && m1 && m1.id > 0 && m1.senderId === alice.userId && m1.status === 'sent' && m1.deliveredAt === null && m1.readAt === null,
      send1.text.slice(0, 220));

    const [bobEv, aliceSyncEv] = await Promise.all([bobRecvP, aliceSyncP]);
    check('Bob receives message instantly over WebSocket without refresh',
      bobEv && bobEv.message && bobEv.message.id === m1.id && bobEv.message.mine === false);
    check('Alice second tab receives multi-device sync instantly',
      aliceSyncEv && aliceSyncEv.message && aliceSyncEv.message.id === m1.id && aliceSyncEv.message.mine === true);

    // Duplicate idempotency check
    const dupRes = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      json: { action: 'send', conversationId: convId, body: 'Duplicate retry', clientMsgId: 'idem_msg_001' }
    });
    check('duplicate clientMsgId returns deduped=true with original message id',
      dupRes.status === 200 && dupRes.json && dupRes.json.deduped === true && dupRes.json.message.id === m1.id);

    // Stage 2: DELIVERED receipt
    const delivWait = waitForEvent(aliceLive1, 'receipt:delivered', p => p && Array.isArray(p.messageIds) && p.messageIds.includes(m1.id));
    const delivAck = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'deliver', messageIds: [m1.id] }
    });
    const delivEv = await delivWait;
    check('recipient delivery ack transitions message to DELIVERED and notifies sender in real time',
      delivAck.status === 200 && delivEv && Boolean(delivEv.deliveredAt));

    // Verify unread count is still 1 before Bob reads
    const bobListPre = await req('GET', '/public/messages.php', { jar: bob.jar });
    const bobConvPre = (bobListPre.json.conversations || []).find(c => c.conversationId === convId);
    check('unread counter stays accurate (1) after delivery before read',
      bobConvPre && bobConvPre.unread === 1 && bobListPre.json.totalUnread === 1,
      JSON.stringify(bobConvPre));

    // Stage 3: READ receipt
    const readWait = waitForEvent(aliceLive1, 'receipt:read', p => p && Array.isArray(p.messageIds) && p.messageIds.includes(m1.id));
    const readRes = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'read', conversationId: convId, upToMessageId: m1.id }
    });
    const readEv = await readWait;
    check('recipient mark-read transitions message to READ, notifies sender, and clears unread counter',
      readRes.status === 200 && readRes.json.totalUnread === 0 && readEv && Boolean(readEv.readAt));

    section('6. Typing indicators & unauthorized typing/room rejection');
    const typingStartP = waitForEvent(bobTab1, 'typing:start', p => p && p.conversationId === convId && p.userId === alice.userId);
    aliceLive1.emit('typing:start', { conversationId: convId });
    const tStart = await typingStartP;
    check('Bob receives live typing:start from Alice', Boolean(tStart));

    // Abrupt disconnect clears typing indicator automatically
    const typingStopP = waitForEvent(bobTab1, 'typing:stop', p => p && p.conversationId === convId && p.userId === alice.userId);
    aliceLive1.disconnect();
    const tStop = await typingStopP;
    check('abrupt sender disconnect automatically clears typing indicator', Boolean(tStop));

    // Charlie (unauthorized third party) CANNOT emit typing into Alice<->Bob conversation!
    const charlieTypingAck = await new Promise(resolve => {
      charlieTab1.emit('typing:start', { conversationId: convId }, resolve);
    });
    check('unauthorized user typing injection rejected server-side', charlieTypingAck && charlieTypingAck.ok === false);

    section('7. Reply, Edit, Delete-for-me, Delete-for-everyone & Authorization');
    const replyRes = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'send', conversationId: convId, body: 'Replying to M1!', replyToId: m1.id }
    });
    const m2 = replyRes.json && replyRes.json.message;
    check('reply attaches replyTo snippet cleanly',
      replyRes.status === 200 && m2 && m2.replyTo && m2.replyTo.id === m1.id);

    const editWait = waitForEvent(bobTab1, 'message:edited', p => p && p.messageId === m1.id);
    const editOk = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      json: { action: 'edit', messageId: m1.id, body: 'Hello Bob! Edited cleanly ✨' }
    });
    const editEv = await editWait;
    check('sender edits own message within edit window and recipient updates live',
      editOk.status === 200 && editEv && editEv.body.includes('Edited cleanly'));

    const editForbidden = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'edit', messageId: m1.id, body: 'Hacked!' }
    });
    check('non-sender cannot edit another user message (403)', editForbidden.status === 403);

    const delAllForbidden = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'delete', messageId: m1.id, scope: 'everyone' }
    });
    check('non-sender cannot delete another user message for everyone (403)', delAllForbidden.status === 403);

    // Bob deletes m1 for himself only -> Alice still sees it, Bob does not
    const delMe = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'delete', messageId: m1.id, scope: 'me' }
    });
    const bobThreadAfterDelMe = await req('GET', `/public/messages.php?conversation_id=${convId}`, { jar: bob.jar });
    const aliceThreadAfterDelMe = await req('GET', `/public/messages.php?conversation_id=${convId}`, { jar: alice.jar });
    check('delete-for-me removes message only for caller while preserving peer history',
      delMe.status === 200
      && !bobThreadAfterDelMe.json.messages.some(m => m.id === m1.id)
      && aliceThreadAfterDelMe.json.messages.some(m => m.id === m1.id));

    // Bob deletes his own m2 for everyone -> Alice receives real-time deletion
    const delAllWait = waitForEvent(aliceLive2, 'message:deleted_everyone', p => p && p.messageId === m2.id);
    const delAllOk = await req('POST', '/public/messages.php', {
      jar: bob.jar,
      json: { action: 'delete', messageId: m2.id, scope: 'everyone' }
    });
    const delAllEv = await delAllWait;
    check('delete-for-everyone broadcasts live and clears content', delAllOk.status === 200 && Boolean(delAllEv));

    section('8. Secure attachments & access control');
    const pngBuf = makeSolidPng(200, 120);
    const upImg = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      multipart: [
        { name: 'action', data: 'send' },
        { name: 'conversationId', data: String(convId) },
        { name: 'body', data: 'Check this screenshot' },
        { name: 'attachment', filename: 'notes_photo.png', contentType: 'image/png', data: pngBuf }
      ]
    });
    const imgAtt = upImg.json && upImg.json.message && upImg.json.message.attachments && upImg.json.message.attachments[0];
    check('valid PNG image attachment uploaded cleanly', upImg.status === 200 && imgAtt && imgAtt.id > 0 && imgAtt.kind === 'image', upImg.text.slice(0, 200));

    const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'ascii');
    const upPdf = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      multipart: [
        { name: 'action', data: 'send' },
        { name: 'conversationId', data: String(convId) },
        { name: 'body', data: 'Syllabus PDF' },
        { name: 'attachment', filename: 'syllabus.pdf', contentType: 'application/pdf', data: pdfBuf }
      ]
    });
    const pdfAtt = upPdf.json && upPdf.json.message && upPdf.json.message.attachments && upPdf.json.message.attachments[0];
    check('valid PDF document attachment uploaded cleanly', upPdf.status === 200 && pdfAtt && pdfAtt.id > 0 && pdfAtt.kind === 'file', upPdf.text.slice(0, 200));

    // Participant Bob downloads both with hardened headers
    const bobImg = await req('GET', `/public/chat-attachment.php?id=${imgAtt.id}`, { jar: bob.jar });
    const bobPdf = await req('GET', `/public/chat-attachment.php?id=${pdfAtt.id}&download=1`, { jar: bob.jar });
    check('authorized participant retrieves image & PDF with nosniff + sandbox + attachment headers',
      bobImg.status === 200 && bobImg.headers.get('x-content-type-options') === 'nosniff'
      && (bobImg.headers.get('content-security-policy') || '').includes('sandbox')
      && bobPdf.status === 200 && (bobPdf.headers.get('content-disposition') || '').startsWith('attachment'));

    // Unauthorized Charlie & guest CANNOT access attachments
    const charlieAtt = await req('GET', `/public/chat-attachment.php?id=${pdfAtt.id}`, { jar: charlie.jar });
    const guestAtt = await req('GET', `/public/chat-attachment.php?id=${pdfAtt.id}`);
    check('unauthorized user (404) and guest (401) cannot download conversation attachments',
      charlieAtt.status === 404 && guestAtt.status === 401, `charlie=${charlieAtt.status} guest=${guestAtt.status}`);

    // Malicious attachment rejections
    const evilPhp = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      multipart: [
        { name: 'action', data: 'send' },
        { name: 'conversationId', data: String(convId) },
        { name: 'attachment', filename: 'shell.php.jpg', contentType: 'image/jpeg', data: '<?php system($_GET["c"]); ?>' }
      ]
    });
    const evilSvg = await req('POST', '/public/messages.php', {
      jar: alice.jar,
      multipart: [
        { name: 'action', data: 'send' },
        { name: 'conversationId', data: String(convId) },
        { name: 'attachment', filename: 'xss.svg', contentType: 'image/svg+xml', data: '<svg onload="alert(1)"></svg>' }
      ]
    });
    check('malicious double-extension PHP and SVG uploads rejected (400)', evilPhp.status === 400 && evilSvg.status === 400);

    section('9. Unauthorized conversation access, CSRF, pagination, blocking, archive & fallback sync');
    const charlieRead = await req('GET', `/public/messages.php?conversation_id=${convId}`, { jar: charlie.jar });
    const charlieSend = await req('POST', '/public/messages.php', { jar: charlie.jar, json: { action: 'send', conversationId: convId, body: 'intrusion' } });
    const charlieMark = await req('POST', '/public/messages.php', { jar: charlie.jar, json: { action: 'read', conversationId: convId } });
    const noCsrf = await req('POST', '/public/messages.php', { jar: alice.jar, omitCsrf: true, json: { action: 'send', conversationId: convId, body: 'no csrf' } });
    check('unauthorized conversation read/send/mark-read rejected (403) and missing CSRF rejected (403)',
      charlieRead.status === 403 && charlieSend.status === 403 && charlieMark.status === 403 && noCsrf.status === 403);

    // Concurrent messages + cursor pagination
    await Promise.all([1, 2, 3, 4].map(i => req('POST', '/public/messages.php', {
      jar: alice.jar,
      json: { action: 'send', conversationId: convId, body: `Concurrent msg #${i}` }
    })));
    const page1 = await req('GET', `/public/messages.php?conversation_id=${convId}&limit=3`, { jar: alice.jar });
    const page2 = await req('GET', `/public/messages.php?conversation_id=${convId}&before_id=${page1.json.oldestId}&limit=3`, { jar: alice.jar });
    const overlap = page1.json.messages.some(a => page2.json.messages.some(b => b.id === a.id));
    check('cursor pagination returns non-overlapping ordered pages with hasMore',
      page1.status === 200 && page1.json.messages.length === 3 && page1.json.hasMore === true
      && page2.status === 200 && page2.json.messages.length >= 2 && !overlap);

    // Fallback HTTP sync endpoint
    const syncRes = await req('GET', `/public/messages.php?action=sync&conversation_id=${convId}&after_id=${m1.id}`, { jar: bob.jar });
    check('fallback HTTP sync returns conversations, totalUnread, and newMessages',
      syncRes.status === 200 && Array.isArray(syncRes.json.conversations) && Array.isArray(syncRes.json.newMessages) && syncRes.json.newMessages.length > 0);

    // Archive / hide conversation for Alice leaves Bob's intact
    await req('POST', '/public/messages.php', { jar: alice.jar, json: { action: 'prefs', conversationId: convId, archived: true } });
    const archList = await req('GET', '/public/messages.php?filter=archived', { jar: alice.jar });
    check('archived conversation moves cleanly to archived filter', archList.json.conversations.some(c => c.conversationId === convId));
    await req('POST', '/public/messages.php', { jar: alice.jar, json: { action: 'prefs', conversationId: convId, archived: false } });

    // Blocking & unblocking
    const blkOn = await req('POST', '/public/messages.php', { jar: alice.jar, json: { action: 'block', userId: bob.userId, blocked: true } });
    const bobBlockedSend = await req('POST', '/public/messages.php', { jar: bob.jar, json: { action: 'send', conversationId: convId, body: 'blocked?' } });
    const blkOff = await req('POST', '/public/messages.php', { jar: alice.jar, json: { action: 'block', userId: bob.userId, blocked: false } });
    const bobUnblockedSend = await req('POST', '/public/messages.php', { jar: bob.jar, json: { action: 'send', conversationId: convId, body: 'unblocked!' } });
    check('blocking stops messages (403) and unblocking restores delivery (200)',
      blkOn.status === 200 && bobBlockedSend.status === 403 && blkOff.status === 200 && bobUnblockedSend.status === 200);

    section('10. Anti-spam rate limit enforcement (429)');
    let hit429 = false;
    let sawRetryAfter = false;
    for (let i = 0; i < 35; i++) {
      const r = await req('POST', '/public/messages.php', {
        jar: charlie.jar,
        json: { action: 'send', to: bob.userId, body: `spam probe ${i}` }
      });
      if (r.status === 429) {
        hit429 = true;
        sawRetryAfter = Boolean(r.headers.get('retry-after'));
        break;
      }
    }
    check('rate limiter throttles rapid spam with HTTP 429 + Retry-After', hit429 && sawRetryAfter);

  } finally {
    for (const s of sockets) {
      try { s.disconnect(); } catch {}
    }
  }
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
