<div align="center">
  <img src="./public/assets/icons/icon-192.png" width="64" alt="Planify icon">
  <h1>Planify</h1>
  <p><strong>Task &amp; Appointment Management System</strong></p>
  <p>Paper-warm, keyboard-first workspace for tasks, appointments, calendars and deep focus.<br/>
  Plain PHP + MySQL. No frameworks, no build step.</p>

  <a href="https://github.com/Gusnam/Planify/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Gusnam/Planify/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="./tests/e2e/browser-scenarios.md"><img alt="Tests" src="https://img.shields.io/badge/tests-371%20checks-2E7D32"></a>
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-1C1A15"></a>
  <img alt="PHP" src="https://img.shields.io/badge/PHP-%E2%89%A58.1-777BB4">
  <a href="#keyboard-first"><img alt="Keyboard-first" src="https://img.shields.io/badge/keyboard-first-1C1A15"></a>
</div>

<br/>

<p align="center">
  <a href="./media/planify-teaser-horizontal-silent.mp4">
    <img src="./media/planify-teaser.gif" alt="Planify teaser: a caret types the day out loud (tasks, meetings and focus, one line at a time)" width="560">
  </a><br/>
  <sub>Silent 33 s loop, click it for the full-size player · <a href="./media/planify-teaser-vertical.mp4">vertical cut (MP4 · 9:16)</a></sub>
</p>

Planify is a study-planner for students: kanban assignments, a month/week calendar of deadlines and meetings, booking time with teachers, and a 14-day record of where your focus actually goes. Everything runs in the browser. Open it and it works.

<p align="center"><sub><a href="./tests/e2e/browser-scenarios.md">371 checks</a> · 7 universities · <a href="./public/manifest.json">PWA</a> · guest mode</sub></p>

## Highlights

- **Three ways to change a task**: drag between kanban columns, use the row dropdown, or tick the dashboard check. All three recompute the stats and raise an undoable toast; arrow keys move the focused card.
- **“Up next” with reasons**: the queue ranks open work (overdue first, then priority × due date) and says why: “Overdue by 4 days”, “Due 18 Nov”, with P1/P2/P3 chips.
- **Calendar that earns its grid**: month and week views, a 5-day agenda strip with a real empty state, and `.ics` in and out (export a genuine Blob, import with de-duplication).
- **Focus, measured**: zen mode (welcome → countdown → completion) feeding a 14-day **Insights** chart with streaks, week-in-review and a “What slipped” list. Reminders, cue sounds and quiet hours ride along.
- **Real auth, optional OAuth**: first and last name sign-up, one-field sign-in (e-mail, phone or username), Google/Microsoft OIDC (PKCE + JWKS), password-confirmed account linking. University sign-up validates the student format of **7 Moroccan institutions** (EMSI, UM5, UCA, UAE, USMBA, H2C, UIT).
- **Paper, not pixels**: warm paper `#F4F0E7` on ink `#1C1A15`, Fraunces + Archivo, light/dark with five accents, glass chips, and custom profile banners (6 animated themes or your own upload, served by a hardened proxy).

## A look inside

<table>
  <tr>
    <td align="center"><img src="./media/gallery-dashboard.png" alt="Dashboard" width="100%"><br/><sub>Dashboard: metrics, priority queue, agenda</sub></td>
    <td align="center"><img src="./media/gallery-insights.png" alt="Insights" width="100%"><br/><sub>Insights: 14-day focus statistics</sub></td>
    <td align="center"><img src="./media/gallery-tasks.png" alt="Kanban board" width="100%"><br/><sub>My Tasks: kanban board</sub></td>
    <td align="center"><img src="./media/gallery-calendar.png" alt="Calendar" width="100%"><br/><sub>Calendar: month grid</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./media/gallery-booking.png" alt="Booking" width="100%"><br/><sub>Book a meeting: providers &amp; slots</sub></td>
    <td align="center"><img src="./media/gallery-zen.png" alt="Zen focus mode" width="100%"><br/><sub>Zen focus mode</sub></td>
    <td align="center"><img src="./media/gallery-settings.png" alt="Settings" width="100%"><br/><sub>Settings: appearance controls</sub></td>
    <td align="center"><img src="./media/gallery-dark.png" alt="Dark mode" width="100%"><br/><sub>Dark mode: full palette flip</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="./media/gallery-login.png" alt="Login" width="100%"><br/><sub>Auth: one field (e-mail / phone / username + SSO)</sub></td>
    <td colspan="2" align="center"><img src="./media/gallery-mobile.png" alt="Mobile dashboard" width="100%"><br/><sub>Responsive: 390 px with drawer nav</sub></td>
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

## Getting started

```bash
git clone https://github.com/Gusnam/Planify.git
cd Planify
composer install --no-dev
cp .env.example .env
mysql -u root -e "CREATE DATABASE IF NOT EXISTS planify"
mysql -u root planify < database/planify.sql
php database/migrate.php --baseline --yes
php -S localhost:8000 router.php
```

Open **http://localhost:8000/public/index.php**: the intro plays once, then the workspace. No account needed: you boot as a generated guest (`Planifier 5426`) and guest mode ships no personal data. OAuth and banner setup lives in [docs/OAUTH_AND_BANNERS.md](docs/OAUTH_AND_BANNERS.md).

<sub>Needs PHP ≥ 8.1 (PDO MySQL) + MySQL/MariaDB; Node ≥ 18 runs the tests only; ImageMagick is optional (animated banners fail closed with 503, static ones still work).</sub>

## Testing

```bash
npm test
node tests/e2e/oauth-banners.js
DB_NAME=planify_unit_tmp php tests/php/oauth-and-banners.test.php
```

**371 checks, 0 failures**: 88 unit + 211 e2e (`npm test`), 27 OAuth/banners, 45 PHP. CI runs `node --check` on every `.js` file per push, so a broken parse never lands on `main`. The PHP suite wants a disposable database (`database/planify.sql` + `php database/migrate.php --apply`, see [database/MIGRATIONS.md](database/MIGRATIONS.md)). The UI is verified at 1440 / 820 / 390 px with zero console errors.

## Documentation

Production hardening [PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md) · OAuth and banners [OAUTH_AND_BANNERS.md](docs/OAUTH_AND_BANNERS.md) · realtime chat [REALTIME_CHAT.md](docs/REALTIME_CHAT.md) · schema migrations [MIGRATIONS.md](database/MIGRATIONS.md) · verified-behaviour [ledger](tests/e2e/browser-scenarios.md)

## Contributing

Issues and pull requests are welcome. Before one: `node --check` every `.js` file you touched, keep `npm test` green, keep the browser console clean, and add your scenario to the [ledger](tests/e2e/browser-scenarios.md). If it isn't in the ledger, it isn't verified.

## License

MIT · © 2026 M3GP · see [LICENSE](LICENSE).
