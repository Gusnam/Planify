<div align="center">
  <img src="./public/assets/icons/icon-192.png" width="72" alt="Planify icon">
  <h1>Planify</h1>
  <p><strong>Task &amp; Appointment Management System</strong></p>
  <p>Paper-warm, keyboard-first workspace for tasks, appointments, calendars and deep focus.<br/>
  A dependency-free full-stack application — real interactions, real data flow, no frameworks.</p>

  <picture><source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/branches/Gusnam/Planify-Task-Appointment-Management-System.svg?variant=ghost&amp;mode=dark&amp;theme=neutral&amp;font=fira-code"><img alt="Branches" src="https://www.shieldcn.dev/github/branches/Gusnam/Planify-Task-Appointment-Management-System.svg?variant=ghost&amp;mode=light&amp;theme=neutral&amp;font=fira-code"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/contributors/Gusnam/Planify-Task-Appointment-Management-System.svg?theme=emerald&amp;mode=dark&amp;font=fira-code"><img alt="Contributors" src="https://www.shieldcn.dev/github/contributors/Gusnam/Planify-Task-Appointment-Management-System.svg?theme=emerald&amp;mode=light&amp;font=fira-code"></picture>
</div>

<br/>

<p align="center">
  <a href="./media/planify-teaser-horizontal-silent.mp4">
    <img src="./media/planify-teaser.gif" alt="Planify teaser — a caret types the day out loud: tasks, meetings and focus, one line at a time" width="640">
  </a>
</p>
<p align="center">
  <sub>Teaser — silent 33 s loop · click it for the full-size player</sub>
</p>
<p align="center">
  <a href="./media/planify-teaser-vertical.mp4"><strong>▶ Vertical cut (MP4 · 33 s · 9:16 · 1080×1920)</strong></a>
</p>

Planify is a study-planner for students: track assignments on a kanban board, keep a month/week calendar of deadlines and meetings, book time with teachers, and watch where your focus actually goes. Everything below runs in the browser with zero build steps — open it and it works.

## Highlights

- **Three ways to change a task** — drag a card between kanban columns, use the per-row status dropdown, or tick the dashboard check. All three recompute the same stats (column badges, sidebar count, completed metric, progress bar) and raise an undoable toast. Arrow keys move the focused card too.
- **“Up next” with reasons** — the dashboard queue ranks open work (overdue first, then priority × due date) and says *why*: “Overdue by 4 days”, “Due 18 Nov”, with P1/P2/P3 chips.
- **Calendar that earns its grid** — month and week views (all-day deadline row, hourly meeting blocks), a 5-day agenda strip with a real empty state, and **.ics out and in**: export 11 VEVENTs as a genuine Blob, import `.ics` files with de-duplication.
- **Focus, measured** — pick a task and a duration, drop into zen mode (welcome → countdown → completion), and every finished block lands in the 14-day **Insights** chart with streaks, week-in-review and a “What slipped” list.
- **Reminders & sound** — Web Notifications for deadlines and meetings (once per event), configurable cue sounds, a sound *target* (timer vs. task events) and optional quiet hours.
- **Real authentication screens & optional OAuth** — sign-up with **first name + last name**, a username and confirm password, sign-in through a single field that accepts **e-mail, phone or username**, plus server-side **Google and Microsoft OpenID Connect (PKCE + JWKS)** with explicit registration consent, standalone `terms.php` / `privacy.php`, and password-confirmed account linking in **Settings → Security**. University sign-up validates the address against the student format of **7 Moroccan institutions** (EMSI, UM5, UCA, UAE, USMBA, H2C, UIT).
- **Custom profile banners & built-in themes** — pick from 6 animated gradient themes or upload a server-validated static JPG/PNG/WebP profile banner stored outside the webroot and served via a hardened media proxy (`public/banner.php`).
- **Keyboard-first** — `⌘K` command palette over pages, tasks and actions, a `?` help sheet, and `G`-chords to jump anywhere.
- **Guest mode ships no personal data** — boot without an account as a generated guest, `Planifier 5426`, persisted locally across the greeting, sidebar and profile.

## A look inside

<table>
  <tr>
    <td align="center"><img src="./media/gallery-dashboard.png" alt="Dashboard" width="100%"><br/><sub>Dashboard — metrics, priority queue, agenda</sub></td>
    <td align="center"><img src="./media/gallery-insights.png" alt="Insights" width="100%"><br/><sub>Insights — 14-day focus statistics</sub></td>
    <td align="center"><img src="./media/gallery-tasks.png" alt="Kanban board" width="100%"><br/><sub>My Tasks — kanban board</sub></td>
    <td align="center"><img src="./media/gallery-calendar.png" alt="Calendar" width="100%"><br/><sub>Calendar — month grid</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./media/gallery-booking.png" alt="Booking" width="100%"><br/><sub>Book a meeting — providers &amp; slots</sub></td>
    <td align="center"><img src="./media/gallery-zen.png" alt="Zen focus mode" width="100%"><br/><sub>Zen focus mode</sub></td>
    <td align="center"><img src="./media/gallery-settings.png" alt="Settings" width="100%"><br/><sub>Settings — appearance controls</sub></td>
    <td align="center"><img src="./media/gallery-dark.png" alt="Dark mode" width="100%"><br/><sub>Dark mode — full palette flip</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="./media/gallery-login.png" alt="Login" width="100%"><br/><sub>Auth — one field: e-mail / phone / username + SSO</sub></td>
    <td colspan="2" align="center"><img src="./media/gallery-mobile.png" alt="Mobile dashboard" width="100%"><br/><sub>Responsive — 390 px with drawer nav</sub></td>
  </tr>
</table>

## Keyboard first

| Action | Keys | Action | Keys |
| --- | --- | --- | --- |
| Command palette | <kbd>⌘</kbd> <kbd>K</kbd> | Go to dashboard | <kbd>G</kbd> <kbd>D</kbd> |
| This help sheet | <kbd>?</kbd> | Go to insights | <kbd>G</kbd> <kbd>I</kbd> |
| New task | <kbd>N</kbd> | Go to tasks | <kbd>G</kbd> <kbd>T</kbd> |
| Search | <kbd>/</kbd> | Go to calendar | <kbd>G</kbd> <kbd>C</kbd> |
| Go to booking | <kbd>G</kbd> <kbd>B</kbd> | Go to availability | <kbd>G</kbd> <kbd>A</kbd> |
| Go to settings | <kbd>G</kbd> <kbd>S</kbd> | Close any overlay | <kbd>Esc</kbd> |

## Design system

- **Paper, not pixels** — warm paper `#F4F0E7`, card `#FFFDF7`, ink `#1C1A15`, hairline rule `#E0D9C9`. Flat material everywhere, except the documented exception: buttons, chips and segmented controls use **iOS-26-style liquid glass** (pill radii, translucent gradients, backdrop blur, inset rims).
- **Type** — Fraunces (display serif) for headings and figures, Archivo for UI text, tabular numerals for all data.
- **Theming** — light / dark / system, **five accents** (green, blue, violet, rose, amber) with independent day and night palettes, plus density and text-size controls. Every derived shade re-computes from a handful of literal bases with `color-mix()`, so one variable flips the whole product.
- **Icons** — a single inline SVG sprite (`<use href="#i-…">`); no icon fonts, no unicode glyphs.
- **Responsive** — verified at 1440 / 820 / 390 px: drawer navigation, scrollable week grid, overlays that fit the viewport.
- **Extras** — print stylesheet, PWA manifest with real icon assets, reduced-motion support, axe-clean surfaces.

## Built without a build step

Plain PHP, CSS and JavaScript — no framework, no bundler, no dependencies at runtime.

- `planify-core.js` — pure logic (ranking, stats, focus summaries, ICS, reminders) as a UMD module.
- `universities.js` — the 7-institution e-mail rulebook (domain, separator, case), also UMD.
- `planify.js` — UI wiring: hash routing, views, kanban, booking, zen mode, palette, theming.
- `planify.css` — design tokens, light/dark re-declarations, glass recipe, print rules.
- Signed-in work — tasks, availability, offers, appointments and messages — lives in MySQL; UI preferences and focus history persist in `localStorage`, and seeded sample data keeps every screen populated from the first run.

## Getting started

```bash
git clone https://github.com/Gusnam/Planify-Task-Appointment-Management-System.git
cd Planify-Task-Appointment-Management-System
composer install --no-dev
cp .env.example .env
```

1. Create an empty MariaDB/MySQL database (`planify`) and import the schema-only source of truth:
   ```bash
   mysql -u root planify < database/planify.sql
   php database/migrate.php --baseline --yes
   ```
   (For upgrading an existing database, run `php database/migrate.php --status` first and see [database/MIGRATIONS.md](database/MIGRATIONS.md).)
2. Serve from the repository root with the dev router — `php -S localhost:8000 router.php` — and open **http://localhost:8000/public/index.php** — the intro plays once, then the workspace. `router.php` is the dev server's error router: a missing address lands on the styled **/public/404.php** card, a wrong HTTP method on **/public/405.php**, and a database outage renders the connection card instead of a stack trace (Apache does the same through the `ErrorDocument` lines in `.htaccess`). Auth is real: `/public/login.php` (one field — e-mail, phone or username) and `/public/register.php` (first and last name, username, e-mail, password + confirmation), validated server-side.
3. For optional Google/Microsoft OAuth and custom profile banners setup, see [docs/OAUTH_AND_BANNERS.md](docs/OAUTH_AND_BANNERS.md). For production hardening, see [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md).

## Testing

**GitHub Actions CI** runs on every push: a `node --check` syntax sweep over every `.js` file, so a broken parse never lands on `main`.

Beyond automation, the UI passes a manual battery at 1440 / 820 / 390 px — intro, all pages, auth, overlays — with **zero console errors** and an **axe-core audit of 17 surfaces with 0 critical/serious and 0 advisory findings**.

## Project structure

```
Planify/
├── public/                     # web root — pages, assets, PWA manifest, .htaccess
│   ├── index.php               # intro + app shell (SVG sprite, hash-routed pages)
│   ├── login.php · register.php # local auth + Google/Microsoft OAuth entry points
│   ├── oauth-start.php · oauth-callback.php · oauth-complete.php
│   ├── terms.php · privacy.php · banner.php
│   ├── tasks.php · availability.php · appointments.php    # legacy JSON endpoints
│   ├── messages.php · ratings.php · services.php · moderation.php · traffic.php
│   ├── session-status.php · logout.php
│   ├── manifest.json           # PWA manifest (icons in assets/icons/)
│   └── assets/
│       ├── css/planify.css     # tokens, themes, glass, custom banners, print
│       └── js/
│           ├── planify-core.js # pure logic (UMD)
│           ├── universities.js # institution rules + validators (UMD)
│           ├── planify.js      # UI wiring, tasks, appointments, availability, banners, OAuth links
│           └── profile.js      # university lock helpers & profile form hooks
├── controllers/                # Auth · User · Task · Appointment · Availability · Banner · OAuthLink
├── models/                     # User · Role · Task · Appointment · Availability · OAuthClient · OAuthIdentity · LoginAttempt · Traffic
├── config/                     # database.php · security.php · oauth.php · banner.php
├── database/                   # planify.sql (15-table fresh schema) · migrate.php · MIGRATIONS.md · additive migrations
├── docs/                       # PRODUCTION_DEPLOYMENT.md · OAUTH_AND_BANNERS.md
├── storage/                    # private upload storage (gitignored uploads + .htaccess deny)
├── tests/                      # unit (node:test) + e2e over HTTP
├── media/                      # gallery stills + teaser renders (GIF / MP4)
└── .github/workflows/ci.yml    # JS syntax check on every push
```
