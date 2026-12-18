# Planify — Real-Time Messaging System Guide

This guide covers architecture, local development alongside XAMPP, production deployment, security controls, and testing for Planify's real-time direct messaging system.

---

## 1. Architecture Overview

Planify uses a **hybrid authoritative PHP + MariaDB + Node.js Socket.IO** design (no Redis required):

- **PHP + MariaDB (Source of Truth):**
  - Handles PHP session authentication, CSRF protection, active/unbanned checks, conversation authorization, rate limiting (`chat_rate_limits`), blocking (`user_blocks`), normalized InnoDB message persistence (`conversations`, `conversation_participants`, `messages`, `message_attachments`, `message_user_deletions`), cursor pagination, and secure out-of-webroot media serving (`public/chat-attachment.php`).
  - After every InnoDB commit, PHP pushes the verified event to the local Node.js Socket.IO bridge (`POST /internal/event` with `X-Planify-Bridge-Secret` and an 800 ms non-blocking timeout).
- **Node.js + Socket.IO (`chat-server/server.js`):**
  - Authenticates WebSocket connections exclusively with short-lived (**120 s**) HS256 JWT tickets minted by `GET public/chat-token.php` (never trusts browser-supplied user IDs).
  - Verifies active/unbanned status and conversation membership via `POST public/chat-internal.php` (`X-Planify-Bridge-Secret`).
  - Binds each socket strictly to `user:<userId>` (eliminating WebSocket room injection).
  - Delivers real-time messages, delivery/read receipts, multi-device unread counter sync, throttled auto-expiring typing indicators, multi-session online presence (marking offline only when ALL user sessions disconnect after a 3-second reload grace period), and instant disconnect on creator account bans.
- **Automatic Fallback:** If the Node.js server is stopped or unreachable, the frontend (`public/assets/js/chat.js`) switches seamlessly to **Sync mode** (adaptive HTTP polling against `GET public/messages.php?action=sync`) and resumes live WebSocket delivery automatically on reconnection.

---

## 2. Local Development Setup (Alongside XAMPP or `php -S`)

### Prerequisites
1. **Composer dependencies** (`firebase/php-jwt`):
   ```sh
   composer install --no-dev
   ```
2. **Database migration** (after backing up and approving):
   ```sh
   php database/migrate.php --status
   php database/migrate.php --apply --yes
   ```
3. **Node.js WebSocket server dependencies** (Node.js 18+):
   ```sh
   cd chat-server
   npm install
   ```

### Running Locally Alongside XAMPP Apache
1. Configure `.env` in the repository root (copy from `.env.example`, never commit `.env`):
   ```dotenv
   APP_ENV=development
   APP_URL=http://localhost/Planify-Task-Appointment-Management-System
   CHAT_SHARED_SECRET=replace_with_64_hex_chars_from_openssl_rand_hex_32
   CHAT_WS_PUBLIC_URL=http://localhost:3001
   CHAT_INTERNAL_URL=http://127.0.0.1:3001
   CHAT_WS_PORT=3001
   CHAT_PHP_INTERNAL_BASE_URL=http://localhost/Planify-Task-Appointment-Management-System
   CHAT_ALLOWED_ORIGINS=http://localhost,http://127.0.0.1,http://localhost:8000
   ```
   *(If `CHAT_SHARED_SECRET` is omitted in local development, PHP and Node.js automatically share a random gitignored secret in `storage/.chat_dev_secret`.)*
2. Start **Apache** and **MySQL** in XAMPP Control Panel.
3. In a terminal, start the real-time server:
   ```sh
   cd chat-server
   npm start
   ```
4. Verify health: `GET http://127.0.0.1:3001/health` returns `{"ok":true,"onlineUsers":0,"sockets":0}`.

---

## 3. Production Deployment Requirements

1. **Mandatory environment variables** (server fails closed if omitted when `APP_ENV=production`):
   - `CHAT_SHARED_SECRET` — high-entropy secret (`>= 32` chars, e.g. `openssl rand -hex 32`), identical for PHP and Node.js.
   - `CHAT_WS_PUBLIC_URL=https://your-domain.example` (reverse-proxied over TLS `wss://` on the same origin!).
   - `CHAT_INTERNAL_URL=http://127.0.0.1:3001` (bind Node.js strictly to `CHAT_WS_HOST=127.0.0.1`, never expose port `3001` directly to the public internet!).
   - `CHAT_PHP_INTERNAL_BASE_URL=http://127.0.0.1` (internal loopback or private network address to PHP).
   - `CHAT_ALLOWED_ORIGINS=https://your-domain.example`
2. **Reverse Proxy (Nginx or Apache `mod_proxy_wstunnel`):**
   - Proxy `/socket.io/` to `http://127.0.0.1:3001/socket.io/` with `Upgrade` / `Connection: upgrade` headers.
   - Explicitly **deny** public access to `/internal/*` and `/storage/*` at the web server layer (`Require all denied` / `deny all`).
3. **Process Supervision:** Run `chat-server/server.js` under `systemd` or `pm2` with automatic restart and log rotation.
4. **Storage permissions:** Ensure `storage/uploads/chat/` is writable by the PHP user (`0750`) and unreachable from the public webroot (`storage/.htaccess` denies direct HTTP access).

---

## 4. Security Controls Implemented

- **WebSocket Auth:** Short-lived HS256 JWT (`120 s` TTL) verified with constant-time HMAC; active/unbanned state re-checked via PHP bridge on connection.
- **No Trust in Client Identity:** Sender ID is derived exclusively from `$_SESSION['user_id']` (HTTP) or verified JWT `sub` (WS).
- **Room Injection Protection:** Sockets join only `user:<userId>`; typing events verify `conversation_participants` membership server-side.
- **CSRF & Active Account Gates:** Every mutating HTTP endpoint verifies `X-CSRF-Token` and active unbanned account status.
- **Anti-Spam & Idempotency:** Sliding-window `chat_rate_limits` (`429` + `Retry-After`) + `UNIQUE (sender_id, client_msg_id)` deduplication.
- **Attachment Hardening:** `finfo` + magic bytes + forbidden extension/double-extension blocking + active-markup blocking + GD EXIF stripping + randomized `32-hex.<ext>` storage outside `public/` + participant-authorized `public/chat-attachment.php` proxy (`nosniff`, `same-origin`, `sandbox` CSP).
- **Deletion, Edit & Block Authorization:** "Delete for everyone" and 15-minute edits strictly enforce `sender_id === currentUserId`; "Delete for me" and "Delete chat for me" isolate visibility per user without altering the other participant's copy; blocked users cannot exchange messages or typing events.
