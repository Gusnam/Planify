# Planify — Google & Microsoft OAuth + Custom Profile Banners Guide

This guide documents the architecture, setup instructions, security controls, and current limitations of **Google / Microsoft Authentication** (Phase 5) and **Custom Profile Banners** (Phase 6).

---

## 1. Google & Microsoft Authentication (OAuth 2.0 / OpenID Connect)

### Architecture & Security Controls

Planify uses server-side **OAuth 2.0 Authorization Code Flow with PKCE (`S256`)** and **OpenID Connect ID Token verification** backed by `firebase/php-jwt` (`RS256` against provider JWKS):

- **Endpoints:**
  - `public/oauth-start.php` — generates cryptographic `state`, `nonce`, and PKCE `code_verifier`/`code_challenge` stored in PHP session (`10` min TTL), then redirects to Google or Microsoft.
  - `public/oauth-callback.php` — validates and consumes single-use `state`, exchanges the authorization `code` + `code_verifier` server-side, verifies the ID token signature against the provider's JWKS and validates `iss`, `aud`, `azp`, `exp`, `nbf`, `iat`, `nonce`, `sub`, Google `email_verified`, and Microsoft tenant GUID (`tid`), and discards provider access/refresh tokens immediately.
  - `public/oauth-complete.php` — explicit registration confirmation & Terms/Privacy consent screen for new OAuth accounts (CSRF-protected, reads verified claims strictly from PHP session, unchecked-by-default consent checkbox, creates `users` + `user_identities` atomically).
  - `controllers/OAuthLinkController.php` — Settings → Security endpoint to view, link, or unlink Google/Microsoft accounts; requires active session, CSRF token, and current-password reauthentication for password-based accounts, and prevents unlinking the sole sign-in method.
  - `public/terms.php` & `public/privacy.php` — standalone Terms of Service and Privacy Policy pages.
- **Anti-takeover rules:**
  - External identities are matched strictly by `(provider, provider_subject)` in `user_identities`, **never** silently merged by email address.
  - Clicking Google or Microsoft on `login.php` with an unregistered external account never creates an account; it redirects back with: *"This account is not registered with Planify yet. Please register first."* and a link to `register.php`.
  - OAuth-only accounts have `users.password_hash = NULL`, and `controllers/AuthController.php` explicitly refuses password login for NULL/empty password hashes.
  - Banned linked accounts are blocked from signing in via OAuth.
  - Successful OAuth login/registration regenerates the PHP session ID (`session_regenerate_id(true)`) and rotates the CSRF token.

### Prerequisites

1. Install Composer dependencies:
   ```sh
   composer install --no-dev
   ```
2. Apply the OAuth migration (after creating a database backup):
   ```sh
   php database/migrate.php --status
   php database/migrate.php --apply --yes
   ```
3. Copy `.env.example` to `.env` and set `APP_URL`.

### Google Cloud Console Setup

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Configure the **OAuth consent screen** (External or Internal) with scopes `openid`, `email`, `profile`.
3. Create an **OAuth client ID** of type **Web application**.
4. Add Authorized redirect URI:
   - Local XAMPP: `http://localhost/School%20Projects/Planify-integration/public/oauth-callback.php?provider=google`
   - Production: `https://your-domain.example/oauth-callback.php?provider=google`
5. Set in `.env`:
   ```dotenv
   GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_OAUTH_CLIENT_SECRET=your-client-secret
   ```

### Microsoft Entra ID (Azure AD) Setup

1. Open [Microsoft Entra admin center → App registrations](https://entra.microsoft.com/) and click **New registration**.
2. Choose supported account types (e.g., *Accounts in any organizational directory and personal Microsoft accounts* for `MICROSOFT_OAUTH_TENANT=common`).
3. Add Redirect URI (Platform: **Web**):
   - Local XAMPP: `http://localhost/School%20Projects/Planify-integration/public/oauth-callback.php?provider=microsoft`
   - Production: `https://your-domain.example/oauth-callback.php?provider=microsoft`
4. Create a client secret under **Certificates & secrets**.
5. Set in `.env`:
   ```dotenv
   MICROSOFT_OAUTH_CLIENT_ID=your-application-client-id
   MICROSOFT_OAUTH_CLIENT_SECRET=your-client-secret-value
   MICROSOFT_OAUTH_TENANT=common
   ```

> **Note:** Until credentials are set in `.env`, the Google and Microsoft buttons remain safely enabled in the UI and display a clear, non-breaking notice explaining that the provider is not configured on this server yet.

---

## 2. Custom Profile Banners

### Supported Features & Limits

- **Built-in animated themes preserved:** All 6 CSS gradient themes (`aurora`, `sunset`, `ocean`, `violet`, `mono`, `none`) continue working unchanged.
- **Custom static image banners:** Authenticated users can upload a custom banner from **Profile & Settings → Profile**, preview it in a modal, replace it (old file is automatically deleted), or remove it to return to their built-in animated theme.
- **Validation rules (enforced server-side in `config/banner.php`):**
  - Allowed formats: **Static JPEG (`image/jpeg`), PNG (`image/png`), and static WebP (`image/webp`)**.
  - Rejected formats: **SVG, HTML, PHP, arbitrary binary files, GIF, and animated WebP** (inspected via `finfo`, `getimagesize()`, and WebP `VP8X`/`ANIM`/`ANMF` chunk scanning).
  - Size limit: **3 MB** (`3,145,728` bytes, configurable via `BANNER_MAX_STATIC_BYTES`).
  - Dimensions: **600×150** minimum to **3840×2160** maximum, capped at **8,294,400** total pixels (decompression-bomb protection).
- **Storage & serving security:**
  - Stored outside `public/` in `storage/uploads/banners/` with random `32-hex.<ext>` filenames (never user-supplied filenames) and `storage/.htaccess` blocking direct web access or script execution.
  - Served through `public/banner.php` (authenticated, `realpath`-verified containment check, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`).
  - Protected by CSRF (`X-CSRF-Token`) and active/unbanned session verification on `controllers/BannerController.php`.

### Animated GIF / Animated WebP Status

On the local XAMPP PHP 8.2.12 environment, neither `ext-gd` nor `ext-imagick` is enabled:

- **Static JPG/PNG/WebP:** Fully supported and server-validated. When `ext-gd` is enabled in a deployment, `config/banner.php` automatically re-encodes uploaded static images to strip EXIF metadata.
- **Animated GIF / Animated WebP:** **Intentionally rejected with a clear user-facing message** rather than silently flattening frames or storing unverified animated payloads. Safe frame-preserving re-encoding with frame count and decode-memory caps is deferred until `ext-imagick` is available in the PHP runtime.

### Database Prerequisite

Custom banners require `users.banner_path` (`database/migration_2026_12_18_custom_banners.sql`). If the migration has not yet been applied on an existing database, `models/User.php` and `controllers/BannerController.php` degrade gracefully without breaking existing profile or theme features.
