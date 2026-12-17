# Planify Production Deployment & Hardening Guide

This guide lists the server, PHP, database, OAuth, media storage, and security configuration required when deploying Planify outside local XAMPP development.

---

## 1. Dependencies, Environment & Database Credentials

1. Install vetted PHP dependencies (required for OpenID Connect RS256 JWKS verification via `firebase/php-jwt`):
   ```sh
   composer install --no-dev --optimize-autoloader
   ```
2. Copy `.env.example` to `.env` (already excluded by `.gitignore`) or inject environment variables directly via Apache `SetEnv` / systemd / container secrets:
   ```dotenv
   APP_ENV=production
   APP_URL=https://planify.example.com
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_NAME=planify
   DB_USER=planify_app
   DB_PASS=<strong-random-password>
   DB_CHARSET=utf8mb4
   ```
3. When `APP_ENV=production`, `config/database.php` refuses to fall back to local XAMPP `root` defaults and fails closed if any database variable is missing.
4. Provision a **least-privilege** MySQL/MariaDB application account (never `root`) for runtime queries, and use a separate privileged account only when running `php database/migrate.php`:
   ```sql
   CREATE USER 'planify_app'@'localhost' IDENTIFIED BY '<strong-random-password>';
   GRANT SELECT, INSERT, UPDATE, DELETE ON planify.* TO 'planify_app'@'localhost';
   FLUSH PRIVILEGES;
   ```

---

## 2. Required Production `php.ini` Settings & Extensions

Do not modify local XAMPP development `php.ini` blindly; apply these values in the production PHP runtime:

```ini
display_errors = Off
display_startup_errors = Off
log_errors = On
error_log = /var/log/php/planify_error.log
expose_php = Off

session.use_strict_mode = 1
session.use_only_cookies = 1
session.cookie_httponly = 1
session.cookie_secure = 1
session.cookie_samesite = Lax
```

Required PHP extensions:
- `pdo_mysql`, `openssl`, `curl`, `fileinfo`, `mbstring` (required for DB, OAuth/OIDC, CSRF, and banner MIME/header inspection).
- `gd` (optional — when enabled, `config/banner.php` automatically re-encodes static JPG/PNG/WebP banners to strip EXIF metadata).
- `imagick` (optional, currently deferred — animated GIF/WebP banners remain explicitly rejected until a frame-safe `ext-imagick` pipeline is enabled).

---

## 3. Apache / Web Server & Storage Hardening

1. Restrict Apache version exposure in global server config (`httpd.conf` / `security.conf`):
   ```apache
   ServerTokens Prod
   ServerSignature Off
   ```
2. Serve exclusively over **HTTPS (TLS 1.2+ / TLS 1.3)** and redirect HTTP (`:80`) to HTTPS (`:443`).
3. Keep `config/`, `controllers/`, `models/`, `database/`, `vendor/`, `storage/`, and `.env` outside the web document root where possible (or deny direct access via virtual host rules). `storage/.htaccess` also denies direct web access and disables PHP execution, and `database/migrate.php` enforces `PHP_SAPI === 'cli'`.
4. Ensure `storage/uploads/banners/` is writable by the web server user (`0750` / `www-data`), never executable, and served strictly through `public/banner.php`.
5. Ensure `mod_headers` is enabled so `public/.htaccess` applies security headers to static assets as well as PHP responses (which emit headers directly via `config/security.php`).

---

## 4. Google & Microsoft OAuth (Optional)

See [docs/OAUTH_AND_BANNERS.md](OAUTH_AND_BANNERS.md) for full console setup instructions. In production:
- Always register **HTTPS** callback URLs (`https://your-domain/oauth-callback.php?provider=google` and `...provider=microsoft`).
- `config/oauth.php` rejects non-HTTPS callback URLs unless running on `localhost` / `127.0.0.1` in development.
- Never commit `GOOGLE_OAUTH_CLIENT_SECRET` or `MICROSOFT_OAUTH_CLIENT_SECRET`.

---

## 5. HTTP Security Headers Emitted by Planify

Every PHP response invokes `planifySendSecurityHeaders()` from `config/security.php`:

- `Content-Security-Policy`:
  - HTML pages: `default-src 'self'; script-src 'self' 'nonce-<per-request>'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`
  - JSON APIs: `default-src 'none'; frame-ancestors 'none'` + `Cache-Control: no-store`
- `X-Frame-Options`: `SAMEORIGIN` on HTML pages (permits `index.php`'s same-origin preview iframe), `DENY` on JSON APIs.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Cross-Origin-Resource-Policy: same-origin`
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (emitted automatically when served over HTTPS)
- `Clear-Site-Data: "cookies", "cache"` on `public/logout.php` POST sign-out.

---

## 6. Pre-Deployment Checklist

1. Back up the target database with `mysqldump --single-transaction`.
2. Run `composer install --no-dev --optimize-autoloader`.
3. Audit schema drift with `php database/migrate.php --status`.
4. Baseline existing upgraded databases (`--baseline --yes`) and apply pending migrations (`--apply --yes`).
5. Verify no test fixtures exist in the target database, and note that any historical creator passwords previously committed in Git history (`1e9ec01`, `f168f79`) must be rotated on any account where they were ever used (`tests/e2e/creator-scenarios.js` now reads credentials strictly from environment variables and `database/migration_2026_12_11_creator_traffic.sql` has been neutralized).
6. Confirm HTTPS, `APP_ENV=production`, `display_errors=Off`, `storage/uploads/banners/` isolation, and security headers using `curl -I`.
