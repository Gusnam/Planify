'use strict';
/**
 * Planify Real-Time Messaging WebSocket Server (Node.js + Socket.IO)
 *
 * Architecture & Security:
 *   - PHP + MariaDB is the authoritative source of truth for auth, persistence,
 *     authorization, rate limits, blocks, and attachments.
 *   - Browser clients authenticate strictly via short-lived HS256 JWTs issued by
 *     `GET public/chat-token.php` (never trusting browser-supplied user IDs).
 *   - Every socket joins ONLY its own authenticated room `user:<userId>` — clients
 *     cannot subscribe to arbitrary conversation rooms (blocks room injection).
 *   - PHP dispatches persisted events (`message:new`, `receipt:delivered`, `receipt:read`,
 *     `message:edited`, `message:deleted_everyone`, `message:deleted_me`, `unread:sync`,
 *     `block:updated`, `conversation:updated`, `user:banned`) to `POST /internal/event`
 *     authenticated with `X-Planify-Bridge-Secret` via constant-time comparison.
 *   - Multi-device online presence tracks active socket sets per user and marks a user
 *     offline only when ALL their sessions disconnect (after a 3s reload grace window).
 *   - Ephemeral typing indicators verify conversation membership via PHP's internal bridge,
 *     auto-expire after 4.5s, and clear immediately on disconnect.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const REPO_ROOT = path.resolve(__dirname, '..');

// -------------------- Lightweight .env Loader (mirrors config/database.php) --------------------
function loadDotEnv() {
  const envPath = path.join(REPO_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(eq + 1).trim();
    if (val.length >= 2 && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const APP_ENV = String(process.env.APP_ENV || 'development').trim().toLowerCase();
const IS_PROD = APP_ENV === 'production' || APP_ENV === 'prod';
const PORT = parseInt(process.env.CHAT_WS_PORT || '3001', 10) || 3001;
const HOST = String(process.env.CHAT_WS_HOST || '127.0.0.1').trim() || '127.0.0.1';
const PHP_INTERNAL_BASE = String(process.env.CHAT_PHP_INTERNAL_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const OFFLINE_GRACE_MS = parseInt(process.env.CHAT_OFFLINE_GRACE_MS || '3000', 10) || 3000;

function resolveSharedSecret() {
  const envSecret = String(process.env.CHAT_SHARED_SECRET || '').trim();
  if (envSecret.length >= 32) return envSecret;

  if (IS_PROD) {
    console.error('[planify-chat] FATAL: CHAT_SHARED_SECRET (>=32 chars) must be set in production.');
    process.exit(1);
  }

  const secretFile = path.join(REPO_ROOT, 'storage', '.chat_dev_secret');
  if (fs.existsSync(secretFile)) {
    const stored = fs.readFileSync(secretFile, 'utf8').trim();
    if (stored.length >= 32) return stored;
  }

  fs.mkdirSync(path.join(REPO_ROOT, 'storage'), { recursive: true });
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated + '\n', { mode: 0o600 });
  return generated;
}

const SHARED_SECRET = resolveSharedSecret();

function parseAllowedOrigins() {
  const raw = String(process.env.CHAT_ALLOWED_ORIGINS || '').trim();
  const list = raw
    ? raw.split(',').map(s => s.trim()).filter(Boolean)
    : ['http://localhost:8000', 'http://127.0.0.1:8000', 'http://localhost', 'http://127.0.0.1'];
  const appUrl = String(process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const origin = new URL(appUrl).origin;
      if (!list.includes(origin)) list.push(origin);
    } catch {}
  }
  return list;
}

const ALLOWED_ORIGINS = parseAllowedOrigins();

// -------------------- Constant-Time HS256 JWT Verification (Zero Extra Deps) --------------------
function base64UrlToBuffer(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function verifyChatJwt(token) {
  if (typeof token !== 'string') return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  if (!header || header.alg !== 'HS256') {
    return { ok: false, reason: 'invalid_alg' };
  }

  const signingInput = `${parts[0]}.${parts[1]}`;
  const expectedSig = crypto.createHmac('sha256', SHARED_SECRET).update(signingInput).digest();
  let providedSig;
  try {
    providedSig = base64UrlToBuffer(parts[2]);
  } catch {
    return { ok: false, reason: 'invalid_sig' };
  }

  if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
    return { ok: false, reason: 'bad_signature' };
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== 'planify-php' || payload.aud !== 'planify-chat-ws') {
    return { ok: false, reason: 'bad_iss_aud' };
  }
  if (typeof payload.exp !== 'number' || payload.exp <= now - 10) {
    return { ok: false, reason: 'expired' };
  }
  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    return { ok: false, reason: 'bad_sub' };
  }

  return {
    ok: true,
    userId,
    username: String(payload.username || ''),
    name: String(payload.name || ''),
    role: String(payload.role || 'Student'),
  };
}

function timingSafeSecretEqual(provided) {
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(SHARED_SECRET, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// -------------------- Internal PHP Bridge Caller --------------------
async function callPhpBridge(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${PHP_INTERNAL_BASE}/public/chat-internal.php`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Planify-Bridge-Secret': SHARED_SECRET,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: {}, error: err && err.message };
  } finally {
    clearTimeout(timer);
  }
}

// -------------------- State Maps (Multi-Session Presence & Ephemeral Typing) --------------------
const onlineSockets = new Map();     // Map<userId, Set<socketId>>
const offlineTimers = new Map();     // Map<userId, Timeout>
const userPeersCache = new Map();    // Map<userId, Set<peerId>>
const hiddenPresenceUsers = new Set(); // Set<userId> opting out of showing online status
const membershipCache = new Map();   // Map<"userId:convId", { allowed, peers, expiresAt }>
const activeTyping = new Map();      // Map<"socketId:convId", { userId, conversationId, peers, timer }>

function isUserOnlinePublic(userId) {
  if (hiddenPresenceUsers.has(userId)) return false;
  const set = onlineSockets.get(userId);
  return Boolean(set && set.size > 0);
}

async function verifyMembershipCached(userId, conversationId) {
  const key = `${userId}:${conversationId}`;
  const cached = membershipCache.get(key);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached;
  }
  const resp = await callPhpBridge({ action: 'verify_membership', userId, conversationId });
  const result = {
    allowed: Boolean(resp.ok && resp.data && resp.data.allowed),
    peers: Array.isArray(resp.data && resp.data.peers) ? resp.data.peers.map(Number).filter(n => n > 0) : [],
    expiresAt: now + 60000,
  };
  membershipCache.set(key, result);
  if (membershipCache.size > 5000) {
    // Simple bounded eviction
    const firstKey = membershipCache.keys().next().value;
    if (firstKey) membershipCache.delete(firstKey);
  }
  return result;
}

function clearTypingEntry(key, io) {
  const entry = activeTyping.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  activeTyping.delete(key);
  for (const peerId of entry.peers) {
    io.to(`user:${peerId}`).emit('typing:stop', {
      conversationId: entry.conversationId,
      userId: entry.userId,
    });
  }
}

// -------------------- HTTP Server (/health + /internal/event) --------------------
let io;

const ALLOWED_BRIDGE_EVENTS = new Set([
  'message:new',
  'message:edited',
  'message:deleted_me',
  'message:deleted_everyone',
  'receipt:delivered',
  'receipt:read',
  'unread:sync',
  'conversation:updated',
  'block:updated',
  'user:banned',
]);

const httpServer = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      onlineUsers: onlineSockets.size,
      sockets: io ? io.engine.clientsCount : 0,
    }));
    return;
  }

  if (req.method === 'POST' && req.url === '/internal/event') {
    if (!timingSafeSecretEqual(req.headers['x-planify-bridge-secret'])) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, message: 'Forbidden' }));
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > 262144) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: 'Payload too large' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid JSON' }));
        return;
      }

      const event = String(parsed.event || '');
      const targets = Array.isArray(parsed.targets) ? parsed.targets.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
      const payload = parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {};

      if (!ALLOWED_BRIDGE_EVENTS.has(event) || targets.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid event or targets' }));
        return;
      }

      // Keep peer presence caches fresh when new messages or blocks occur
      if (event === 'message:new' && payload.message) {
        const sid = Number(payload.message.senderId);
        const rid = Number(payload.message.recipientId);
        if (sid > 0 && rid > 0) {
          if (!userPeersCache.has(sid)) userPeersCache.set(sid, new Set());
          if (!userPeersCache.has(rid)) userPeersCache.set(rid, new Set());
          userPeersCache.get(sid).add(rid);
          userPeersCache.get(rid).add(sid);
        }
      }
      if (event === 'block:updated') {
        // Invalidate membership cache entries involving either party
        const u1 = Number(payload.blockerId);
        const u2 = Number(payload.blockedId);
        for (const k of Array.from(membershipCache.keys())) {
          if (k.startsWith(`${u1}:`) || k.startsWith(`${u2}:`)) {
            membershipCache.delete(k);
          }
        }
      }

      for (const uid of targets) {
        io.to(`user:${uid}`).emit(event, payload);
        if (event === 'user:banned') {
          io.in(`user:${uid}`).disconnectSockets(true);
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, deliveredRooms: targets.length }));
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, message: 'Not found' }));
});

// -------------------- Socket.IO Server --------------------
io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      // Allow same-origin/non-browser test clients (no Origin header) or explicitly allowlisted origins
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      // In local development, also permit localhost/127.0.0.1 on any port
      if (!IS_PROD && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST'],
  },
  pingInterval: 20000,
  pingTimeout: 15000,
  maxHttpBufferSize: 65536,
});

// Strict authentication middleware — rejects unauthenticated, forged, expired, or banned users
io.use(async (socket, next) => {
  const token = socket.handshake && socket.handshake.auth ? socket.handshake.auth.token : null;
  const verified = verifyChatJwt(token);
  if (!verified.ok) {
    return next(new Error('UNAUTHORIZED'));
  }

  // Verify user is still active/unbanned via PHP bridge and fetch authorized contacts
  const bridge = await callPhpBridge({ action: 'touch_presence', userId: verified.userId });
  if (bridge.status === 403 || (bridge.data && bridge.data.banned)) {
    return next(new Error('ACCOUNT_SUSPENDED'));
  }

  socket.data.userId = verified.userId;
  socket.data.username = verified.username;
  socket.data.name = verified.name;
  socket.data.role = verified.role;
  socket.data.hideOnline = Boolean(socket.handshake.auth && socket.handshake.auth.hideOnline);

  const peers = Array.isArray(bridge.data && bridge.data.peers)
    ? bridge.data.peers.map(Number).filter(n => n > 0)
    : [];
  userPeersCache.set(verified.userId, new Set(peers));

  return next();
});

io.on('connection', socket => {
  const userId = socket.data.userId;
  socket.join(`user:${userId}`);

  if (socket.data.hideOnline) {
    hiddenPresenceUsers.add(userId);
  } else {
    hiddenPresenceUsers.delete(userId);
  }

  if (offlineTimers.has(userId)) {
    clearTimeout(offlineTimers.get(userId));
    offlineTimers.delete(userId);
  }

  let sockSet = onlineSockets.get(userId);
  const wasOffline = !sockSet || sockSet.size === 0;
  if (!sockSet) {
    sockSet = new Set();
    onlineSockets.set(userId, sockSet);
  }
  sockSet.add(socket.id);

  // Send initial online snapshot of authorized peers to this socket
  const myPeers = Array.from(userPeersCache.get(userId) || []);
  const onlinePeerIds = myPeers.filter(pid => isUserOnlinePublic(pid));
  socket.emit('presence:snapshot', { onlineUserIds: onlinePeerIds });

  // Notify peers ONLY when transitioning from 0 -> 1 active session and presence isn't hidden
  if (wasOffline && !hiddenPresenceUsers.has(userId)) {
    for (const peerId of myPeers) {
      io.to(`user:${peerId}`).emit('presence:update', {
        userId,
        online: true,
        lastSeen: null,
      });
    }
  }

  // Query online status of current contacts (filtered against authorized peers)
  socket.on('presence:query', async (data, ack) => {
    const requested = Array.isArray(data && data.userIds)
      ? data.userIds.map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 100)
      : [];
    const bridge = await callPhpBridge({ action: 'user_peers', userId });
    const allowedSet = new Set(
      Array.isArray(bridge.data && bridge.data.peers) ? bridge.data.peers.map(Number) : Array.from(userPeersCache.get(userId) || [])
    );
    userPeersCache.set(userId, allowedSet);

    const onlineUserIds = (requested.length ? requested.filter(id => allowedSet.has(id)) : Array.from(allowedSet))
      .filter(id => isUserOnlinePublic(id));

    if (typeof ack === 'function') {
      ack({ ok: true, onlineUserIds });
    } else {
      socket.emit('presence:snapshot', { onlineUserIds });
    }
  });

  // Update online visibility privacy preference live across sessions
  socket.on('presence:privacy', (data, ack) => {
    const hide = Boolean(data && data.hideOnline);
    const peers = Array.from(userPeersCache.get(userId) || []);
    if (hide) {
      hiddenPresenceUsers.add(userId);
      for (const peerId of peers) {
        io.to(`user:${peerId}`).emit('presence:update', { userId, online: false, lastSeen: null });
      }
    } else {
      hiddenPresenceUsers.delete(userId);
      if (onlineSockets.has(userId) && onlineSockets.get(userId).size > 0) {
        for (const peerId of peers) {
          io.to(`user:${peerId}`).emit('presence:update', { userId, online: true, lastSeen: null });
        }
      }
    }
    if (typeof ack === 'function') ack({ ok: true, hideOnline: hide });
  });

  // Ephemeral typing indicators (verified membership, throttled, auto-expiring, cleared on disconnect)
  const lastTypingEmit = new Map(); // convId -> timestamp

  socket.on('typing:start', async (data, ack) => {
    const conversationId = Number(data && data.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      if (typeof ack === 'function') ack({ ok: false });
      return;
    }

    const now = Date.now();
    const prev = lastTypingEmit.get(conversationId) || 0;
    if (now - prev < 1200) {
      // Refresh expiry timer without spamming peers
      const existing = activeTyping.get(`${socket.id}:${conversationId}`);
      if (existing) {
        clearTimeout(existing.timer);
        existing.timer = setTimeout(() => clearTypingEntry(`${socket.id}:${conversationId}`, io), 4500);
      }
      if (typeof ack === 'function') ack({ ok: true, throttled: true });
      return;
    }
    lastTypingEmit.set(conversationId, now);

    const check = await verifyMembershipCached(userId, conversationId);
    if (!check.allowed || check.peers.length === 0) {
      if (typeof ack === 'function') ack({ ok: false, message: 'Unauthorized conversation' });
      return;
    }

    const key = `${socket.id}:${conversationId}`;
    const existing = activeTyping.get(key);
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => clearTypingEntry(key, io), 4500);
    activeTyping.set(key, { userId, conversationId, peers: check.peers, timer });

    for (const peerId of check.peers) {
      io.to(`user:${peerId}`).emit('typing:start', {
        conversationId,
        userId,
        name: socket.data.name || socket.data.username,
      });
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('typing:stop', (data, ack) => {
    const conversationId = Number(data && data.conversationId);
    if (Number.isInteger(conversationId) && conversationId > 0) {
      clearTypingEntry(`${socket.id}:${conversationId}`, io);
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('disconnect', () => {
    // Immediately clear all typing indicators belonging to this socket
    const prefix = `${socket.id}:`;
    for (const key of Array.from(activeTyping.keys())) {
      if (key.startsWith(prefix)) {
        clearTypingEntry(key, io);
      }
    }

    const set = onlineSockets.get(userId);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) {
        onlineSockets.delete(userId);
        // Grace period prevents false offline flicker during normal browser page reloads
        const timer = setTimeout(async () => {
          offlineTimers.delete(userId);
          const current = onlineSockets.get(userId);
          if (current && current.size > 0) return;

          const bridge = await callPhpBridge({ action: 'touch_presence', userId });
          const lastSeen = (bridge.data && bridge.data.lastSeen) || new Date().toISOString().slice(0, 19).replace('T', ' ');
          const peers = Array.isArray(bridge.data && bridge.data.peers)
            ? bridge.data.peers.map(Number)
            : Array.from(userPeersCache.get(userId) || []);

          if (!hiddenPresenceUsers.has(userId)) {
            for (const peerId of peers) {
              io.to(`user:${peerId}`).emit('presence:update', {
                userId,
                online: false,
                lastSeen,
              });
            }
          }
        }, OFFLINE_GRACE_MS);
        offlineTimers.set(userId, timer);
      }
    }
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log(`[planify-chat] Socket.IO server listening on http://${HOST}:${PORT} (env=${APP_ENV}, php=${PHP_INTERNAL_BASE})`);
});
