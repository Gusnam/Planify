'use strict';
/* ============================================================
   Planify Real-Time Direct Messaging Client (assets/js/chat.js)
   ------------------------------------------------------------
   Hybrid architecture:
     - Authoritative persistence, authorization, CSRF & media via public/messages.php
     - Instant real-time fan-out, typing, presence & multi-device sync via Socket.IO
       authenticated with short-lived HS256 JWT tickets from public/chat-token.php
     - Automatic adaptive HTTP polling fallback whenever WebSocket is offline
   ============================================================ */
(function initPlanifyChat() {
  const EMOJI_SETS = [
    ['😀','😂','😊','😍','🥰','😎','🤔','🙌','👏','🔥','✨','💯'],
    ['👍','👎','👋','🙏','🤝','💪','🎉','❤️','✅','⭐','📌','💡'],
    ['📚','💻','📝','📅','⏰','🎓','🚀','☕','📎','📄','🎯','🛠️']
  ];

  const PREF_NOTIF_KEY = 'planify.chat.notifMessages';
  const PREF_HIDE_ONLINE_KEY = 'planify.chat.hideOnline';

  const state = {
    booted: false,
    schemaReady: true,
    socket: null,
    wsConnected: false,
    pollTimer: null,
    conversations: [],
    filter: 'active',
    search: '',
    activeConversationId: null,
    activeConversation: null,
    messages: [],            // ordered ascending
    messageById: new Map(),
    hasMore: false,
    oldestId: null,
    newestId: null,
    loadingOlder: false,
    onlineUsers: new Set(),
    typingByConv: new Map(), // convId -> { name, timer }
    replyTo: null,           // { id, senderName, preview }
    editingMsg: null,        // { id, body }
    pendingFile: null,
    pendingFileUrl: null,
    selectedMsgId: null,
    typingSentActive: false,
    typingIdleTimer: null,
    sendingIds: new Set(),
    notifiedMsgIds: new Set(),
    userSearchTimer: null,
    convSearchTimer: null
  };

  function app() { return window.PlanifyApp || null; }
  function auth() { return app() ? app().getAuth() : { authenticated: false, user: null }; }
  function esc(s) { return app() ? app().escapeHTML(s) : String(s ?? ''); }
  function toast(msg) { if (app()) app().showToast(msg); }
  function csrf(extra) { return app() ? app().csrfHeaders(extra) : (extra || {}); }

  function notifMessagesEnabled() {
    try { return localStorage.getItem(PREF_NOTIF_KEY) !== '0'; } catch { return true; }
  }
  function hideOnlineEnabled() {
    try { return localStorage.getItem(PREF_HIDE_ONLINE_KEY) === '1'; } catch { return false; }
  }

  function makeClientMsgId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return 'c_' + window.crypto.randomUUID().replace(/-/g, '');
    }
    return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }

  function initialsFor(name) {
    return (name || '?').trim().split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '?';
  }

  function avatarMarkup(user) {
    const src = user && typeof user.avatar === 'string' && /^data:image\/(png|jpe?g);base64,/.test(user.avatar)
      ? user.avatar : '';
    if (src) {
      return `<span class="avatar has-img"><img src="${src}" alt=""></span>`;
    }
    return `<span class="avatar">${esc(initialsFor(user && (user.name || user.username)))}</span>`;
  }

  function applyHeadAvatar(el, user) {
    if (!el) return;
    const src = user && typeof user.avatar === 'string' && /^data:image\/(png|jpe?g);base64,/.test(user.avatar)
      ? user.avatar : '';
    if (src) {
      el.classList.add('has-img');
      el.innerHTML = `<img src="${src}" alt="">`;
    } else {
      el.classList.remove('has-img');
      el.textContent = initialsFor(user && (user.name || user.username));
    }
  }

  function parseDbDate(str) {
    if (!str) return null;
    const d = new Date(String(str).replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d;
  }

  function formatShortTime(str) {
    const d = parseDbDate(str);
    if (!d) return '';
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  function formatListTime(str) {
    const d = parseDbDate(str);
    if (!d) return '';
    const now = new Date();
    const diffDays = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (diffDays === 0) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return d.toLocaleDateString('en-GB', { weekday: 'short' });
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function formatDateDivider(str) {
    const d = parseDbDate(str);
    if (!d) return '';
    const now = new Date();
    const diffDays = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
  }

  function formatLastSeen(userId, lastSeen) {
    if (state.onlineUsers.has(Number(userId))) return 'Online';
    const d = parseDbDate(lastSeen);
    if (!d) return 'Offline';
    const mins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (mins < 5) return 'Recently active';
    if (mins < 60) return `Active ${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Last seen ${hrs}h ago`;
    return `Last seen ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  }

  function formatFileSize(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${Math.max(1, Math.round(b / 1024))} KB`;
    return `${(b / 1048576).toFixed(1)} MB`;
  }

  function isMessagesPageVisible() {
    const page = document.querySelector('#page-messages');
    return Boolean(page && page.classList.contains('active') && document.visibilityState === 'visible');
  }

  function isViewingConversation(conversationId) {
    return isMessagesPageVisible() && state.activeConversationId === Number(conversationId);
  }

  function setConnBadge(mode, label) {
    const el = document.querySelector('#chat-conn-status');
    const txt = document.querySelector('#chat-conn-label');
    if (el) el.dataset.state = mode;
    if (txt) txt.textContent = label;
  }

  function updateGlobalUnreadBadge(explicitTotal) {
    const total = typeof explicitTotal === 'number'
      ? explicitTotal
      : state.conversations.reduce((sum, c) => sum + (c.unread || 0), 0);
    const badge = document.querySelector('#message-count');
    if (badge) {
      badge.textContent = total > 99 ? '99+' : (total || '');
      badge.hidden = !total;
    }
  }

  // -------------------- HTTP API Helper --------------------
  async function apiGet(query) {
    const res = await fetch('messages.php' + (query || ''), { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), status: res.status, data };
  }

  async function apiPostJson(payload) {
    const res = await fetch('messages.php', {
      method: 'POST',
      credentials: 'same-origin',
      headers: csrf({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), status: res.status, data };
  }

  async function apiPostMultipart(formData) {
    const res = await fetch('messages.php', {
      method: 'POST',
      credentials: 'same-origin',
      headers: csrf(),
      body: formData
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), status: res.status, data };
  }

  // -------------------- Socket.IO Real-Time Connection + Fallback Polling --------------------
  async function connectRealtime() {
    if (!auth().authenticated) return;
    if (typeof window.io !== 'function') {
      setConnBadge('fallback', 'Sync mode');
      startFallbackPolling();
      return;
    }

    try {
      const res = await fetch('chat-token.php', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.enabled || !data.token || !data.wsUrl) {
        setConnBadge('fallback', 'Sync mode');
        startFallbackPolling();
        return;
      }

      if (state.socket) {
        state.socket.disconnect();
        state.socket = null;
      }

      setConnBadge('connecting', 'Connecting…');
      const socket = window.io(data.wsUrl, {
        auth: { token: data.token, hideOnline: hideOnlineEnabled() },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1200,
        reconnectionDelayMax: 12000,
        timeout: 8000
      });
      state.socket = socket;

      socket.on('connect', () => {
        state.wsConnected = true;
        setConnBadge('live', 'Live');
        stopFallbackPolling();
        // Sync any messages/receipts missed while disconnected & acknowledge delivery
        syncAfterReconnect();
      });

      socket.on('disconnect', () => {
        state.wsConnected = false;
        setConnBadge('reconnecting', 'Reconnecting…');
        startFallbackPolling();
      });

      socket.on('connect_error', async err => {
        state.wsConnected = false;
        setConnBadge('fallback', 'Sync mode');
        startFallbackPolling();
        if (err && (err.message === 'UNAUTHORIZED' || err.message === 'ACCOUNT_SUSPENDED')) {
          // Refresh short-lived JWT ticket for the next reconnection attempt
          try {
            const tr = await fetch('chat-token.php', { credentials: 'same-origin' });
            const td = await tr.json().catch(() => ({}));
            if (tr.ok && td.success && td.token) {
              socket.auth = { token: td.token, hideOnline: hideOnlineEnabled() };
            }
          } catch {}
        }
      });

      socket.on('presence:snapshot', payload => {
        state.onlineUsers = new Set((payload && payload.onlineUserIds || []).map(Number));
        renderConversationList();
        renderThreadHeaderStatus();
      });

      socket.on('presence:update', payload => {
        if (!payload || !payload.userId) return;
        const uid = Number(payload.userId);
        if (payload.online) {
          state.onlineUsers.add(uid);
        } else {
          state.onlineUsers.delete(uid);
          if (payload.lastSeen) {
            state.conversations.forEach(c => { if (c.userId === uid) c.lastSeen = payload.lastSeen; });
            if (state.activeConversation && state.activeConversation.userId === uid) {
              state.activeConversation.lastSeen = payload.lastSeen;
            }
          }
        }
        renderConversationList();
        renderThreadHeaderStatus();
      });

      socket.on('typing:start', payload => {
        if (!payload || !payload.conversationId) return;
        const cid = Number(payload.conversationId);
        const existing = state.typingByConv.get(cid);
        if (existing) clearTimeout(existing.timer);
        const timer = setTimeout(() => {
          state.typingByConv.delete(cid);
          renderTypingIndicator();
          renderThreadHeaderStatus();
          renderConversationList();
        }, 5200);
        state.typingByConv.set(cid, { name: payload.name || 'Typing', timer });
        renderTypingIndicator();
        renderThreadHeaderStatus();
        renderConversationList();
      });

      socket.on('typing:stop', payload => {
        if (!payload || !payload.conversationId) return;
        const cid = Number(payload.conversationId);
        const existing = state.typingByConv.get(cid);
        if (existing) clearTimeout(existing.timer);
        state.typingByConv.delete(cid);
        renderTypingIndicator();
        renderThreadHeaderStatus();
        renderConversationList();
      });

      socket.on('message:new', handleIncomingMessageEvent);
      socket.on('receipt:delivered', payload => applyReceiptUpdate(payload, 'delivered'));
      socket.on('receipt:read', payload => applyReceiptUpdate(payload, 'read'));

      socket.on('unread:sync', payload => {
        if (!payload) return;
        const cid = Number(payload.conversationId);
        const conv = state.conversations.find(c => c.conversationId === cid);
        if (conv && typeof payload.unread === 'number') conv.unread = payload.unread;
        renderConversationList();
        updateGlobalUnreadBadge(typeof payload.totalUnread === 'number' ? payload.totalUnread : undefined);
      });

      socket.on('message:edited', payload => {
        if (!payload || !payload.messageId) return;
        const msg = state.messageById.get(Number(payload.messageId));
        if (msg) {
          msg.body = payload.body;
          msg.editedAt = payload.editedAt;
          renderMessages();
        }
        refreshConversationsSilent();
      });

      socket.on('message:deleted_everyone', payload => {
        if (!payload || !payload.messageId) return;
        const msg = state.messageById.get(Number(payload.messageId));
        if (msg) {
          msg.deletedForEveryone = true;
          msg.type = 'deleted';
          msg.body = '';
          msg.attachments = [];
          renderMessages();
        }
        refreshConversationsSilent();
      });

      socket.on('message:deleted_me', payload => {
        if (!payload || !payload.messageId) return;
        removeLocalMessage(Number(payload.messageId));
        updateGlobalUnreadBadge(typeof payload.totalUnread === 'number' ? payload.totalUnread : undefined);
        refreshConversationsSilent();
      });

      socket.on('block:updated', () => {
        refreshConversationsSilent();
        if (state.activeConversationId) {
          openConversation(state.activeConversationId, { preserveScroll: true, skipMarkRead: true });
        }
      });

      socket.on('conversation:updated', payload => {
        refreshConversationsSilent();
        if (payload && typeof payload.totalUnread === 'number') {
          updateGlobalUnreadBadge(payload.totalUnread);
        }
      });

      socket.on('user:banned', payload => {
        toast((payload && payload.reason) ? `Account suspended: ${payload.reason}` : 'Your account has been suspended.');
        setTimeout(() => { location.href = 'login.php'; }, 1500);
      });
    } catch (err) {
      setConnBadge('fallback', 'Sync mode');
      startFallbackPolling();
    }
  }

  function startFallbackPolling() {
    if (state.pollTimer) return;
    const tick = async () => {
      state.pollTimer = null;
      if (!auth().authenticated || state.wsConnected) return;
      if (document.visibilityState === 'visible') {
        await runFallbackSync();
      }
      const delay = isMessagesPageVisible() ? 4000 : 15000;
      state.pollTimer = setTimeout(tick, delay);
    };
    state.pollTimer = setTimeout(tick, isMessagesPageVisible() ? 3500 : 12000);
  }

  function stopFallbackPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function runFallbackSync() {
    const cid = state.activeConversationId || 0;
    const afterId = state.newestId || 0;
    const q = `?action=sync&filter=${encodeURIComponent(state.filter)}${cid ? `&conversation_id=${cid}&after_id=${afterId}` : ''}`;
    try {
      const { ok, data } = await apiGet(q);
      if (!ok) return;
      if (!state.search) {
        state.conversations = data.conversations || [];
        renderConversationList();
      }
      updateGlobalUnreadBadge(data.totalUnread);
      if (typeof data.mentions === 'number' && app() && typeof app().renderMentionBar === 'function') {
        app().renderMentionBar(data.mentions);
      }
      if (cid && Array.isArray(data.newMessages) && data.newMessages.length) {
        let addedIncoming = false;
        const wasNearBottom = isNearBottom();
        data.newMessages.forEach(m => {
          if (upsertMessage(m) && !m.mine) addedIncoming = true;
        });
        renderMessages();
        if (wasNearBottom) scrollToBottom();
        if (addedIncoming && isViewingConversation(cid)) {
          markConversationRead(cid);
        }
      }
    } catch {}
  }

  async function syncAfterReconnect() {
    await refreshConversationsSilent();
    // Bulk acknowledge delivery for messages that arrived while this user was offline
    await apiPostJson({ action: 'deliver' }).catch(() => {});
    if (state.activeConversationId) {
      await openConversation(state.activeConversationId, { preserveScroll: false });
    }
    if (state.socket && state.wsConnected) {
      state.socket.emit('presence:query', { userIds: state.conversations.map(c => c.userId) });
    }
  }

  // -------------------- Real-Time Event Application --------------------
  function handleIncomingMessageEvent(payload) {
    if (!payload || !payload.message) return;
    const msg = payload.message;
    const cid = Number(payload.conversationId || msg.conversationId);

    // Clear typing indicator immediately when a message arrives
    const tEntry = state.typingByConv.get(cid);
    if (tEntry) {
      clearTimeout(tEntry.timer);
      state.typingByConv.delete(cid);
    }

    // Acknowledge real delivery ONLY when an authenticated recipient device actually receives it
    if (!msg.mine && msg.id) {
      apiPostJson({ action: 'deliver', messageIds: [msg.id] }).catch(() => {});
    }

    const viewing = isViewingConversation(cid);
    if (state.activeConversationId === cid) {
      const nearBottom = isNearBottom();
      const inserted = upsertMessage(msg);
      renderMessages();
      renderTypingIndicator();
      renderThreadHeaderStatus();
      if (inserted && (nearBottom || msg.mine)) {
        scrollToBottom();
      } else if (inserted && !msg.mine) {
        const jump = document.querySelector('#chat-jump-bottom');
        if (jump) jump.hidden = false;
      }
      if (viewing && !msg.mine) {
        markConversationRead(cid, msg.id);
      }
    }

    // Update or insert conversation row in left sidebar immediately
    let conv = state.conversations.find(c => c.conversationId === cid);
    const previewText = msg.deletedForEveryone
      ? 'This message was deleted'
      : (msg.body ? msg.body.slice(0, 120) : (msg.type === 'image' ? 'Photo' : 'Attachment'));

    if (conv) {
      conv.lastMessage = previewText;
      conv.lastMessageType = msg.type;
      conv.lastAt = msg.at;
      conv.lastFromMe = Boolean(msg.mine);
      conv.lastStatus = msg.mine ? msg.status : null;
      if (!msg.mine && !viewing) {
        conv.unread = (conv.unread || 0) + 1;
      }
      // Move to top
      state.conversations = [conv, ...state.conversations.filter(c => c.conversationId !== cid)];
      renderConversationList();
    } else {
      refreshConversationsSilent();
    }

    if (!msg.mine) {
      if (viewing) {
        updateGlobalUnreadBadge();
      } else {
        updateGlobalUnreadBadge(typeof payload.totalUnread === 'number' ? payload.totalUnread : undefined);
        if (typeof payload.mentions === 'number' && app() && typeof app().renderMentionBar === 'function') {
          app().renderMentionBar(payload.mentions);
        }
        triggerIncomingNotification(payload, previewText);
      }
    }
  }

  function triggerIncomingNotification(payload, previewText) {
    const msg = payload.message;
    if (!msg || !msg.id || state.notifiedMsgIds.has(msg.id)) return;
    state.notifiedMsgIds.add(msg.id);
    if (state.notifiedMsgIds.size > 200) {
      const first = state.notifiedMsgIds.values().next().value;
      if (first) state.notifiedMsgIds.delete(first);
    }

    if (payload.muted || !notifMessagesEnabled()) return;

    const senderName = (payload.sender && (payload.sender.name || payload.sender.username)) || 'New message';
    const snippet = previewText.length > 90 ? previewText.slice(0, 87) + '…' : previewText;

    if (app()) {
      app().pushChatNotification(`Message from ${senderName}`, snippet);
    }
    if (document.visibilityState === 'visible') {
      toast(`${senderName}: ${snippet}`);
    } else if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(`Planify — ${senderName}`, {
          body: snippet,
          tag: `planify-conv-${payload.conversationId}`
        });
        n.onclick = () => {
          window.focus();
          if (app()) app().navigateToMessages();
          openConversation(Number(payload.conversationId));
          n.close();
        };
      } catch {}
    }
  }

  function applyReceiptUpdate(payload, level) {
    if (!payload || !Array.isArray(payload.messageIds)) return;
    const ids = new Set(payload.messageIds.map(Number));
    let changed = false;
    state.messages.forEach(m => {
      if (!ids.has(Number(m.id))) return;
      if (level === 'read') {
        m.status = 'read';
        m.readAt = payload.readAt || m.readAt;
        m.deliveredAt = m.deliveredAt || payload.readAt;
        changed = true;
      } else if (level === 'delivered' && m.status !== 'read') {
        m.status = 'delivered';
        m.deliveredAt = payload.deliveredAt || m.deliveredAt;
        changed = true;
      }
    });
    if (changed) renderMessages();

    const cid = Number(payload.conversationId);
    const conv = state.conversations.find(c => c.conversationId === cid);
    if (conv && conv.lastFromMe) {
      if (level === 'read') conv.lastStatus = 'read';
      else if (level === 'delivered' && conv.lastStatus !== 'read') conv.lastStatus = 'delivered';
      renderConversationList();
    }
  }

  // -------------------- Message Array Deduplication Helpers --------------------
  function upsertMessage(msg) {
    if (!msg) return false;
    const id = Number(msg.id);
    if (id > 0 && state.messageById.has(id)) {
      const existing = state.messageById.get(id);
      Object.assign(existing, msg);
      return false;
    }

    // Reconcile optimistic local bubble by clientMsgId
    if (msg.clientMsgId) {
      const idx = state.messages.findIndex(m => m.clientMsgId && m.clientMsgId === msg.clientMsgId);
      if (idx !== -1) {
        const merged = Object.assign({}, state.messages[idx], msg, { _optimistic: false, _failed: false });
        state.messages[idx] = merged;
        if (id > 0) state.messageById.set(id, merged);
        if (id > 0) state.newestId = Math.max(state.newestId || 0, id);
        return false;
      }
    }

    state.messages.push(msg);
    if (id > 0) {
      state.messageById.set(id, msg);
      state.newestId = Math.max(state.newestId || 0, id);
      if (!state.oldestId || id < state.oldestId) state.oldestId = id;
    }
    state.messages.sort((a, b) => {
      const ai = Number(a.id) || Number.MAX_SAFE_INTEGER;
      const bi = Number(b.id) || Number.MAX_SAFE_INTEGER;
      return ai - bi;
    });
    return true;
  }

  function removeLocalMessage(messageId) {
    state.messages = state.messages.filter(m => Number(m.id) !== messageId);
    state.messageById.delete(messageId);
    renderMessages();
  }

  // -------------------- Loading Conversations & Threads --------------------
  async function refreshConversationsSilent() {
    if (!auth().authenticated) return;
    const q = `?filter=${encodeURIComponent(state.filter)}${state.search ? '&q=' + encodeURIComponent(state.search) : ''}`;
    const { ok, status, data } = await apiGet(q);
    if (status === 503 && data && data.schemaReady === false) {
      state.schemaReady = false;
      const list = document.querySelector('#chat-list');
      if (list) list.innerHTML = `<div class="chat-list-empty">${esc(data.message || 'Chat database migration pending.')}</div>`;
      return;
    }
    if (!ok) return;
    state.schemaReady = true;
    state.conversations = data.conversations || [];
    renderConversationList();
    updateGlobalUnreadBadge(data.totalUnread);
    if (typeof data.mentions === 'number' && app() && typeof app().renderMentionBar === 'function') {
      app().renderMentionBar(data.mentions);
    }
  }

  async function openConversation(conversationId, opts = {}) {
    const cid = Number(conversationId);
    if (!cid) return;

    state.activeConversationId = cid;
    clearReplyOrEdit();
    clearPendingAttachment();
    closeChatMenu();
    closeEmojiPopover();
    closeMentionMenu();

    const layout = document.querySelector('#chat-layout');
    if (layout) layout.classList.add('chat-open');
    document.querySelector('#page-messages')?.classList.add('chat-thread-open');

    const empty = document.querySelector('#chat-empty');
    const head = document.querySelector('#chat-head');
    const body = document.querySelector('#chat-body');
    const wrap = document.querySelector('#chat-compose-wrap');
    if (empty) empty.hidden = true;
    if (head) head.hidden = false;
    if (body) body.hidden = false;
    if (wrap) wrap.hidden = false;

    const { ok, data } = await apiGet(`?conversation_id=${cid}&limit=40`);
    if (!ok) {
      toast((data && data.message) || 'Could not load conversation');
      return;
    }

    state.activeConversation = data.conversation;
    state.messages = [];
    state.messageById = new Map();
    (data.messages || []).forEach(m => upsertMessage(m));
    state.hasMore = Boolean(data.hasMore);
    state.oldestId = data.oldestId || null;
    state.newestId = data.newestId || null;

    renderThreadHeader();
    renderConversationList();
    renderMessages();
    renderTypingIndicator();

    if (!opts.preserveScroll) {
      scrollToBottom();
    }

    // Acknowledge delivery & mark read explicitly when viewing
    if (!opts.skipMarkRead && document.visibilityState === 'visible') {
      await markConversationRead(cid, state.newestId);
    }

    const input = document.querySelector('#chat-input');
    if (input && window.innerWidth > 900 && !state.activeConversation.blockedByMe && !state.activeConversation.blockedByThem) {
      input.focus();
    }
  }

  async function loadOlderMessages() {
    if (!state.activeConversationId || !state.hasMore || state.loadingOlder || !state.oldestId) return;
    state.loadingOlder = true;
    const btn = document.querySelector('#chat-load-older');
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }

    const scroller = document.querySelector('#chat-body');
    const prevHeight = scroller ? scroller.scrollHeight : 0;

    try {
      const { ok, data } = await apiGet(`?conversation_id=${state.activeConversationId}&before_id=${state.oldestId}&limit=40`);
      if (ok && Array.isArray(data.messages)) {
        data.messages.forEach(m => upsertMessage(m));
        state.hasMore = Boolean(data.hasMore);
        if (data.oldestId) state.oldestId = data.oldestId;
        renderMessages();
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight - prevHeight;
        }
      }
    } finally {
      state.loadingOlder = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Load older messages'; }
    }
  }

  async function markConversationRead(conversationId, upToMessageId) {
    const cid = Number(conversationId);
    if (!cid) return;
    const payload = { action: 'read', conversationId: cid };
    if (upToMessageId) payload.upToMessageId = Number(upToMessageId);
    const { ok, data } = await apiPostJson(payload);
    if (ok) {
      const conv = state.conversations.find(c => c.conversationId === cid);
      if (conv) conv.unread = 0;
      renderConversationList();
      updateGlobalUnreadBadge(typeof data.totalUnread === 'number' ? data.totalUnread : undefined);
      if (typeof data.mentions === 'number' && app() && typeof app().renderMentionBar === 'function') {
        app().renderMentionBar(data.mentions);
      }
    }
  }

  async function startWithUser(targetUserId, context = {}) {
    if (!auth().authenticated) {
      toast('Sign in to send messages');
      return;
    }
    const uid = Number(targetUserId);
    if (!uid) return;

    if (!state.booted) {
      await boot();
    }
    if (app()) app().navigateToMessages();
    const { ok, data } = await apiPostJson({
      action: 'start',
      to: uid,
      bookingId: context.bookingId || null,
      serviceId: context.serviceId || null
    });
    if (!ok) {
      toast((data && data.message) || 'Could not start conversation');
      return;
    }
    if (state.filter === 'archived') {
      state.filter = 'active';
      syncFilterTabs();
    }
    await refreshConversationsSilent();
    await openConversation(data.conversationId);
  }

  // -------------------- Rendering: Sidebar, Header, Messages --------------------
  function renderStatusTicks(status) {
    if (status === 'sending') return '<span class="chat-tick sending" title="Sending">•</span>';
    if (status === 'failed') return '<span class="chat-tick failed" title="Failed to send">!</span>';
    if (status === 'read') return '<span class="chat-tick read" title="Read"><svg class="ico" aria-hidden="true"><use href="#i-check-double"/></svg></span>';
    if (status === 'delivered') return '<span class="chat-tick delivered" title="Delivered"><svg class="ico" aria-hidden="true"><use href="#i-check-double"/></svg></span>';
    return '<span class="chat-tick sent" title="Sent"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span>';
  }

  function renderConversationList() {
    const list = document.querySelector('#chat-list');
    if (!list) return;
    if (!state.conversations.length) {
      list.innerHTML = `<div class="chat-list-empty">${
        state.search ? 'No matching conversations.' : (state.filter === 'archived' ? 'No archived conversations.' : 'No conversations yet.')
      }</div>`;
      return;
    }

    list.innerHTML = state.conversations.map(c => {
      const isOnline = state.onlineUsers.has(Number(c.userId));
      const isTyping = state.typingByConv.has(Number(c.conversationId));
      const active = state.activeConversationId === Number(c.conversationId);
      const preview = isTyping
        ? '<span class="cc-typing">Typing…</span>'
        : `${c.lastFromMe ? `${renderStatusTicks(c.lastStatus || 'sent')} ` : ''}${esc(c.lastMessage || 'Start chatting…')}`;

      return `<button type="button" class="chat-contact ${active ? 'active' : ''} ${c.unread ? 'has-unread' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" data-conv-id="${c.conversationId}">
        <span class="cc-avatar-wrap">
          ${avatarMarkup(c)}
          ${isOnline ? '<span class="chat-online-dot" aria-label="Online"></span>' : ''}
        </span>
        <span class="cc-body">
          <span class="cc-top">
            <span class="cc-name">${esc(c.name || c.username)}${c.verified ? ' <span class="cc-verified" title="Recommended">✓</span>' : ''}</span>
            <span class="cc-time">${esc(formatListTime(c.lastAt))}</span>
          </span>
          <span class="cc-bottom">
            <span class="cc-last">${preview}</span>
            <span class="cc-badges">
              ${c.muted ? '<svg class="ico cc-muted-ico" aria-label="Muted"><use href="#i-bell-off"/></svg>' : ''}
              ${c.unread ? `<span class="cc-unread">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
            </span>
          </span>
        </span>
      </button>`;
    }).join('');
  }

  function renderThreadHeader() {
    const c = state.activeConversation;
    if (!c) return;
    applyHeadAvatar(document.querySelector('#chat-avatar'), c);
    const nameEl = document.querySelector('#chat-name');
    if (nameEl) {
      nameEl.innerHTML = `${esc(c.name || c.username)}${c.verified ? ' <span class="cc-verified" title="Recommended">✓</span>' : ''}`;
    }
    renderThreadHeaderStatus();

    const muteLbl = document.querySelector('#chat-menu-mute-label');
    const archLbl = document.querySelector('#chat-menu-archive-label');
    const blkLbl = document.querySelector('#chat-menu-block-label');
    if (muteLbl) muteLbl.textContent = c.muted ? 'Unmute notifications' : 'Mute notifications';
    if (archLbl) archLbl.textContent = c.archived ? 'Unarchive conversation' : 'Archive conversation';
    if (blkLbl) blkLbl.textContent = c.blockedByMe ? 'Unblock user' : 'Block user';

    // Authorized booking context bar
    const ctxBar = document.querySelector('#chat-context-bar');
    if (ctxBar) {
      if (c.booking) {
        const dt = formatListTime(c.booking.when) + ' · ' + formatShortTime(c.booking.when);
        ctxBar.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg><span><strong>Booking:</strong> ${esc(c.booking.title)} (${esc(c.booking.status)}) · ${esc(dt)}</span>`;
        ctxBar.hidden = false;
      } else if (c.serviceTitle) {
        ctxBar.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-badge"/></svg><span><strong>Offer inquiry:</strong> ${esc(c.serviceTitle)}</span>`;
        ctxBar.hidden = false;
      } else {
        ctxBar.hidden = true;
      }
    }

    // Blocked / suspended state banner
    const blockedBar = document.querySelector('#chat-blocked-bar');
    const compose = document.querySelector('#chat-compose');
    if (blockedBar && compose) {
      if (c.banned) {
        blockedBar.textContent = 'This account is suspended and cannot receive messages.';
        blockedBar.hidden = false;
        compose.classList.add('is-disabled');
      } else if (c.blockedByMe) {
        blockedBar.innerHTML = 'You blocked this user. <button type="button" class="text-button" data-chat-action="block">Unblock</button>';
        blockedBar.hidden = false;
        compose.classList.add('is-disabled');
      } else if (c.blockedByThem) {
        blockedBar.textContent = 'You cannot send messages to this user right now.';
        blockedBar.hidden = false;
        compose.classList.add('is-disabled');
      } else {
        blockedBar.hidden = true;
        compose.classList.remove('is-disabled');
      }
    }
  }

  function renderThreadHeaderStatus() {
    const c = state.activeConversation;
    const statusEl = document.querySelector('#chat-status');
    const dotEl = document.querySelector('#chat-head-online');
    if (!c || !statusEl) return;

    const isOnline = state.onlineUsers.has(Number(c.userId));
    if (dotEl) dotEl.hidden = !isOnline;

    if (state.typingByConv.has(Number(c.conversationId))) {
      statusEl.textContent = 'Typing…';
      statusEl.classList.add('is-typing');
    } else {
      statusEl.classList.remove('is-typing');
      statusEl.textContent = `${formatLastSeen(c.userId, c.lastSeen)} · @${c.username}`;
    }
  }

  function renderTypingIndicator() {
    const row = document.querySelector('#chat-typing-row');
    const text = document.querySelector('#chat-typing-text');
    if (!row) return;
    const active = state.activeConversationId && state.typingByConv.get(state.activeConversationId);
    if (!active) {
      row.hidden = true;
      return;
    }
    if (text) text.textContent = `${active.name} is typing…`;
    row.hidden = false;
    if (isNearBottom()) scrollToBottom();
  }

  function renderAttachmentMarkup(att) {
    if (att.kind === 'image') {
      return `<button type="button" class="chat-att-image-btn" data-lightbox-src="${esc(att.url)}" data-lightbox-dl="${esc(att.downloadUrl)}" data-lightbox-name="${esc(att.filename)}">
        <img src="${esc(att.url)}" alt="${esc(att.filename)}" loading="lazy">
      </button>`;
    }
    return `<a class="chat-att-file" href="${esc(att.downloadUrl)}" download="${esc(att.filename)}">
      <span class="chat-att-file-icon"><svg class="ico" aria-hidden="true"><use href="#i-file"/></svg></span>
      <span class="chat-att-file-info">
        <strong>${esc(att.filename)}</strong>
        <small>${esc(formatFileSize(att.size))}</small>
      </span>
      <svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>
    </a>`;
  }

  function renderMessages() {
    const container = document.querySelector('#chat-messages');
    const olderWrap = document.querySelector('#chat-load-older-wrap');
    if (!container) return;
    if (olderWrap) olderWrap.hidden = !state.hasMore;

    if (!state.messages.length) {
      container.innerHTML = '<div class="chat-empty-inline"><p>No messages yet — say hello 👋</p></div>';
      return;
    }

    let lastDay = '';
    const html = [];

    for (const m of state.messages) {
      const dayKey = m.at ? String(m.at).slice(0, 10) : '';
      if (dayKey && dayKey !== lastDay) {
        lastDay = dayKey;
        html.push(`<div class="chat-day-sep"><span>${esc(formatDateDivider(m.at))}</span></div>`);
      }

      const idAttr = m.id ? `data-msg-id="${m.id}"` : `data-client-id="${esc(m.clientMsgId || '')}"`;
      const selected = state.selectedMsgId && Number(m.id) === state.selectedMsgId;
      const status = m._failed ? 'failed' : (m._optimistic ? 'sending' : (m.status || 'sent'));

      let replyHtml = '';
      if (m.replyTo && !m.deletedForEveryone) {
        replyHtml = `<div class="chat-quote" data-jump-msg="${m.replyTo.id}">
          <strong>${esc(m.replyTo.mine ? 'You' : m.replyTo.senderName)}</strong>
          <span>${esc(m.replyTo.preview)}</span>
        </div>`;
      }

      let attHtml = '';
      if (!m.deletedForEveryone && Array.isArray(m.attachments) && m.attachments.length) {
        attHtml = `<div class="chat-attachments">${m.attachments.map(renderAttachmentMarkup).join('')}</div>`;
      }

      const bodyHtml = m.deletedForEveryone
        ? '<p class="chat-deleted-text">This message was deleted</p>'
        : (m.body ? `<p class="chat-msg-text">${esc(m.body)}</p>` : '');

      const actionsHtml = (!m._optimistic && !m._failed && m.id) ? `<div class="chat-msg-actions" role="toolbar" aria-label="Message actions">
        ${!m.deletedForEveryone ? `<button type="button" data-msg-reply="${m.id}" title="Reply" aria-label="Reply"><svg class="ico" aria-hidden="true"><use href="#i-reply"/></svg></button>` : ''}
        ${!m.deletedForEveryone && m.body ? `<button type="button" data-msg-copy="${m.id}" title="Copy" aria-label="Copy"><svg class="ico" aria-hidden="true"><use href="#i-copy"/></svg></button>` : ''}
        ${m.canEdit ? `<button type="button" data-msg-edit="${m.id}" title="Edit" aria-label="Edit"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg></button>` : ''}
        <button type="button" data-msg-del-me="${m.id}" title="Delete for me" aria-label="Delete for me"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg></button>
        ${m.mine && !m.deletedForEveryone ? `<button type="button" class="danger" data-msg-del-all="${m.id}" title="Delete for everyone" aria-label="Delete for everyone"><svg class="ico" aria-hidden="true"><use href="#i-ban"/></svg></button>` : ''}
      </div>` : '';

      const retryHtml = m._failed
        ? `<button type="button" class="chat-retry-btn" data-retry-client="${esc(m.clientMsgId || '')}">Failed · Retry</button>`
        : '';

      html.push(`<div class="chat-msg-row ${m.mine ? 'mine' : 'theirs'} ${selected ? 'selected' : ''}" ${idAttr}>
        <div class="chat-msg ${m.mine ? 'mine' : ''} ${m.deletedForEveryone ? 'is-deleted' : ''} ${m._failed ? 'is-failed' : ''}">
          ${replyHtml}
          ${attHtml}
          ${bodyHtml}
          <span class="chat-msg-meta">
            ${m.editedAt && !m.deletedForEveryone ? '<span class="chat-edited-tag">edited</span>' : ''}
            <span class="chat-msg-time">${esc(formatShortTime(m.at))}</span>
            ${m.mine ? renderStatusTicks(status) : ''}
          </span>
          ${retryHtml}
        </div>
        ${actionsHtml}
      </div>`);
    }

    container.innerHTML = html.join('');
  }

  function isNearBottom() {
    const el = document.querySelector('#chat-body');
    if (!el) return true;
    return (el.scrollHeight - el.scrollTop - el.clientHeight) < 90;
  }

  function scrollToBottom() {
    const el = document.querySelector('#chat-body');
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    const jump = document.querySelector('#chat-jump-bottom');
    if (jump) jump.hidden = true;
  }

  // -------------------- Sending, Editing, Deleting, Replying, Attachments --------------------
  function clearReplyOrEdit() {
    state.replyTo = null;
    state.editingMsg = null;
    const bar = document.querySelector('#chat-reply-bar');
    if (bar) bar.hidden = true;
  }

  function clearPendingAttachment() {
    state.pendingFile = null;
    if (state.pendingFileUrl) {
      URL.revokeObjectURL(state.pendingFileUrl);
      state.pendingFileUrl = null;
    }
    const prev = document.querySelector('#chat-attach-preview');
    const thumb = document.querySelector('#chat-attach-thumb');
    const fileInput = document.querySelector('#chat-file-input');
    if (prev) prev.hidden = true;
    if (thumb) { thumb.hidden = true; thumb.removeAttribute('src'); }
    if (fileInput) fileInput.value = '';
  }

  async function submitComposer(retryMsg = null) {
    const c = state.activeConversation;
    const input = document.querySelector('#chat-input');
    if (!c || !state.activeConversationId) return;
    if (c.banned || c.blockedByMe || c.blockedByThem) {
      toast('Cannot send messages in this conversation');
      return;
    }

    // Handle inline edit mode
    if (!retryMsg && state.editingMsg) {
      const newBody = (input ? input.value : '').trim();
      if (!newBody) { toast('Message cannot be empty'); return; }
      const mid = state.editingMsg.id;
      clearReplyOrEdit();
      if (input) input.value = '';
      const { ok, data } = await apiPostJson({ action: 'edit', messageId: mid, body: newBody });
      if (!ok) {
        toast((data && data.message) || 'Could not edit message');
        return;
      }
      const m = state.messageById.get(mid);
      if (m) { m.body = data.body; m.editedAt = data.editedAt; renderMessages(); }
      return;
    }

    const body = retryMsg ? retryMsg.body : (input ? input.value.trim() : '');
    const file = retryMsg ? (retryMsg._file || null) : state.pendingFile;
    const replyTo = retryMsg ? retryMsg.replyTo : state.replyTo;
    const clientMsgId = retryMsg ? retryMsg.clientMsgId : makeClientMsgId();

    if (!body && !file) return;
    if (state.sendingIds.has(clientMsgId)) return;
    state.sendingIds.add(clientMsgId);

    emitTypingStop();
    closeMentionMenu();

    if (!retryMsg) {
      if (input) {
        input.value = '';
        queueMicrotask(() => { if (input.value === '\n') input.value = ''; });
      }
      const optimistic = {
        id: 0,
        conversationId: state.activeConversationId,
        senderId: auth().user ? auth().user.id : 0,
        recipientId: c.userId,
        mine: true,
        type: file ? (file.type && file.type.startsWith('image/') ? 'image' : 'file') : 'text',
        body,
        at: new Date().toISOString().slice(0, 19).replace('T', ' '),
        status: 'sending',
        clientMsgId,
        replyTo,
        attachments: [],
        _optimistic: true,
        _failed: false,
        _file: file
      };
      upsertMessage(optimistic);
      clearReplyOrEdit();
      clearPendingAttachment();
      renderMessages();
      scrollToBottom();
    } else {
      retryMsg._failed = false;
      retryMsg._optimistic = true;
      renderMessages();
    }

    try {
      let res;
      if (file) {
        const fd = new FormData();
        fd.append('action', 'send');
        fd.append('conversationId', String(state.activeConversationId));
        fd.append('body', body);
        fd.append('clientMsgId', clientMsgId);
        if (replyTo && replyTo.id) fd.append('replyToId', String(replyTo.id));
        fd.append('attachment', file);
        res = await apiPostMultipart(fd);
      } else {
        res = await apiPostJson({
          action: 'send',
          conversationId: state.activeConversationId,
          body,
          clientMsgId,
          replyToId: (replyTo && replyTo.id) ? replyTo.id : null
        });
      }

      if (!res.ok || !res.data || !res.data.message) {
        const idx = state.messages.findIndex(m => m.clientMsgId === clientMsgId);
        if (idx !== -1) {
          state.messages[idx]._failed = true;
          state.messages[idx]._optimistic = false;
        }
        renderMessages();
        toast((res.data && res.data.message) || 'Message failed to send');
        return;
      }

      upsertMessage(res.data.message);
      renderMessages();
      scrollToBottom();
      refreshConversationsSilent();
    } catch (err) {
      const idx = state.messages.findIndex(m => m.clientMsgId === clientMsgId);
      if (idx !== -1) {
        state.messages[idx]._failed = true;
        state.messages[idx]._optimistic = false;
      }
      renderMessages();
      toast('Network error — click Retry on your message');
    } finally {
      state.sendingIds.delete(clientMsgId);
    }
  }

  // -------------------- Typing Emit Helpers --------------------
  function emitTypingStart() {
    if (!state.socket || !state.wsConnected || !state.activeConversationId) return;
    const c = state.activeConversation;
    if (!c || c.banned || c.blockedByMe || c.blockedByThem) return;

    state.typingSentActive = true;
    state.socket.emit('typing:start', { conversationId: state.activeConversationId });
    if (state.typingIdleTimer) clearTimeout(state.typingIdleTimer);
    state.typingIdleTimer = setTimeout(() => emitTypingStop(), 2400);
  }

  function emitTypingStop() {
    if (state.typingIdleTimer) {
      clearTimeout(state.typingIdleTimer);
      state.typingIdleTimer = null;
    }
    if (state.typingSentActive && state.socket && state.wsConnected && state.activeConversationId) {
      state.socket.emit('typing:stop', { conversationId: state.activeConversationId });
    }
    state.typingSentActive = false;
  }

  // -------------------- Menus, Emoji Picker, Modals, Preferences --------------------
  function closeChatMenu() {
    const menu = document.querySelector('#chat-menu');
    const btn = document.querySelector('#chat-menu-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function closeEmojiPopover() {
    const pop = document.querySelector('#chat-emoji-popover');
    const btn = document.querySelector('#chat-emoji-btn');
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function closeMentionMenu() {
    const menu = document.querySelector('#mention-menu');
    if (menu) menu.hidden = true;
  }

  function syncFilterTabs() {
    document.querySelectorAll('#chat-filter-tabs [data-chat-filter]').forEach(b => {
      const on = b.dataset.chatFilter === state.filter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  async function openNewChatModal() {
    const input = document.querySelector('#chat-user-search');
    if (input) input.value = '';
    if (app()) app().openModal('#chat-new-modal');
    await searchUsersForNewChat('');
    if (input) setTimeout(() => input.focus(), 40);
  }

  async function searchUsersForNewChat(query) {
    const box = document.querySelector('#chat-user-results');
    if (!box) return;
    const { ok, data } = await apiGet(`?action=users&q=${encodeURIComponent(query || '')}`);
    if (!ok) {
      box.innerHTML = '<p class="chat-list-empty">Could not search users right now.</p>';
      return;
    }
    const users = data.users || [];
    if (!users.length) {
      box.innerHTML = '<p class="chat-list-empty">No matching users found.</p>';
      return;
    }
    box.innerHTML = users.map(u => `<button type="button" class="chat-user-pick" data-pick-user="${u.id}">
      ${avatarMarkup(u)}
      <span class="chat-user-pick-info">
        <strong>${esc(u.name)}${u.verified ? ' <span class="cc-verified">✓</span>' : ''}</strong>
        <small>@${esc(u.username)} · ${esc(u.role)}</small>
      </span>
    </button>`).join('');
  }

  function initEmojiPicker() {
    const pop = document.querySelector('#chat-emoji-popover');
    if (!pop) return;
    pop.innerHTML = EMOJI_SETS.map(row => `<div class="chat-emoji-row">${
      row.map(em => `<button type="button" class="chat-emoji-btn" data-emoji="${em}">${em}</button>`).join('')
    }</div>`).join('');
  }

  function initSettingsControls() {
    const notifToggle = document.querySelector('#notif-messages-toggle');
    if (notifToggle) {
      notifToggle.checked = notifMessagesEnabled();
      notifToggle.addEventListener('change', () => {
        try { localStorage.setItem(PREF_NOTIF_KEY, notifToggle.checked ? '1' : '0'); } catch {}
        toast(notifToggle.checked ? 'Direct message notifications enabled' : 'Direct message notifications muted');
      });
    }

    const hideToggle = document.querySelector('#chat-hide-online-toggle');
    if (hideToggle) {
      hideToggle.checked = hideOnlineEnabled();
      hideToggle.addEventListener('change', () => {
        try { localStorage.setItem(PREF_HIDE_ONLINE_KEY, hideToggle.checked ? '1' : '0'); } catch {}
        if (state.socket && state.wsConnected) {
          state.socket.emit('presence:privacy', { hideOnline: hideToggle.checked });
        }
        toast(hideToggle.checked ? 'Your online status is now hidden' : 'Your online status is now visible');
      });
    }

    const browserNotifBtn = document.querySelector('#enable-browser-notifs');
    if (browserNotifBtn) {
      const syncNotifBtn = () => {
        if (!('Notification' in window)) {
          browserNotifBtn.hidden = true;
          return;
        }
        if (Notification.permission === 'granted') {
          browserNotifBtn.textContent = 'Browser notifications enabled';
          browserNotifBtn.disabled = true;
        } else if (Notification.permission === 'denied') {
          browserNotifBtn.textContent = 'Browser notifications blocked';
          browserNotifBtn.disabled = true;
        }
      };
      syncNotifBtn();
      browserNotifBtn.addEventListener('click', async () => {
        if (!('Notification' in window)) return;
        try {
          const perm = await Notification.requestPermission();
          syncNotifBtn();
          toast(perm === 'granted' ? 'Browser notifications enabled' : 'Browser notifications not enabled');
        } catch {}
      });
    }
  }

  // -------------------- Event Bindings --------------------
  function bindEvents() {
    initEmojiPicker();
    initSettingsControls();

    // New message buttons
    document.querySelector('#chat-new-btn')?.addEventListener('click', openNewChatModal);
    document.querySelector('#chat-empty-new-btn')?.addEventListener('click', openNewChatModal);

    // New chat user search modal
    document.querySelector('#chat-user-search')?.addEventListener('input', e => {
      const val = e.target.value;
      clearTimeout(state.userSearchTimer);
      state.userSearchTimer = setTimeout(() => searchUsersForNewChat(val), 180);
    });
    document.querySelector('#chat-user-results')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-pick-user]');
      if (!btn) return;
      if (app()) app().closeModals();
      startWithUser(Number(btn.dataset.pickUser));
    });

    // Sidebar search & Active/Archived tabs
    document.querySelector('#chat-search')?.addEventListener('input', e => {
      state.search = e.target.value.trim();
      clearTimeout(state.convSearchTimer);
      state.convSearchTimer = setTimeout(() => refreshConversationsSilent(), 200);
    });
    document.querySelector('#chat-filter-tabs')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-chat-filter]');
      if (!btn) return;
      state.filter = btn.dataset.chatFilter;
      syncFilterTabs();
      refreshConversationsSilent();
    });

    // Conversation list click
    document.querySelector('#chat-list')?.addEventListener('click', e => {
      const item = e.target.closest('[data-conv-id]');
      if (!item) return;
      openConversation(Number(item.dataset.convId));
    });

    // Mobile back button
    document.querySelector('#chat-back-btn')?.addEventListener('click', () => {
      emitTypingStop();
    closeMentionMenu();
      const layout = document.querySelector('#chat-layout');
      if (layout) layout.classList.remove('chat-open');
      document.querySelector('#page-messages')?.classList.remove('chat-thread-open');
    });

    // Header dropdown menu
    document.querySelector('#chat-menu-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      const menu = document.querySelector('#chat-menu');
      const btn = document.querySelector('#chat-menu-btn');
      if (!menu) return;
      const opening = menu.hidden;
      menu.hidden = !opening;
      if (btn) btn.setAttribute('aria-expanded', String(opening));
    });

    document.querySelector('#chat-thread')?.addEventListener('click', async e => {
      const act = e.target.closest('[data-chat-action]');
      if (!act || !state.activeConversation) return;
      closeChatMenu();
      const action = act.dataset.chatAction;
      const c = state.activeConversation;

      if (action === 'mute') {
        const nextMuted = !c.muted;
        const { ok } = await apiPostJson({ action: 'prefs', conversationId: c.conversationId, muted: nextMuted });
        if (ok) {
          c.muted = nextMuted;
          renderThreadHeader();
          refreshConversationsSilent();
          toast(nextMuted ? 'Conversation muted' : 'Conversation unmuted');
        }
      } else if (action === 'archive') {
        const nextArch = !c.archived;
        const { ok } = await apiPostJson({ action: 'prefs', conversationId: c.conversationId, archived: nextArch });
        if (ok) {
          c.archived = nextArch;
          renderThreadHeader();
          refreshConversationsSilent();
          toast(nextArch ? 'Conversation archived' : 'Conversation moved to Active');
        }
      } else if (action === 'hide') {
        const confirmed = app() ? await app().holdToConfirm({
          title: 'Delete chat for you?',
          message: 'This clears and hides this conversation on your account. The other person keeps their copy.',
          confirmLabel: 'Hold to delete'
        }) : true;
        if (!confirmed) return;
        const { ok } = await apiPostJson({ action: 'prefs', conversationId: c.conversationId, hide: true });
        if (ok) {
          state.activeConversationId = null;
          state.activeConversation = null;
          state.messages = [];
          document.querySelector('#chat-layout')?.classList.remove('chat-open');
          document.querySelector('#page-messages')?.classList.remove('chat-thread-open');
          document.querySelector('#chat-empty').hidden = false;
          document.querySelector('#chat-head').hidden = true;
          document.querySelector('#chat-body').hidden = true;
          document.querySelector('#chat-compose-wrap').hidden = true;
          document.querySelector('#chat-context-bar').hidden = true;
          document.querySelector('#chat-blocked-bar').hidden = true;
          refreshConversationsSilent();
          toast('Conversation deleted for you');
        }
      } else if (action === 'block') {
        const nextBlock = !c.blockedByMe;
        if (nextBlock && app()) {
          const confirmed = await app().holdToConfirm({
            title: `Block ${c.name || c.username}?`,
            message: 'Neither of you will be able to send messages until you unblock them.',
            confirmLabel: 'Hold to block'
          });
          if (!confirmed) return;
        }
        const { ok, data } = await apiPostJson({ action: 'block', userId: c.userId, blocked: nextBlock });
        if (ok) {
          c.blockedByMe = nextBlock;
          renderThreadHeader();
          refreshConversationsSilent();
          toast(nextBlock ? 'User blocked' : 'User unblocked');
        } else {
          toast((data && data.message) || 'Could not update block status');
        }
      }
    });

    // Scroll pagination & jump-to-bottom
    document.querySelector('#chat-load-older')?.addEventListener('click', loadOlderMessages);
    document.querySelector('#chat-jump-bottom')?.addEventListener('click', scrollToBottom);
    document.querySelector('#chat-body')?.addEventListener('scroll', e => {
      const el = e.currentTarget;
      if (el.scrollTop < 60 && state.hasMore && !state.loadingOlder) {
        loadOlderMessages();
      }
      if (isNearBottom()) {
        const jump = document.querySelector('#chat-jump-bottom');
        if (jump) jump.hidden = true;
      }
    });

    // Message actions (reply, copy, edit, delete-for-me, delete-for-everyone, retry, lightbox, jump-to-quote, select)
    document.querySelector('#chat-messages')?.addEventListener('click', async e => {
      const lightboxBtn = e.target.closest('[data-lightbox-src]');
      if (lightboxBtn) {
        const img = document.querySelector('#chat-lightbox-img');
        const dl = document.querySelector('#chat-lightbox-download');
        const title = document.querySelector('#chat-lightbox-title');
        if (img) img.src = lightboxBtn.dataset.lightboxSrc;
        if (dl) {
          dl.href = lightboxBtn.dataset.lightboxDl;
          dl.download = lightboxBtn.dataset.lightboxName || 'image';
        }
        if (title) title.textContent = lightboxBtn.dataset.lightboxName || 'Image preview';
        if (app()) app().openModal('#chat-lightbox-modal');
        return;
      }

      const retryBtn = e.target.closest('[data-retry-client]');
      if (retryBtn) {
        const failedMsg = state.messages.find(m => m.clientMsgId === retryBtn.dataset.retryClient);
        if (failedMsg) submitComposer(failedMsg);
        return;
      }

      const jumpQuote = e.target.closest('[data-jump-msg]');
      if (jumpQuote) {
        const target = document.querySelector(`.chat-msg-row[data-msg-id="${jumpQuote.dataset.jumpMsg}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('flash');
          setTimeout(() => target.classList.remove('flash'), 1200);
        }
        return;
      }

      const replyBtn = e.target.closest('[data-msg-reply]');
      if (replyBtn) {
        const m = state.messageById.get(Number(replyBtn.dataset.msgReply));
        if (!m) return;
        state.editingMsg = null;
        state.replyTo = {
          id: m.id,
          senderName: m.mine ? 'You' : (state.activeConversation ? state.activeConversation.name : 'Contact'),
          preview: m.body ? m.body.slice(0, 90) : (m.type === 'image' ? 'Photo' : 'Attachment')
        };
        document.querySelector('#chat-reply-bar-title').textContent = `Replying to ${state.replyTo.senderName}`;
        document.querySelector('#chat-reply-bar-text').textContent = state.replyTo.preview;
        document.querySelector('#chat-reply-bar').hidden = false;
        document.querySelector('#chat-input')?.focus();
        return;
      }

      const copyBtn = e.target.closest('[data-msg-copy]');
      if (copyBtn) {
        const m = state.messageById.get(Number(copyBtn.dataset.msgCopy));
        if (m && m.body) {
          try { await navigator.clipboard.writeText(m.body); toast('Message copied'); }
          catch { toast('Could not copy to clipboard'); }
        }
        return;
      }

      const editBtn = e.target.closest('[data-msg-edit]');
      if (editBtn) {
        const m = state.messageById.get(Number(editBtn.dataset.msgEdit));
        if (!m || !m.canEdit) return;
        clearPendingAttachment();
        state.replyTo = null;
        state.editingMsg = { id: m.id, body: m.body };
        document.querySelector('#chat-reply-bar-title').textContent = 'Editing message';
        document.querySelector('#chat-reply-bar-text').textContent = m.body.slice(0, 90);
        document.querySelector('#chat-reply-bar').hidden = false;
        const input = document.querySelector('#chat-input');
        if (input) { input.value = m.body; input.focus(); }
        return;
      }

      const delMeBtn = e.target.closest('[data-msg-del-me]');
      if (delMeBtn) {
        const mid = Number(delMeBtn.dataset.msgDelMe);
        const { ok, data } = await apiPostJson({ action: 'delete', messageId: mid, scope: 'me' });
        if (ok) {
          removeLocalMessage(mid);
          refreshConversationsSilent();
          toast('Deleted for you');
        } else {
          toast((data && data.message) || 'Could not delete message');
        }
        return;
      }

      const delAllBtn = e.target.closest('[data-msg-del-all]');
      if (delAllBtn) {
        const mid = Number(delAllBtn.dataset.msgDelAll);
        const okConfirm = app() ? await app().holdToConfirm({
          title: 'Delete for everyone?',
          message: 'This removes the message and any attachment for both participants.',
          confirmLabel: 'Hold to delete'
        }) : true;
        if (!okConfirm) return;
        const { ok, data } = await apiPostJson({ action: 'delete', messageId: mid, scope: 'everyone' });
        if (ok) {
          const m = state.messageById.get(mid);
          if (m) { m.deletedForEveryone = true; m.type = 'deleted'; m.body = ''; m.attachments = []; renderMessages(); }
          refreshConversationsSilent();
          toast('Message deleted for everyone');
        } else {
          toast((data && data.message) || 'Could not delete message');
        }
        return;
      }

      // Tap a message bubble to toggle selection (shows actions cleanly on mobile touch screens)
      const row = e.target.closest('.chat-msg-row[data-msg-id]');
      if (row) {
        const mid = Number(row.dataset.msgId);
        state.selectedMsgId = (state.selectedMsgId === mid) ? null : mid;
        renderMessages();
      }
    });

    // Reply/edit cancel
    document.querySelector('#chat-reply-cancel')?.addEventListener('click', () => {
      const wasEditing = Boolean(state.editingMsg);
      clearReplyOrEdit();
      if (wasEditing) {
        const input = document.querySelector('#chat-input');
        if (input) input.value = '';
      }
    });

    // Attachment selection & preview before sending
    const fileInput = document.querySelector('#chat-file-input');
    document.querySelector('#chat-attach-btn')?.addEventListener('click', () => {
      if (state.editingMsg) { toast('Finish or cancel editing before attaching a file'); return; }
      fileInput?.click();
    });
    document.querySelector('#chat-attach-clear')?.addEventListener('click', clearPendingAttachment);

    fileInput?.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const isImage = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
      const maxBytes = isImage ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
      if (file.size > maxBytes) {
        toast(isImage ? 'Image attachments must be 5 MB or smaller' : 'Document attachments must be 10 MB or smaller');
        fileInput.value = '';
        return;
      }

      clearPendingAttachment();
      state.pendingFile = file;
      const prev = document.querySelector('#chat-attach-preview');
      const thumb = document.querySelector('#chat-attach-thumb');
      const ico = document.querySelector('#chat-attach-file-ico');
      const nameEl = document.querySelector('#chat-attach-name');
      const sizeEl = document.querySelector('#chat-attach-size');

      if (nameEl) nameEl.textContent = file.name;
      if (sizeEl) sizeEl.textContent = formatFileSize(file.size);
      if (isImage && thumb) {
        state.pendingFileUrl = URL.createObjectURL(file);
        thumb.src = state.pendingFileUrl;
        thumb.hidden = false;
        if (ico) ico.hidden = true;
      } else {
        if (thumb) thumb.hidden = true;
        if (ico) ico.hidden = false;
      }
      if (prev) prev.hidden = false;
    });

    // Emoji picker toggle & insertion
    document.querySelector('#chat-emoji-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      const pop = document.querySelector('#chat-emoji-popover');
      const btn = document.querySelector('#chat-emoji-btn');
      if (!pop) return;
      const opening = pop.hidden;
      pop.hidden = !opening;
      if (btn) btn.setAttribute('aria-expanded', String(opening));
    });
    document.querySelector('#chat-emoji-popover')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-emoji]');
      if (!btn) return;
      const input = document.querySelector('#chat-input');
      if (!input) return;
      const em = btn.dataset.emoji;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + em + input.value.slice(end);
      input.focus();
      input.selectionStart = input.selectionEnd = start + em.length;
      emitTypingStart();
    });

    // Composer textarea: IME-safe Enter to send, Shift+Enter for newline
    const chatForm = document.querySelector('#chat-compose');
    const chatInput = document.querySelector('#chat-input');
    let lastEnterSubmitAt = 0;
    chatInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (e.isComposing || e.keyCode === 229) return;
        lastEnterSubmitAt = performance.now();
        chatForm?.requestSubmit();
      }
    });
    chatInput?.addEventListener('keypress', e => {
      if ((e.key === 'Enter' || e.charCode === 13) && !e.shiftKey) {
        e.preventDefault();
      }
    });
    chatInput?.addEventListener('beforeinput', e => {
      if (
        (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') &&
        (performance.now() - lastEnterSubmitAt) < 150
      ) {
        e.preventDefault();
      }
    });
    chatInput?.addEventListener('input', () => {
      if ((performance.now() - lastEnterSubmitAt) < 150 && /^[\r\n]+$/.test(chatInput.value)) {
        chatInput.value = '';
        emitTypingStop();
    closeMentionMenu();
        return;
      }
      if (chatInput.value.trim()) emitTypingStart();
      else emitTypingStop();
    });
    chatInput?.addEventListener('blur', () => emitTypingStop());
    chatForm?.addEventListener('submit', e => {
      e.preventDefault();
      submitComposer();
    });

    // Close popovers on outside click / Escape
    document.addEventListener('click', e => {
      if (!e.target.closest('.chat-head-menu-wrap')) closeChatMenu();
      if (!e.target.closest('#chat-emoji-popover') && !e.target.closest('#chat-emoji-btn')) closeEmojiPopover();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        closeChatMenu();
        closeEmojiPopover();
      }
    });

    // Mark active thread read when returning to tab or navigating to #messages
    const onFocusOrVisible = () => {
      if (state.activeConversationId && isViewingConversation(state.activeConversationId)) {
        const conv = state.conversations.find(c => c.conversationId === state.activeConversationId);
        if (conv && conv.unread > 0) {
          markConversationRead(state.activeConversationId, state.newestId);
        }
      }
    };
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('hashchange', onFocusOrVisible);
  }

  async function boot() {
    if (!auth().authenticated) return;
    if (!state.booted) {
      state.booted = true;
      bindEvents();
    }
    await refreshConversationsSilent();
    if (state.schemaReady && !state.socket) {
      connectRealtime();
    }
  }

  window.PlanifyChat = {
    boot,
    openConversation,
    startWithUser,
    refresh: refreshConversationsSilent,
    getState: () => ({
      wsConnected: state.wsConnected,
      activeConversationId: state.activeConversationId,
      conversationCount: state.conversations.length
    })
  };

  if (auth().authenticated) {
    boot();
  }
})();
