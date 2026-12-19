# Planify — 100-scenario sweep, part 2 (scenarios 71–100, browser UI)

Companion to `tests/e2e/scenarios100.js` (scenarios 1–70, server + markup).
These 30 scenarios drive the real page in Chrome (DevTools protocol) and cover
the interactive behaviour the API cannot see:

- **A.** the Email ↔ University sign-up toggle (register.php)
- **B.** the University field on Profile & Settings per account type
- **C.** banner editing from the profile
- **D.** guest behaviour, the legacy university row, and the motion guards

Run against `http://127.0.0.1:8000/public/` with the dev server up.
Accounts used: `unitest` (university), `tester1` (normal), guest,
`scnlegacy` (created by scenario 98).

## A. Register toggle (71–80)

| # | Scenario | Expected |
|---|----------|----------|
| 71 | Fresh register.php, Email method active | `#email-field` visible, `#uni-field` hidden, `registration_type=normal`, placeholder `yourMail@example.com`, blank university option enabled, university not required |
| 72 | Click **University** | University field appears and is required, hidden input becomes `university`, e-mail label reads **University email**, SSO row + divider hidden |
| 73 | University mode before a pick | Blank entry **disabled** (no dead-end lock) and the hint offers the Email sign-up for unlisted universities |
| 74 | Pick EMSI | Placeholder becomes `Prenom.Nom@emsi-edu.ma`, hint shows `Format: …` |
| 75 | Click **Email** again | Placeholder **restored** to `yourMail@example.com`, label back to **Email address**, `registration_type=normal`, blank re-enabled, SSO row back, previous university value kept |
| 76 | Click **University** again | EMSI still selected, university placeholder/format back |
| 77 | University + EMSI + gmail address | `form.checkValidity()` false (university format error) |
| 78 | University + EMSI + `Prenom.Nom@emsi-edu.ma` + valid password pair | `form.checkValidity()` true |
| 79 | Email method + gmail | `form.checkValidity()` true — normal addresses are free-form |
| 80 | Console during 71–79 | zero `error` / `warn` / `issue` messages |

## B. University account settings — `unitest` (81–87)

| # | Scenario | Expected |
|---|----------|----------|
| 81 | Sign in, open Profile & Settings | `data-auth=user`, username `unitest` filled from the API |
| 82 | University field | visible, value `emsi`, **disabled**, hint “Fixed when you registered — it cannot be changed here.” |
| 83 | E-mail field | `readOnly`, label **University email**, placeholder `Prenom.Nom@emsi-edu.ma` |
| 84 | Click a banner swatch | `#profile-banner[data-style]` and the active swatch follow |
| 85 | Save changes | toast “Profile changes saved”, `banner_style` persists over a fresh GET |
| 86 | Reload | banner style re-applied from the server, matching swatch active |
| 87 | Dirty a field → Cancel | value restored from the loaded profile, toast “Changes discarded” |

## C. Normal account settings — `tester1` (88–94)

| # | Scenario | Expected |
|---|----------|----------|
| 88 | University field after load | **visible** (not hidden), enabled, no “fixed” hint |
| 89 | University value | the stored value (`emsi`) is shown |
| 90 | E-mail field | not read-only, label **Email address**, placeholder `you@example.com` |
| 91 | Change university → save | value persists (restored to `emsi` afterwards) |
| 92 | Clear university → save | persists as empty (restored to `emsi` afterwards) |
| 93 | Change banner → save | persists (original style restored afterwards) |
| 94 | Type in Bio | `#bio-count` tracks the length live |

## D. Guest, legacy row, guards (95–100)

| # | Scenario | Expected |
|---|----------|----------|
| 95 | Guest opens settings | University field visible and enabled (nothing to hydrate), banner swatches respond locally |
| 96 | Guest presses Save | toast “Sign in to save your profile changes”, no crash, no console error |
| 97 | Guest workspace | demo board seeded (6 tasks), first-run checklist present, identity gate applied the guest name |
| 98 | Legacy university row (registered as university, university later NULL) | e-mail **and** university editable; completing the university and saving freezes both (one-time completion, then locked). **Rerun reset:** `UPDATE users SET university=NULL WHERE username='scnlegacy';` first — after the run the row is legitimately frozen. |
| 99 | Motion guards | `.hero-spot` / `.hero-rules` / `.theme-fade` exist and every hover/animation block is wrapped in `prefers-reduced-motion` (CSSOM) |
| 100 | Final console sweep over 71–99 | zero `error` / `warn` / `issue` messages |

Server-side twins of several of these live in scenarios 1–70
(e.g. 19–28 register refusals, 43–49 freeze behaviour, 58–65 markup).

## Results — 2026-12-11

**30/30 pass** (71–100), alongside **70/70** for `scenarios100.js`.
Console during the whole browser run: zero product errors/warns/issues
(the only message ever seen was a `401` log caused by the test itself
probing `tasks.php` as a guest — expected behaviour, not a defect).

Defects found and fixed by this sweep before the run went green:

1. `register.php` — switching University → Email kept the university
   placeholder/label. `applyHint()` is now mode-aware and restores
   `yourMail@example.com` / “Email address”.
2. `register.php` — in university mode the blank option was selectable
   and made the form un-submittable (dead-end lock). The blank entry is
   now `disabled` in university mode; the Email method is the escape hatch.
3. `profile.js` — the University field was **hidden** for normal accounts.
   It is now visible and editable for everyone; only university accounts
   that actually carry a university are frozen (readOnly e-mail + disabled
   select + “Fixed when you registered” hint).
4. `planify.js` — the settings University select preselected `emsi` for
   everyone (guests saw a university they never picked). No preselection now.
5. `AuthController::verifyEmail` — the server only checked the domain, so
   `prenom.nom@emsi-edu.ma` (wrong case) registered and then deadlocked the
   profile (frozen account, invalid-format address). The full format rules
   from `universities.js` are now ported server-side, and the address is
   stored as typed so it validates again on profile edits.
6. `UserController` — the email/university freeze now only applies once a
   university is actually on file, so a university sign-up that ended up
   without one gets a single completion save instead of a permanent 500.

---

# Part 3 — creator dashboard (scenarios 115–124, browser UI)

Server-side twins live in `tests/e2e/creator-scenarios.js` (101–114).
These ten drive the real page in Chrome (DevTools protocol) as the
creator accounts `gusnam`, `m3`, `paramos` and as a plain member.

Accounts used: `gusnam` (Creator), `tester1` (member), guest.

## E. Creator sign-in and dashboard (115–119)

| # | Scenario | Expected |
|---|----------|----------|
| 115 | Sign in as `gusnam` from login.php | form POST redirects to `index.php#creator`; after one reload `data-role=creator` and `#page-creator` is the active page |
| 116 | Dashboard metric cards | eight `.metric-card`s render — Visits today / this week / this month, Members, Tasks, Bookings, Messages, Services — each with a foot line |
| 117 | 14-day traffic chart | fourteen `.traffic-bar`s with day labels plus a running “N visits” total in `.traffic-total` |
| 118 | Top pages, audience, trail | `#traffic-pages` lists the hottest paths, three `.who-chip`s split guests / members / creators, `#creator-audit-list` shows the recent creator actions |
| 119 | Creators nav section | visible for a creator; `display:none` for a signed-in member |

## F. Gates, console, authority (120–124)

| # | Scenario | Expected |
|---|----------|----------|
| 120 | Member opens `#creator` after load | hash bounces to `#dashboard`, `#page-dashboard` active, **no** `traffic.php` request (so no 403 console error) |
| 121 | Console across the creator run | zero `error` / `warn` / `issue` messages |
| 122 | Moderation from the creator session | opens with the full account roster + audit trail, then returns to `#creator` |
| 123 | `prefers-reduced-motion: reduce` | `.traffic-bar` and the metric cards report `animation-name: none` |
| 124 | Print guard | the fetched stylesheet's `@media print` block contains `.page.active .traffic-bar{animation:none}` |

## Results — 2026-12-11 (creators)

**10/10 pass** (115–124), alongside **14/14** for
`creator-scenarios.js` (101–114). Console during the whole creator run:
zero product errors/warns/issues.

Defect found and fixed by this sweep before the run went green:

1. `planify.js` — the creator gate only ran at session bootstrap, so a
   member who typed `#creator` *after* the page loaded stayed on the
   page and `loadTraffic()` fetched a 403 (a console error).
   `route()` now bounces non-creators once the session has settled
   (and follows the hash so a reload doesn't retry), and
   `loadTraffic()` refuses to ask the server from a non-creator
   session at all. A creator deep-linking to `#creator` still gets
   their traffic fetched the moment the session resolves.

---

# Part 4 — flip clock, timer ladder and the egg (scenarios 125–136, browser UI)

The focus timers (dashboard **Deep work timer** + zen focus mode) reworked:
split-flap digits, a selectable focus-length ladder with an automatic long
break after four blocks, an hourglass that fits every theme, a 90-minute
**Flow** preset in the focus zone, and a secret egg. Driven in Chrome
(DevTools protocol) against `http://127.0.0.1:8000/public/` with the dev
server up.

Account used: `tester1`. Test seams: `window.__focusTimer`, `window.__zen`,
`window.__egg`.

## G. Flip clock and ladder (125–128)

| # | Scenario | Expected |
|---|----------|----------|
| 125 | Initial render | `#timer-time` holds `.sr-only[data-flip-text]` = `25:00` plus four aria-hidden `.flip-digit`s (top/bot halves each); the visible flaps read `25:00` |
| 126 | Click **1 hour** on the ladder | digits flip (2 `.flipping` mid-swing, none 500 ms later), `Focus 60` / `Break 15` labels, `aria-checked` + `.active` follow, clock and `--hg-sm` recompute (`60:00`, 1500→3600 s) |
| 127 | Four-block cycle via `__focusTimer.finish()` | each focus→break pair advances the dots; after the 4th block: mode `break`, 900 s, state **Long break ready**, label `Break 15`, all four dots done, toast “Four blocks done — 25 min banked. Take a 15 min long break” |
| 128 | Run then finish the long break | running state reads **Long break** and the glass rests full at the top while it counts (amended by 151: a break no longer drains): `--hg-sm`/`--hg-fill` hold `1.0000`/`0.0000`, `#hg-top-reveal` stays the identity matrix, no `.is-flowing`, stream `animation-name: none`, the **Chronometer** pill shows and the clock counts up `00:00` toward 15:00; finishing it resets the cycle (sessions 0, dots clear, `Break 5`) |

## H. Hourglass, focus zone, guards (129–132)

| # | Scenario | Expected |
|---|----------|----------|
| 129 | Hourglass fits **all** themes | no gate: `.timer-hourglass` computes `display:block` on every version (`original`, `glassy`, `aiadmin`, `fluenta`, `noir`, `blueprint`, `citrus`); the dither cells (`.hg-dith-on`, the sand's `fill:url(#hg-dither)` rides `--acc`) follow `--acc` per version + accent (original/green `rgb(31,111,80)`, noir/green `rgb(255,100,89)`, blueprint/green `rgb(47,111,224)`, citrus/green `rgb(255,201,60)`, original/violet `rgb(140,107,245)`, citrus/amber `rgb(201,138,30)`), and the egg's gold `#C9962B` scopes over any accent via `html.egg-found .timer-hourglass{--acc:#C9962B}` |
| 130 | Focus zone 90-min Flow | modal lists five choices `15/25/45/1 hour/90`; picking 90 sets `aria-checked=true` + `.active` and clears the custom field; `#fs-start` opens zen with `mins=90`, `__zen.clock()` = `90:00` with four flip digits; `__zen.leave()` closes the overlay without crediting minutes |
| 131 | `prefers-reduced-motion: reduce` | duration change swaps instantly (never a `.flipping` class), value correct immediately; `--hg-sm` jumps straight to each second's target (no eased intermediates in the trail), `--hg-fill` follows in the same frame; while the timer runs the stream reports `animation-name: none` (progress kept, pulse dropped) and the four `.hg-grain`s do too (their base `opacity:0` hides them) |
| 132 | Shipped CSS guards | fetched stylesheet: `@media print` hides `.flip-digits,.timer-hourglass` and unclips `.timer-clock .sr-only, .zen-clock .sr-only`; the reduce block guards `.flip-digit.flipping` leaves, `.timer-hourglass.is-flowing .hg-stream-line` and `.timer-hourglass.is-flowing .hg-grain` |

## I. Secret egg and console (133–134)

| # | Scenario | Expected |
|---|----------|----------|
| 133 | The egg | a stray key first (sequence stays disarmed), then ↑↑↓↓←→←→BA unlocks `html.egg-found`, writes `localStorage.planify_egg=1`, toasts “🥚 Secret found — the sands run golden now” and fires the confetti canvas; the hourglass sand turns gold `#C9962B` with a soft glow, on any theme; survives a reload; a second `__egg.unlock()` is a no-op; `window.__egg.unlocked()` seam reports the state |
| 134 | Final console sweep over 125–136 | zero `error` / `warn` / `issue` messages (only the pre-existing `profile.js` / guest-mode `log`s) |

## J. Smoothness — deadline clock and fluid sand (135–136)

| # | Scenario | Expected |
|---|----------|----------|
| 135 | Drift-free countdown | start a 25:00 block and read `__focusTimer.state()` after ~3 s → `left: 1497` exactly (wall-clock deadline, not tick counting); pausing holds the value through a 700 ms wait; resuming continues from it (1497 → 1496 after 1.2 s); reset returns 1500; the zen countdown derives from `zen.endsAt` the same way (`__zen.fastForward()` still lands on `phase: done`) |
| 136 | Fluid sand + matched flip easing | while running, the `--hg-sm` trail shows eased intermediate values between second targets (`1.0000 → 0.9998 → 0.9993 → …`), pumped by `requestAnimationFrame` instead of a CSS transition restarted every tick; the falling flap runs the velocity-matched pair `cubic-bezier(.55,0,.85,.5)` (top leaf, 160 ms) then `cubic-bezier(.15,.5,.45,1)` (bottom leaf, 160 ms + 160 ms delay) so the halves never jerk apart; zen bar width eases on `width .25s cubic-bezier(.4,0,.2,1)` |

## Results — 2026-12-12 (timers + egg)

**10/10 pass** (125–134). Console during the whole run: zero product
errors/warns/issues. This sweep found no defects — the ladder, flip engine,
guards and egg all went green on the first pass.

## Results — 2026-12-12 (smoothness pass)

**12/12 pass** (125–136). The hourglass lost its noir-only gate and now
paints with `--acc` in all seven versions; the sand is pumped at 60 fps
between second ticks; both countdowns run off wall-clock deadlines; the flip
halves share a velocity-matched easing pair. Browser checks: `--hg-sm` trail
continuous, exact `left: 1497` at 3 s, pause/resume/reset exact, reduced
motion snaps with `animation-name: none`, zen fast-forward intact, console
clean (only the pre-existing `profile.js` / guest-mode `log`s). Static
battery after the change: npm 131/131, regress 26/26, tier1 50/50,
`php -l` / `node --check` / CSS braces 1469/1469 / `git diff --check` clean,
`login_attempts` = 0, integ01 0 tasks / `seeded_tasks = 0`.

# Part 5 — paper grain on the landing (scenario 137, browser UI)

The landing gained one warm paper texture as a static grain overlay:
`.intro::before` paints `public/assets/img/paper-grain.jpg` (1920×1076
JPEG, 123 KB, from craftwork.design — "Vintage Paper Texture Aged Parchment
Background", Craftwork Commercial License; attribution lives in the CSS
comment, never a signed URL) and blends it per design family so it reads as
parchment on the cream versions and as film grain elsewhere. Driven in
Chrome (DevTools protocol) against `http://127.0.0.1:8000/public/`.

## K. Grain overlay (137)

| # | Scenario | Expected |
|---|----------|----------|
| 137 | Paper grain fits every design | `#intro::before` computes `background-image: url(../img/paper-grain.jpg)` served `200 image/jpeg`; paper versions (`original`, `noir`, `citrus`) blend `multiply` at `opacity:.24`, cool versions (`glassy`, `aiadmin`, `fluenta`, `blueprint`) switch to `soft-light` at `.5` (multiply would wash them into khaki), `[data-theme="dark"]` lands on `soft-light` at `.45`; the layer is static (`pointer-events:none`, no animation → reduced-motion untouched), `@media print` hides `.intro` and with it the grain; the shipped CSS carries the source + license comment and no expiring URL |

## Results — 2026-12-13 (paper grain)

**1/1 pass** (137). Visual sweep in Chrome over all seven versions × both
themes: parchment warmth holds on `original`/`citrus`/`noir` light (A/B
pixel check: mean luminance 231.9 → 217.8 with the grain on, cream turns
warm without going dirty), the cool family keeps its own palette with a
fine neutral grain, and noir dark reads as film grain on black rather than
a stain. One real defect found and fixed during the sweep: the first cut
used `multiply` everywhere, which turned glassy/blueprint's cool grounds
muddy — those four versions now blend `soft-light`. Asset checks: HTTP 200,
`image/jpeg`, `FF D8 FF` signature, 125,645 bytes. Static battery after the
change: full `npm test` chain green (unit + smoke + rate-limit + 70 + 14,
including `login_attempts` = 0), `php -l` / `node --check` ALL OK,
CSS braces 1472/1472 balanced, `git diff --check` clean, integ01 0 tasks /
`seeded_tasks = 0`.

# Part 6 — refusal pages and the connection card (scenarios 138–141, browser UI)

404, 405 and "connection lost" gained one face: a shared card renderer
(`controllers/ErrorPage.php`) on the same auth-card shell
`authErrorPage()` already used. The dev server's `router.php` sends
missing addresses to it (the bare host redirects to the landing), the
`ErrorDocument` lines in `.htaccess` do the same under Apache, every
endpoint's wrong-method refusal is negotiated (`Accept: text/html` → the
card, everything else → the exact JSON it had, status and `Allow` header
untouched), a 503 connection card replaces the raw PDO stack trace when
the database stops answering, and `planify.js` raises a full-screen
connection-lost overlay when the network drops or the server dies
mid-session. Driven in Chrome (DevTools protocol) against
`http://127.0.0.1:8000/public/` plus direct HTTP checks.

## L. Refusal pages (138–140)

| # | Scenario | Expected |
|---|----------|----------|
| 138 | Missing address | `GET /controllers/login.php` → **404** + the card: eyebrow `Not found`, title `That page does not exist`, the requested path in the lead, absolute `/public/assets/css/planify.css`, `Back to home` / `Go to sign in`; `/` → **302** to `/public/index.php`; `/public/404.php` direct → 404 with the generic copy (a page never shows a card about itself) |
| 139 | Wrong method, two faces | signed-in `PUT /public/tasks.php` with `Accept: text/html,…` → **405** + card (`This address only accepts GET, POST, DELETE requests.`) and `Allow: GET, POST, DELETE`; the same request with `Accept: */*` → the untouched `{"success":false,"message":"Method not allowed."}` under the same `Allow`; `controllers/TaskController.php` negotiates identically (`Allow: GET, POST`); the auth flow's own `authErrorPage(405, …)` copy is unchanged |
| 140 | Database connection lost | with `dbname` temporarily broken: `GET /public/login.php` (browser) → **503** + `Retry-After: 10` + the connection card (`Connection lost` / `We could not reach the database` / `Try again` reloads the address); `POST /controllers/AuthController.php` (fetch) → **503** + `{"success":false,"message":"Connection lost. Try again in a moment."}`; restore → 200 |

## M. Connection-lost overlay (141)

| # | Scenario | Expected |
|---|----------|----------|
| 141 | The app loses its connection | the `offline` event — or any `fetch` that rejects with `TypeError` — raises `#connection-lost`: `role="alertdialog"`, `aria-modal`, z-index 110 over zen (100) and the intro (90), retry button focused; `online` or any live response hides it; Escape or **Keep working offline** acknowledges it so further failures stay quiet until the connection recovers (then it re-arms); **Try again** probes `session-status.php` and reloads on a live answer; the stylesheet carries both guards — `prefers-reduced-motion` kills the two entry animations, `@media print` hides the overlay with zen and the toast |

## Results — 2026-12-13 (refusal pages + connection card)

**4/4 pass** (138–141), verified end to end against the dev server now
run with `router.php`. A missing address answers 404 with the card and the
requested path in the lead (the bare host 302s to the landing, direct
`/public/404.php` gets the generic copy). The wrong-method refusal wears
both faces: signed-in `PUT /public/tasks.php` returns the 405 card with
`Allow: GET, POST, DELETE` under `Accept: text/html` and the byte-identical
`{"success":false,"message":"Method not allowed."}` under `Accept: */*`
(`controllers/TaskController.php` negotiates the same with `Allow: GET,
POST`; the auth flow's own `authErrorPage(405, …)` copy is untouched).
Breaking `dbname` for one round trip turned a browser hit into the 503
connection card with `Retry-After: 10` and a fetch into
`{"success":false,"message":"Connection lost. Try again in a moment."}`;
restore → 200. The overlay's state machine ran in Chrome: offline event
or dead-port fetch raises it (focused retry, `alertdialog`, z-index 110
over the landing), `online` or any live response hides it, Escape and
**Keep working offline** acknowledge it until recovery re-arms, **Try
again** probed `session-status.php` and reloaded into a clean page; both
stylesheet guards present (reduced-motion, print). Console carried only
the deliberate dead-port probe errors. Static battery after the change:
full `npm test` chain green (unit + smoke + rate-limit + 70 + 14,
`login_attempts` = 0), `php -l` / `node --check` ALL OK, CSS braces
1480/1480 balanced, `git diff --check` clean, integ01 0 tasks /
`seeded_tasks = 0`.

# Part 7 - the clock, the hourglass and the phone (scenarios 142-147, browser UI)

Three defects reported together and one smoothness pass: the drained
hourglass painted its sand over the glass outline, the zen overlay could
open blank, the landing's preview embed showed a frozen 25:00 below its
own fold, and the hot paths carried per-frame work (and two permanent
`will-change` layers) no running app needs. The landing also took its
first Craftwork reference pass. Driven in Chrome (DevTools protocol)
against `http://127.0.0.1:8000/public/` with pixel scans
(System.Drawing) wherever a screenshot could not be trusted.

## N. Hourglass, zen, preview (142-144)

| # | Scenario | Expected |
|---|----------|----------|
| 142 | Sand never leaves the glass | `public/index.php` gains `<clipPath id="hg-inner">` (the outline path) on `.hg-sand`; at `--hg-sm` 0.3 a row scan shows gold only inside the interior (y=361: gold x=232 within outline x=231..240; before: 230..241 over the stroke), and at 0.8/0.1/0 the heap and walls stay clipped; egg gold (`--acc` #C9962B) and every theme follow the same clip |
| 143 | Zen never opens blank | `startZen(..., skipWelcome=true)` unhides `#zen-stage` alongside hiding `#zen-welcome`; `window.__zen.start(25)` renders the flip clock (`24:59`, 5 digits, stage visible, hit-test lands on the clock), `__zen.leave()` closes it, and `__zen.clock()` still returns text for the suites |
| 144 | The preview is alive | the landing's iframe (src stays `index.php#dashboard`) scrolls itself to `#focus-timer` on `load` (+ a fonts-ready re-aim), so the clock card sits in view (y=154 in-frame); a decorative countdown ticks it (`24:42` -> `24:39` over 3.2s, `--hg-sm` draining) with no sound/scoring, guarded by `window.self!==window.top && !timerRunning && !document.hidden`; a real `#timer-toggle` click takes over (text matches `__focusTimer.state()` exactly, `24:16` == expected) and reset returns 25:00 |

## O. Smoothness and the phone (145-147)

| # | Scenario | Expected |
|---|----------|----------|
| 145 | Hot paths stop paying rent | `pumpHourglass` caches `.timer-hourglass`, the last-written `--hg-sm`/`--hg-sr`/`--hg-fill` strings (no `querySelector`/`getPropertyValue`/`matchMedia` per frame) and still eases (0.9987 -> 0.9980 while running); one shared `REDUCED_MQ` feeds `flipReduced()`; `will-change:transform` moves from the flipping leaves to the `.fd-leaf` base (flip animation `fdLeafTop` 0.16s still runs) and `.preview-window` keeps its layer only under `body.intro-active`; on phones/touch the sticky topbar drops its backdrop blur for a solid paper underlay (`backdrop-filter:none`, `::before` var(--paper)) |
| 146 | 390 / 820 / 1440 | phone: clock x=38 w=109 and hourglass x=310 both inside 390 (no horizontal scroll - `scrollLeft` stays 0; the +7 scrollWidth is fixed-element bookkeeping), zen clock fits (118..279), topbar blur off; 820: sidebar off-canvas (-260), clock 56..174, hourglass 243, side 353 - no overlap; 1440: clock 331..492, hourglass 704, side 958; hero CTAs inside the first viewport (y=588 < 900) |
| 147 | Craftwork reference pass | references studied: Amie (productivity calendar, floating note cards - the preview window's hard offset shadow already answers it) and the free live Atoks template (centered social-proof -> tight headline -> one CTA pair -> product visual; Inter Tight 900 palette deliberately not taken over the paper system); landing audit: single visible intro h1 (the other 11 are SPA sections behind the overlay), hover states present on nav links and chips, hero structure complies; one skill-driven refinement taken: `text-wrap:balance` on h1-h3 and `text-wrap:pretty` on p (hero still renders its two balanced lines; rotating phrase widths unchanged) |

## Results - 2026-12-14 (clock + hourglass + phone)

**6/6 pass** (142-147), verified in Chrome with System.Drawing pixel
scans wherever the screenshot pipeline could not be trusted. The sand is
now clipped to the glass: at `--hg-sm` 0.3 gold sits at x=232 inside the
outline's 231..240 (it used to paint 230..241 over the stroke), and
0.8/0.1/0 stay inside across themes and the egg's gold. Zen opens with a
clock instead of a blank stage: `__zen.start(25)` unhides `#zen-stage`,
renders `24:59` in five flip digits, the hit-test lands on the clock and
`__zen.leave()` closes it. The landing's preview embed aims itself at
`#focus-timer` after `load` (plus a fonts-ready re-aim), so the card
sits in view and a decorative countdown ticks it down (24:42 -> 24:39
over 3.2s, sand draining) - and a real toggle click takes over cleanly
(clock text equals `__focusTimer.state()` exactly, reset returns 25:00).
The hot paths stopped paying rent: `pumpHourglass` caches the element
and the last-written `--hg-sm`/`--hg-sr` strings, one shared
`prefers-reduced-motion` query feeds `flipReduced()`, the flip leaves
keep their compositor layer from the `.fd-leaf` base rule (the `.flipping`
animation still runs: `fdLeafTop` 0.16s), `.preview-window` only holds
its layer while the landing is alive, and the phone topbar drops its
per-scroll backdrop blur for a solid paper underlay. Responsive sweep:
390 (clock 38..147, hourglass 310, zen clock 118..279, no horizontal
scroll), 820 (sidebar off-canvas, clock 56..174, hourglass 243, side
353), 1440 (clock 331..492, hourglass 704, side 958, hero CTAs at
y=588 inside the fold). The Craftwork pass studied Amie and the free
live Atoks template, audited the landing (single visible intro h1,
hovers present, hero rhythm compliant) and took one skill-driven
refinement: `text-wrap:balance` on h1-h3, `text-wrap:pretty` on p.
Static battery after the change: full `npm test` chain green (54 unit +
28 smoke + 19 rate-limit + 70 + 14, `login_attempts` = 0),
`php -l` / `node --check` ALL OK, CSS braces 1485/1485 balanced,
`git diff --check` clean, integ01 0 tasks / `seeded_tasks = 0`.

# Part 8 - the 8-bit hourglass (scenario 148, browser UI)

The timer's hourglass was redrawn as the pixel hourglass from the user's
reference (Dribbble "Animated 8-Bit Hourglass" by J.R. Patten): full-width
end caps, stepped glass walls, a stepped neck and checker-dithered sand,
with the JS contract untouched (pumpHourglass still eases --hg-sm /
--hg-sr, is-flowing, the egg, all seven themes, and the print and
reduced-motion guards behave exactly as before). The smooth scaleY heaps
could not survive the dither (scaling squashes a pattern), so the art is
now fixed and the clips move instead: the top surface falls through a
drain clip (#hg-drain, a rect at y=10..36 scaled by
scaleY(var(--hg-sm)) with its bottom edge pinned) while the stepped pile
keeps its shape, both heaps fill from a static 2x2 checker
(#hg-dither, --acc cells on transparent), and the outline path itself
is the pixel silhouette - one path used as both the 3-unit miter stroke
and the clip (#hg-inner), drawn after the sand. Driven in Chrome
(DevTools protocol) with System.Drawing row scans over the pinned 42x68
element.

## P. The pixel hourglass (148)

| # | Scenario | Expected |
|---|----------|----------|
| 148 | The 8-bit hourglass drains without losing its pixels | structure: bars span the full 42px at rel rows 1..5 and 62..66, chamber walls 2px at x=106..107/134..135, shoulder steps at rel 20 and 27, neck walls at 115..116/125..126 (rows 29..43), flare at 44..47; states (gold row scans, egg session --acc #C9962B): sm=1 gold from row 11 (surface y=10) through the pyramid tip at 35, then a gap (stream off at sr=0) and the heap from 43; sm=0.3 surface at row 30 = viewBox 28.2 (= 36-26x0.3) with the solid 2px stream at rows 36..43 (sr=1); sm=0.6 surface at row 22 (= 20.4); sm=0 zero top gold, heap intact; sand never crosses ink at any row (neck gold 118..124 inside walls 115..116/125..126, chamber gold <=132 inside 134) and the checker leaves card gaps (gold counts below span widths); live path: #timer-toggle start eases sm 1.0000 -> 0.9987 -> 0.9973 with `is-flowing` on and sr flipping to 1 below the 0.998 threshold (clock 25:00 -> 24:58 -> 24:56), pause+reset returns sm 1.0000 / sr 0 / 25:00 / sessions 0; the preview iframe carries the same art (fill resolves to url(#hg-dither), its decorative pump draining at sm 0.9553); themes ride the vars (noir ink #131313 card #FFFFFF, glassy ink #2C2118 card #FFFAF2, egg gold over any accent); at 390px: clock 38..147, hourglass 311..353 on the same row without overlap, side panel stacked at y=644, no horizontal scroll; scenarios 128/129 expectations updated to the new mechanism (drain-clip matrix instead of the .hg-sand-top scaleY, dither cells instead of a solid fill) |

## Results - 2026-12-14 (the 8-bit hourglass)

**1/1 pass** (148), verified in Chrome with System.Drawing row scans at
--hg-sm 1 / 0.6 / 0.3 / 0 over the pinned element. The surface lands
exactly where the drain math says (28.2 for 0.3, 20.4 for 0.6), the
full state shows chamber + pyramid + gap + heap, the empty state shows
no top sand at all, every row keeps gold strictly inside the outline,
and the checker gaps are present throughout. The live path eases and
resets cleanly, the preview iframe runs the same art through its
decorative pump, the vars carry every theme checked, and the 390px
sweep has no overlap or horizontal scroll. Static battery after the
change: full npm test chain green (54 unit + 28 smoke + 19 rate-limit
+ 70 + 14, login_attempts = 0), php -l / node --check ALL OK, CSS
braces 1485/1485 balanced, git diff --check clean, integ01 0 tasks /
seeded_tasks = 0, landing console carries no errors or warnings.

# Part 9 - the zen loading badge (scenario 149, browser UI)

The zen welcome lost its three-dot mark for the loading badge from the
user's reference (Dribbble "A little loading" by Sam Revier): a ring
around a point-symmetric hourglass glyph - top bar, corner-to-corner
diagonal, bottom bar and a curl off each bar end, all in the theme's
--green - that squash-stretches on a 2.4s cycle. The circle breathes
wide (scale 1.16 x 0.74) then tall (0.74 x 1.16) while the glyph
flattens to a line at each extreme (scaleY crossing 0), rebounds
mirrored (scaleY -1 - the hourglass turning over; a 180 rotation would
be invisible on a point-symmetric mark, so the flip is a reflection)
and swells a touch past rest (1.1) before settling. The same badge
keeps loading behind the running clock as .zen-ghost: min(72vw,380px),
opacity .07, z-index -1, pointer-events none, so it paints under the
digits and never sees input. Both groups animate transform only, so the
compositor carries them through a whole session; the welcome still
auto-advances at 1.8s (Begin skips ahead), the reduced-motion guard
parks each group at its resting ring-and-glyph, and print still hides
the zen layer whole. The old .zen-mark / zenPulse rules are gone with
the markup - no stale references anywhere.

## Q. The zen loading badge (149)

| # | Scenario | Expected |
|---|----------|----------|
| 149 | The zen screens wear the squash-stretch loading badge | welcome: .zen-loader 76x76 above the eyebrow, .zl-ring/.zl-rib stroke var(--green) (#C2352B, the same red the eyebrow wears), badge on zlSquash and glyph on zlFlip; sampled over a cycle: badge scaleX 0.741..1.16 and scaleY 0.74..1.159 (wide then tall ellipse), glyph scaleY reaching -1 (full mirror), passing through ~0 at both squash extremes (collapse) and overshooting to ~1.09 (swell); flow: welcome auto-advances to the stage at 1.8s, Begin skips it, __zen.start(25) takes the skipWelcome path straight into a running 25:00 stage; stage ghost: .zen-ghost 380x380 at 1440 and 820 (min(72vw,380)), 281 at 390 (72vw), opacity .07, z-index -1, same zlSquash/zlFlip running behind the clock with the digits fully legible over it; reduced motion: matchMedia matches, both groups report animationName none with transform none (static ring + state-A glyph) while the ghost stays as a still watermark; viewports 390/820/1440: no horizontal overflow (scrollWidth = innerWidth), stage rows eyebrow -> clock -> bar -> hint -> leave stacked without overlap (390: y 326..538), ghost centered on the overlay; console carries no errors or warnings on welcome, stage or reload; print: .zen still display:none with the badge inside it |

## Results - 2026-12-14 (the zen loading badge)

**1/1 pass** (149), verified in Chrome through the DevTools protocol.
The welcome badge renders at 76px in the theme red and the transform
samples confirm the whole cycle - the badge hits both ellipses exactly
(0.741/1.16, 0.74/1.159), the glyph reaches the full mirror (scaleY
-1), collapses through zero at each extreme and swells to 1.09 on the
rebound, matching the reference's blink-and-flip. The 1.8s advance,
the Begin skip and the __zen.start(25) skipWelcome path all land on a
running stage; the ghost sits at 380px (281 at 390), opacity .07,
z-index -1, animating behind legible digits. Under reduced motion both
groups report animationName none with no transform, 390/820/1440 show
no horizontal scroll and no row overlap, and the console stays clean
through welcome, stage and a hard reload. Static battery after the
change: full npm test chain green (54 unit + 28 smoke + 19 rate-limit
+ 70 + 14, login_attempts = 0), php -l / node --check ALL OK, CSS
braces 1501/1501 balanced, git diff --check clean, integ01 0 tasks /
seeded_tasks = 0.

# Part 10 - date-reserved holiday themes (scenario 150, browser UI)

Every observance gets its own paper: assets/js/holidays.js (UMD,
PlanifyHolidays) carries 40 ids across the year - New Year, Epiphany,
Orthodox Christmas, Navruz, Holi, Rama Navami, Vaisakhi, Easter,
Orthodox Easter, Vesak, Qingming, Songkran, Chinese New Year, the
Lantern Festival, Raksha Bandhan, Janmashtami, Ganesh Chaturthi,
Mid-Autumn, Navratri, Diwali, Obon, Maha Shivaratri, Guru Nanak, the
Islamic New Year, Ashura, Mawlid, Ramadan, Eid al-Fitr, Arafah, Eid
al-Adha, Rosh Hashana, Yom Kippur, Sukkot, Chanukah, Purim, Pesach,
Shavuot, Halloween, Christmas and Kwanzaa - each with a start-end
window per year (Hebrew and Chinese tables, Drik Hindu/Buddhist dates,
exact Islamic tables with a Kuwaiti fallback, Julian computus for the
Orthodox Pascha) and a shortest-window rule for the days where two
overlap: Dec 26 wears Christmas, Feb 18 2026 wears Chinese New Year,
Apr 5 2026 wears Qingming. A synchronous script tag and three lines of
pre-paint JS on index, login and register set html[data-holiday] from
the local date before the first paint, honouring planify.holiday.skip.

In the stylesheet a pin re-derives every --v-* surface token from the
holiday colours, so a chosen design keeps its type and radius (Noir
stays 0px/Syne, Glassy 18px/Archivo) while the reserved surfaces win;
40 light and 40 dark palettes then set --paper/--card/--ink/--muted/
--rule/--h-acc, and one late rule funnels --h-acc into --acc so an
accent picked in Appearance loses only while the window holds. The
Design version row grows a locked .holiday-chip (#i-lock + name) that
reads out the reserved dates on click; touching any design, theme or
accent choice pauses today's window (skip = id:YYYY-MM-DD) and the
chip stays as the paused indicator. Static palettes only - the block
carries zero animation, so the existing reduce and print guards stand
unchanged.

## Q. Date-reserved holiday themes (150)

| # | Scenario | Expected |
|---|----------|----------|
| 150 | The app wears the reserved theme for the day it is | registry: PlanifyHolidays exposes 40 ids with active/describe/windowsOfYear; stubbed clock through the shipped pre-paint block: 2026-12-25 -> christmas, 2026-12-24 and 2026-12-26 -> christmas, 2026-12-27 -> kwanzaa (shortest window), 2026-02-18 -> cny (over ramadan), 2026-04-05 -> qingming (over easter), 2026-12-15 -> unset, skip `christmas:2026-12-25` -> unset on Dec 25 while Dec 24 still applies; active('2026-02-30') -> null; describe('christmas',2026) = 24-26 Dec 2026, describe('kwanzaa',2026) = Dec 26, 2026 - Jan 1, 2027; surfaces: christmas light --paper #F1F4EE / --ink #17221A / --acc #A8231C, dark --paper #0F1511 / --ink #F3F0E8 / --acc #E86A61, --vbg and --v-card-bg follow the holiday paper/card, --acc = --h-acc while held; ten sampled ids (diwali, eid_fitr, holi, rosh_hashana, navruz, chanukah, vesak, kwanzaa, halloween, purim) resolve to their exact palette in both themes; pin keeps the design's identity - noir + christmas stays --r 0px with Syne/Space Grotesk, glassy + christmas stays --r 18px with Archivo, both on christmas surfaces; chip: .holiday-chip sits under the seven design buttons with #i-lock, 623px wide at 1920 and 307px at 390, segment wraps, no overflow; click -> "Christmas - reserved 24-26 Dec 2026"; picking Glassy while held drops data-holiday, applies the design, stores `planify.holiday.skip = christmas:2026-12-15` and leaves the chip, which then toasts "... - paused today"; `__holiday` seam = {active, describe, apply, clear} and clear() never writes the skip; viewports 390/1920: no horizontal scroll, version buttons wrap 4+3 over the full-width chip; console carries no errors or warnings on app, login and register; the holiday block holds 0 animation/transition references, so reduced motion and print behave exactly as before |

## Results - 2026-12-15 (date-reserved holiday themes)

**1/1 pass** (150), verified in Chrome through the DevTools protocol.
The pre-paint block lifted straight out of login.php runs against a
stubbed clock and lands on christmas for Dec 24-26, kwanzaa for Dec 27,
cny for Feb 18 2026 and nothing at all for Dec 15 - and refuses the
skip key's date while still applying the neighbouring one. The light
and dark Christmas reads compute to the exact palette in the CSS, ten
more ids resolve identically in both themes, and the pin proves itself
both ways: Noir keeps 0px corners and Syne, Glassy keeps 18px and
Archivo, both wearing the pine paper. The locked chip wraps under the
design row at 1920 and at 390 with no overflow, reads out "Christmas -
reserved 24-26 Dec 2026", and after a design click the theme drops,
the skip lands in localStorage and the chip toasts the paused state
while staying visible. Landing, app, login and register consoles are
clean. Static battery after the change: full npm test chain green (88
unit + 28 smoke + 19 rate-limit + 70 + 14, login_attempts = 0), php -l
/ node --check ALL OK, CSS braces 1587/1587 balanced, git diff --check
clean, integ01 0 tasks / seeded_tasks = 0.

# Part 11 - the filling hourglass and the break chronometer (scenario 151, browser UI)

The bottom chamber finally takes the sand the top loses. --hg-fill
(1 - --hg-sm, written by the same pump, cached beside --hg-sm and
--hg-sr) drives a second clip, #hg-bot-fill: the pile's own stepped
silhouette reused as a clip path and scaled from the floor centre
(transform-box fill-box, origin bottom centre), so focus sand grows as
a mound - uniform scale keeps the slope and the centre line under the
neck, and the clip (never a transform on the sand itself, the same
bargain the drain clip made in part 8) leaves the 2x2 dither
pixel-crisp at every size. A break flips the pump's target to p=1, so
the glass rests full at the top while it counts, and is-flowing is now
focus-only. Four staggered 2x2 .hg-grain pixels ride the neck under
.is-flowing with the stream - the grains read as falling sand while
the solid line underneath keeps the connection the old art had - and
their base opacity is 0, so the reduce guard's new
animation:none line hides them outright.

The break becomes a chronometer: renderTimer shows
timerDuration() - timerLeft while mode is break, so the digits count
up from 00:00 toward the break's length and finishSession ends the
block at the deadline exactly as before (focus still counts down; the
last painted second is length-1 on both, and the toast plus state
text remain the end signal). #timer-chrono ("Chronometer", --acc on
--rule-2, --r, uppercase, hidden outside a break) sits in
.timer-state, and #timer-time's aria-label swaps between "Time
remaining" and "Break time elapsed".

The seven surveyed libraries were revisited for this pass: Magic UI
(number-ticker, particles, dither), Animate UI (counting-number),
Componentry (lens-clock), BoardUI (use-count-up, progress), Spectrum
UI (arihantcodes/spectrum-ui), Motion UI (foundation/motion-ui) and
Designeer (still unreachable - its site answers 500 and no repo
carries the name). What they agree on - count-up direction for elapsed
time, zero-padded fixed-width digits, reduced motion as a first-class
path, theming through custom properties - the timer already does;
their spring easings (stiffness 90 / damping 50) were deliberately
not adopted, because sand must not overshoot its level, so the
gap*0.16 approach stays, and the wall-clock deadline beats their
setInterval-from-now ticks. Magic UI's Bayer dither is the same idea
as #hg-dither's 2x2 checker at a smaller matrix, which is why the
pattern itself was left alone.

## R. The filling glass and the chronometer (151)

| # | Scenario | Expected |
|---|----------|----------|
| 151 | The bottom fills, the break counts up | markup: `clipPath id="hg-bot-fill"` reuses the pile silhouette as `#hg-bot-reveal`, four `.hg-grain` rects, `#timer-chrono` inside `.timer-state`; focus idle: `--hg-fill 0.0000`, bot `matrix(1,0,0,0,0,0)`, grains `opacity 0` / `animation-name none`, pill hidden, aria "Time remaining"; frozen deadline at `left 1100`: `--hg-sm 0.7333` = top `scaleY(0.7333)` and `--hg-fill 0.2667` the exact complement, bot `matrix(0.6,0,0,0.6,0,0)` at `left 600` (uniform scale, `transform-box: fill-box`, origin `13px 18px` = floor centre), the mound grows on the floor with the dither undistorted, `.hg-grain` runs `hgGrain` with `.18s/.36s/.54s` stagger; `is-flowing` = running && focus && `left>0`, so stream and grains stop the moment the mode flips; break: pill visible, clock counts up (`00:00` -> `00:08` while `left` 300 -> 292), aria "Break time elapsed", sand rests full-top (`1.0000`/`0.0000`, identity top matrix, `animation-name none`); auto-end: a fast-forwarded deadline fires `finishSession` at 0 (sessions 1, mode break, toast), and `__focusTimer.finish()` on a running break toasts “Break over — ready for another focus block”, returns focus `25:00` with the pill hidden; reduce: mq true, grain and stream both `animation-name none`, the snap trail reads `0.7333 -> 1.0000` in one frame with `--hg-fill` following; versions: noir light pill `#C2352B` at `--r 0px`, glassy dark pill `rgb(31,111,80)` at `--r 18px` with a translucent rule border, egg gold still scoped to `html.egg-found`; 1920 and 390: the state row never overflows (157 px focus / 284 px break at 390), hourglass 42 px, console carries only the pre-existing `profile.js` / guest-mode logs |

## Results - 2026-12-15 (filling hourglass + chronometer)

**1/1 pass** (151), verified in Chrome through the DevTools protocol.
The bottom clip holds the pile's own silhouette, so the measured
matrices tell the whole story: top `scaleY(0.7333)` against bottom
`matrix(0.6,0,0,0.6,0,0)` with `--hg-fill` the exact complement of
`--hg-sm` at every sampled second, the mound sitting on the floor
centre with its checker cells undistorted, and the four grains
staggered through the neck while focus runs. The chronometer counted
`00:00 -> 00:08` as `left` fell 300 -> 292 with the glass pinned full
at the top and nothing flowing, a fast-forwarded deadline ended the
block itself through `finishSession`, and `finish()` on a running
break returned focus 25:00 with the pill collapsed. Under reduced
motion both stream and grains report `animation-name: none` and
`--hg-sm` jumped `0.7333 -> 1.0000` in a single frame with the fill
following it. The pill wore noir's `#C2352B` at 0px corners and
glassy-dark's green at 18px, the egg's gold still scoped to the timer
alone, the row fit 1920 and 390 (157 / 284 px) without overflow, and
the console stayed at its two pre-existing logs. Static battery after
the change: full npm test chain green (88 unit + 28 smoke + 19
rate-limit + 70 + 14, login_attempts = 0), php -l / node --check ALL
OK, CSS braces 1600/1600 balanced, git diff --check clean, integ01 0
tasks / seeded_tasks = 0.

## S. The task menu, three banners and a verification code (152)

| # | Scenario | Expected |
|---|----------|----------|
| 152 | Full action menu, three customisable banners, e-mail verification, refreshed numbers | task menu: every card and table row carries a `task-dots` button (`data-task-menu`) opening the shared `#task-menu` popover (role=menu) with Edit / Mark complete / Duplicate / Move to column… / Delete, state-aware (a Completed card offers "Move back to To do" with `#i-refresh`, the current status chip disabled), clamped to the viewport, Escape/arrows/Tab/focusout handled, focus returned to the trigger, item-stagger animation off under reduce and print; the column-head `+` (`data-column-menu`) opens `#task-modal` preset to that status; deletes undo from the toast and go through `taskApi` for members, local insert for the guest demo; banners: profile banner swatches = aurora/sunset/ocean/violet/mono/forest/rose/none (8) + dashboard row = forest/ocean/sunset/violet (4), twelve inert `banner-swatch` buttons total, uploaded cover (`#banner-image-input`, JPG/PNG ≤ 4 MB, base64 `banner` column, `getimagesizefromstring` server-side) previews then single-field POSTs like the avatar, persists over reload through `applyProfileToForm(p.banner)` and clears back to the gradient; sidebar "Stay on track" card reads `CORE.weekReview` through `renderSidebarCard` (same source as the Insights ring), bar starts at `0%`, custom message from Appearance supports `{pct}` (a literal `%` after the token does not stack), and the card auto-hides after 40 s with a transition fade, remembered in `sessionStorage` so a same-tab reload stays hidden; dashboard banner (`#dash-banner`) renders from localStorage (toggle + message + 4 gradient swatches) above the greeting; email verification: register lands on `verify.php?registered=1`, login of an unverified account 302s to `verify.php`, wrong code 401 "That code is not correct", correct code → `index.php#dashboard`, 6-digit code bcrypt-hashed with 10-min expiry / 5 attempts / 30 s resend cooldown, `@mail()` best-effort with the plaintext parked in-session when mail fails; a first visit seeds the board from `starterTasks()` in `models/Task.php` (guarded by `users.seeded_tasks`, transactional) for both TaskController and tasks.php, and the demo seeds anchor to the page-load day; auth error pages link with `../public/…` because the browser sits on `/controllers/AuthController.php` (a bare `login.php` href 404'd) — "Back to sign in", "Back to registration" and "Continue as guest" all land; numbers: guest demo = 6 cards / 4 meetings / 40 % (2/5) / focus 0.4 h, a fresh member seeds the same shape at 40 %; reduced motion: page fade `none`, menu animation `none`, sidebar transition `1e-05s`, metric count-up lands final immediately |

## Results - 2026-12-15 (menu, banners, verification, numbers)

**1/1 pass** (152), verified in Chrome through the DevTools protocol.
Every menu action was clicked end-to-end (edit, complete, duplicate,
move, delete + undo, column preset, keyboard dismiss with focus
returned), the cover image round-tripped upload -> server (312 KB
data URL) -> reload -> clear, both localStorage banners survived a
reload with the `{pct}` token rendering `40%` not `40%%`, and the
40-second hide fired at exactly 40 s with `sessionStorage` keeping it
down on reload. The verification flow was walked live (wrong code 401,
correct code lands on index, unverified login gated to verify.php).
The QA sweep hit all 11 routes (active), dashboard controls (create
task -> board -> delete via menu, timer 45 min start/pause/reset,
view-calendar, agenda arrow), Tasks toolbar (search, priority filter,
list/board toggle), Insights refresh, Calendar month nav, every
Appearance control (7 versions, accents, density, text size, theme,
sounds, notifications), profile save/discard, and the friend's four
pages (booking filters, offers tabs, messages empty state, 8 availability
toggles) with the console at its two pre-existing logs only. Bugs
found and fixed along the way: `{pct}%%` double percent, a duplicated
Monochrome swatch, and the 404-ing error-page links. Static battery
after the change: full npm test chain green (88 unit + 28 smoke + 19
rate-limit + 70 + 14), php -l / node --check ALL OK, CSS braces
balanced, git diff --check clean.

## T. The installable shell and the booking upgrades (153–154)

| # | Scenario | Expected |
|---|----------|----------|
| 153 | Planify installs and opens offline | `manifest.json` + `sw.js`: registration inline at the bottom of `index.php`, guarded (`'serviceWorker' in navigator`, http(s) only, `.catch(()=>{})`); worker installs, activates and controls the page at scope `/public/`, `skipWaiting` + `clients.claim` on activate, any older `VERSION`'s cache deleted on activation; three lanes — navigations network-first and cached only when `search === ''` (a `?z=`/`?registered=1` URL is never stored, so the pages cache cannot grow without bound), static assets (css/js/icons/fonts/grain/manifest) stale-while-revalidate, and every `.php` path plus every non-GET request passes straight through (a cache in front of `tasks.php` would show a stale board and swallow writes); with the network cut the shell still renders hero and nav intact, `planify.css` answers 200 from cache while `session-status.php` correctly fails (`ERR_INTERNET_DISCONNECTED` — the API lane is never cached), an uncached page (`login.php`) falls back to the cached shell, and the first online request repopulates; console carries only the pre-existing `PROFILE.JS IS RUNNING!` / guest-mode logs; smoke +2 checks (sw.js serves with a fetch handler, manifest serves `display: standalone`) |
| 154 | The picker knows your calendar and the meeting asks for a review | conflict-aware slots: a slot is one hour, and anything of the member's that overlaps it greys the slot out (`.slot.busy`, `disabled`, opacity .6) and says what sits there — `busy · meeting` for a local calendar meeting, `busy · booking` for a real appointment from `AppointmentController` (`MY_APPOINTMENTS`, cached from the last `loadBookings`, both sides, `cancelled` excluded), with the full reason in `title` (`Taken — your meeting “Project sync” with Meryem Alaoui`); boundary arithmetic is exact (a 10:00–11:00 meeting does not block an 11:00 slot, a 14:00 one does block 14:30); a selected slot that goes busy while the picker is open is deselected before render, a `disabled` slot cannot be picked, and the Confirm button stays disabled; tasks are all-day so they never disable a slot — they render as a note under the grid (`You have 1 task due this day.`) and the date strip flags busy days with a `.day-dot`; the offer dialog gets the same treatment live: typing `2026-12-20 11:00` under the availability hint raises `That hour is already taken — your appointment “Physics coaching”.`, half past still clashes, a free hour and unparseable text clear the line, and the server keeps the final say; review flow: a confirmed **past** client appointment shows `Leave a review` (a future one shows neither review nor rate), `ratings.php?mine=1` learns which services are already rated so the button reads back as a `Rated 4/5` pill, the dialog carries a five-star row (`aria-pressed` follows the number input both ways) plus an optional comment box, POST `ratings.php` with `{serviceId, score, comment}` stores both (unique key `uniq_rating` makes it an upsert), the toast reads `Review posted — average 4`, and the state survives a reload; smoke +3 checks (member `?mine=1` → 200 with a `mine` array, provider-less read still 400, guest `?mine=1` → 401) |

## Results - 2026-12-17 (installable shell, conflict-aware booking, reviews)

**2/2 pass** (153, 154), verified in Chrome through the DevTools protocol.
153: the worker went active and controlled the page, both caches filled
(`-pages`: index.php; `-static`: css, the five JS files, grain, icon,
manifest), and with the network cut the shell rendered intact while
`planify.css` answered 200 from cache and `session-status.php` failed on
purpose — then recovered online. One gotcha found on the way: the
stale-while-revalidate lane served the pre-edit `planify.js` on the first
reload of this session; `caches.delete()` + a bypassing reload fixed it,
and the update path is exactly the byte-diff on `sw.js`. 154: as a guest,
M3's 11:00 slot on the seeded meeting day was disabled with
`busy · meeting` (09:30 still free, 14:30 clashed on the next day, the
10:00→11:00 boundary clean), five day-dots and the due-task note showed;
signed in as `tester2` the real 2026-12-20 11:00 appointment greyed the
same hour with `busy · booking`, the future row offered only Cancel while
the past one already read `Rated 5/5`, and the offer dialog warned on
11:00 and 11:30 but not 09:00; as `smoketester` (fixture appointment
removed again afterwards) the review dialog opened with 5 stars, the
4th star set the input to `4` and moved `aria-pressed`, the comment
round-tripped into the `ratings` row, the toast read
`Review posted — average 4`, the pill replaced the button, and a reload
kept it via `?mine=1`; console stayed at its allowed logs only, 390 px
showed no horizontal overflow, and the fixture cleanup restored
ratings = 4 / appointments = cancelled 1, confirmed 5, pending 1.
Static battery after the change: full npm test chain green (88 unit +
41 smoke + 19 rate-limit + 70 + 14 = 232 checks, 0 failures), invariants
`integ01` clean and `login_attempts` = 0, php -l / node --check ALL OK,
CSS braces balanced, git diff --check clean.

# Part 12 - collaboration shell, honest numbers and the booking page (scenarios 155–162, browser UI)

## U. The collaboration surfaces (155)

| # | Scenario | Expected |
|---|----------|----------|
| 155 | Shared lists, comments, mentions and badges live in the shell | sidebar shared lists open `#group-modal` (`#group-create-form` with an 80-char name, `#group-manage` carrying `#group-members`, the `#group-invite-form` by username, `#group-leave-btn` and `#group-disband-btn`), and picking a list filters the board to its cards; the task menu's Comments item (`data-tm="comments"`, `data-tm-comments` count) opens `#comments-modal` → `#comments-list` plus `#comment-form` (`#comment-body` accepts @username, `#comment-attach-btn` → `#comment-file-input` for images/pdf/text with a chip preview) and posts without a reload; the create-task modal carries the hidden `#new-task-group-field` / `#new-task-group` shared-list select that appears once a list exists; `#page-messages` wears `#mention-wrap` → `#mention-bar` / `#mention-count` (unread pill, cleared by opening the thread) and `#mention-menu` autocompletes real usernames and never yourself, while sending appends to `#chat-thread` with no page refresh; insights wears `#badge-shelf` — the eight-badge catalogue claims against `badges.php` and a server-checked badge refuses a self-reported claim; guests are 401 on groups / task-comments / badges / messages APIs and the collab chrome never appears for them; console stays at its allowed logs only; smoke grew to 108 checks across shared lists, comments with attachments, badges, mentions and sign-out |

## V. The dashboard tells the truth (156)

| # | Scenario | Expected |
|---|----------|----------|
| 156 | The dashboard shows only numbers it can count | the static demo values are gone: `12 / 18` + `↑ 18% this week` with the `YK/SA/+2` avatar stack became `0 / 0` + `#completed-note` "From your board", `14.5 hrs` became `0.0`, `82%` became `0`, `4 upcoming` / `Next in 45 min` became `0` / `Nothing booked yet` — all refilled at boot from the signed-in board (live read after the battery: `2 / 8`, productivity `25`, focus `0.0`); the hardcoded date strip (MON 10–FRI 14) and the fake timeline events were emptied in the markup and are now painted by `renderDashboardAgenda()` — five real days from today, and `renderDashboardTimeline()` shows the selected day's real meetings plus non-completed deadlines or the honest empty state (`Nothing scheduled on Saturday 19 December — This day is free` with an Add-a-task CTA that opens `#task-modal` pre-filled with that day); Insights renders with empty history and no `NaN`; the focus localStorage keys are versioned to `.v2` (`planify.focus.mins.v2`, `planify.focus.days.v2`, `planify.focus.sessions.v2`) so a stale demo seed under the old keys can never resurrect 14.5 hrs — bases are 0, `FOCUS_DAYS_SEED=[]`, and `CORE.focusStats` copes with no history at all; the share card reads the same real numbers |

## W. Sidebar, calendar and the booking page (157–159)

| # | Scenario | Expected |
|---|----------|----------|
| 157 | The sidebar scrolls instead of clipping | `.sidebar{overflow-y:auto;overscroll-behavior:contain}` with `.sidebar>*{flex:none}` — on a short viewport the nav scrolls inside itself: no clipped entries, no page-level scroll jump chasing the sidebar |
| 158 | Completed tasks leave the calendar | every task-event builder filters `t.status!=='Completed'` — `buildCalendar`, `renderAgenda`, `renderWeek`, `buildICS` and `dayHasEvents`; verified with a task due 2026-12-19: its chip sits in the month grid and day cell, then `taskApi('update', …status:'completed')` removes it from the grid, the day cell, the agenda (`Nothing scheduled`) and `buildICS()` reports `icsHasTask:false` |
| 159 | Book A Meeting is a real marketplace | the page is renamed to `Book A Meeting` (`#page-booking[data-title]`, its h1, the nav label, the palette entry and the feature h3); the chips `data-chip=all / instant / approval` filter the real published offers — `loadOffers()` feeds `renderProviders(filteredProviders())`, verified counts 5 / 4 / 1; `#provider-search` narrows the grid (a matching term leaves 1 card, a miss shows the "No offers match" state); three distinct empty states: a guest sees "Sign in to see who's bookable", a signed-in account with nothing published sees "Nothing published yet", and offers filtered out by chip or search see "No offers match"; booking end-to-end works — a provider's DB availability renders Friday slots 14:00–17:00, confirming writes `appointments_id 26` (service 7, student 3, `2026-12-18 14:00:00`, confirmed) and the bookings list goes 3 → 4; the share card shows `#share-link-text` |

## X. Availability, the landing links and the photo/banner controls (160–162)

| # | Scenario | Expected |
|---|----------|----------|
| 160 | Availability edits persist and the booking link is yours | changing a day's hours survives a reload (provider row 176 came back 10:30–17:45); the "Add time slot" modal really saves — `create_availability` / `update_availability` keyed by weekday (row 177 = dow 6, 13:00–15:00); availability is keyed by the provider's **user** id, not the offer id: `providersFromOffers()` carries `providerId`, `loadProviderAvailability(selectedProvider.providerId)` fetches it, and a guest or missing id resets `providerAvailability=[]` and re-renders so the summary never sticks on "Checking…"; `bookingHandle()` / `bookingUrl()` render `planify.ma/<handle>` in the share card with the copy button gated on sign-in |
| 161 | The landing sends people to the auth pages | the guest intro nav reads Features / Preview / **Log in** (`login.php`) / **Sign up** (`register.php`); `data-enter-app` is gone from the nav while the hero CTAs keep theirs; signed in, both auth links compute to `display:none` through the auth-visibility CSS — verified in the DOM: both links present but hidden, and no `[data-enter-app]` anywhere in the nav |
| 162 | Photo and banner: change, resize, delete | one `.tri-choice` row (Change / Resize / Delete) per asset; Resize and Delete only render when `currentAvatarUrl()` / `currentBannerSource()` say there is something to resize or delete; the avatar crop saves into `users.avatar` server-side and Delete clears it; the banner bake is 1600×400 (4:1) with resize-stage math `100% 200%` for the 2:1 crop, Save writes the base64 `banner` (8499 chars) after `clearStoredBannerFile()` (DELETE on `BannerController`) so a stale `banner_path` can never shadow it, and Delete clears the DB row so the gradient returns; the old controls (`#banner-image-pick`, `#banner-image-clear`, `#upload-banner`, `#remove-banner`, `#banner-input`) are absent from the DOM; CSS gained `.tri-choice` and `.banner-stage` (braces 1779/1779) |

## Results - 2026-12-18 (collaboration shell, honest dashboard, booking, auth links, photo/banner)

**8/8 pass** (155–162), verified in Chrome through the DevTools protocol
after deleting both service-worker caches (`planify-v1-pages`,
`planify-v1-static`) and reloading with `ignoreCache`. The console on the
clean reload carried only the allowed pre-existing logs
(`PROFILE.JS IS RUNNING!`, `Logged-in user:`) — zero errors and warnings.
The live dashboard read `2 / 8` completed with productivity `25`, focus
`0.0`, appointments `0 — Nothing booked yet`, the agenda strip held five
real days and its timeline said `Nothing scheduled on Saturday 19
December`; the booking grid held 5 provider cards under the
all/instant/approval chips with the h1 and `data-title` both reading
`Book A Meeting` and the share link at `planify.ma/smoketester`; the
landing links were present but `display:none` while signed in. 157 was
verified at a 390 px viewport, 158 by flipping a real task to completed
and watching the chip vanish everywhere including `buildICS()`, and 162
by the full avatar set → resize → delete and banner change → resize →
save → delete round-trips.

Static battery after the change: full npm test chain green (88 unit +
108 smoke + 19 rate-limit + 70 scenarios + 14 creator = **299 checks, 0
failures**), `invariants.php` reports `integ01` banned=0 / tasks=0 /
seeded_tasks=0 and `login_attempts` = 0, `clean-smoke-badges.php` ran
(4 smoke badge rows removed, 3 left for other accounts), php -l /
node --check ALL OK, CSS braces 1779/1779, `git diff --check` clean.

Two gotchas found on the way:

1. **Node's fetch died on the big gzipped asset.** Once `planify.js`
   grew past these edits, its gzip body (88,666 bytes on the wire; the
   pre-edit file was 78,004) started tripping an assertion inside Node's
   bundled HTTP client (`assert(!this.paused)` when a `Connection: close`
   socket ends while the body parser is draining) — the bytes on the wire
   were complete and valid (gunzip → exact file size, Chrome unaffected),
   but the uncaught assertion killed the e2e process mid-run. Identity
   encoding passes 10/10, gzip fails 10/10, so all four e2e fetch helpers
   (smoke, rate-limit, scenarios100, creator-scenarios) now send
   `accept-encoding: identity`. Browsers and production keep the gzip
   path; no test ever pinned an encoding header.
2. **The creator passwords are not the member password.**
   `creator-scenarios.js` wants `PLANIFY_CREATOR_GUSNAM_PASSWORD`,
   `PLANIFY_CREATOR_M3_PASSWORD`, `PLANIFY_CREATOR_PARAMOS_PASSWORD`,
   `PLANIFY_TEST_MEMBER_USERNAME` (scenariotester), `PLANIFY_TEST_MEMBER_PASSWORD`
   and `PLANIFY_PHP`; the three creators hold distinct credentials, not
   `Testpass1!` — the values live in commit `1e9ec01`'s scenario header
   (deliberately removed from HEAD) and were re-verified against the
   stored hashes before this run.

# Part 13 - merging origin/main's hardened banners and OAuth callbacks (scenarios 163–164, browser UI)

`origin/main` gained `5072739` ("Add secure animated GIF/WebP banners and
harden OAuth callbacks for PHP 8.5", by Mohamed Hachim ZERROUKI) while
local main held the collaboration work. The merge touched the same
banner surfaces as the tri-choice redesign, so the two features were
adapted into one flow rather than one burying the other: **Change now
rides the new hardened upload pipeline** (server capability check,
type/size/dimension validation, preview with the animation toggle,
multipart POST to BannerController), **Resize keeps the crop stage**
(drag + zoom, baked 1600×400) and **Delete still clears both storage
routes**. The `#banner-modal` hosts both faces behind one Save button —
`setBannerModalMode('preview'|'crop')` shows exactly one, and each face
clears the other's pending state so the two `#banner-apply` handlers can
never both fire.

## Y. The merged banner pipeline (163)

| # | Scenario | Expected |
|---|----------|----------|
| 163 | One tri-choice, two write routes, zero dead controls | `#banner-input` (the id `updateBannerCapabilityUI` drives) carries `accept="image/jpeg,image/png,image/webp,image/gif"` at rest and was narrowed live to `image/jpeg,image/png,image/webp` once the caps GET reported Imagick missing; `#banner-upload-hint` was rewritten live to the caps text ("…Animated GIF/WebP requires Imagick or ImageMagick 7 on this server"); the old `#upload-banner` / `#remove-banner` / `#banner-image-input` are absent and their IIFE is relaxed (`if(!input||!previewImg||!applyBtn)return`) so it runs without them; browser round-trip as smoketester: a 2400×1260 PNG picked through Change opens the preview face (title "Preview custom banner", meta "Static banner · 2400×1260 px · 426 KB", crop face hidden) → Save uploads multipart and the banner shows from `banner.php?u=8&v=<random>` with `has-custom` and all three verbs visible → Resize opens the crop face (title "Position your banner", stage painted with the file, preview hidden) → Save bakes `data:image/jpeg` (108,928 chars) into `--banner-img`, removes `has-custom`, and the server reports `banner_path: null` (the file really was deleted first) → Delete removes the var, `dataset.image`, and both server fields (`banner_path: null`, `banner: null`), hiding Resize/Delete again; console stayed at its allowed logs through the whole flow |
| 164 | OAuth callbacks are query-free and hardened | `oauth-callback-google.php` / `oauth-callback-microsoft.php` reject an invalid state with 302 → login.php without touching the query string; `oauth-start.php` answers 302 when unconfigured; `OAuthLinkController` reports `schemaReady`, refuses POST without CSRF (403) and a wrong current password (403); `Role.php` keeps the creator gates intact through the merge; server suites green: `tests/e2e/oauth-banners.js` **27/27** (caps 401/200, no-CSRF 403, SVG polyglot 400, randomized filenames, hardened proxy headers, animated GIF fail-closed 503 without Imagick, DELETE + 404, six built-in themes) and `tests/php/oauth-and-banners.test.php` **45/45** against a freshly created disposable `planify_unit_tmp` (base `planify.sql` + `migrate.php --apply` all ADOPTED), including RS256 ID-token verification, pixel-budget bomb rejection and the explicit-consent linking rules |

## Results - 2026-12-18 (merge of 5072739)

**163–164 verified in Chrome** after deleting both service-worker caches
and reloading with `ignoreCache`; console carried only the allowed
pre-existing logs. Adaptation notes: the merge conflicts were
`planify.js` (4 hunks: the `banner_animated` flag on profile load, plus
three inside `applyCustomBanner`) and `index.php` (2: the cover controls
and the `#banner-modal`) — profile load now does
`applyCustomBanner(customBanner, Boolean(p.banner_animated))` **and**
keeps the base64 fallback line, and `.pp-banner.has-custom .pp-banner-layer{display:none}`
is what keeps a stale base64 var invisible behind an active file until
Delete clears it. `composer install` was run (the PHP suite requires
`vendor/autoload.php`; `firebase/php-jwt` v6.11.1), `vendor/` stays
gitignored.

Battery after the merge: **299/299** main chain (88 unit + 108 smoke +
19 rate-limit + 70 scenarios + 14 creator) **+ 27 oauth-banners e2e +
45 PHP = 371 checks, 0 failures**; `invariants.php` integ01 clean,
`login_attempts` = 0; `php -l` all changed files OK, `node --check`
OK, CSS braces 1785/1785, `git diff --check` clean.

## Z. Lag, layout and the sidebar collapse (165)

| # | Scenario | Expected |
|---|----------|----------|
| 165 | The app boots quiet and the rail folds | **Lag:** the five render-blocking Google Fonts stylesheets in `index.php` / `login.php` / `register.php` / `verify.php` became one combined `css2` request (9 families, verified 200 with every `@font-face`), and the three `planify.css` `@import`s were merged to the identical URL so standalone pages pay one serial trip instead of three; `checkSessionStatus()` is memoised, so the guest check at the top and the auth bootstrap at the bottom share one probe (9 boot requests: session at 663 ms, then data loads staggered 37-439 ms apart through a serial queue instead of ~12 same-tick fetches each queueing ~1.3 s behind the single-threaded `php -S`); `openPage` looks its chrome elements up before any class write and page switches land with `behavior:'instant'` instead of animating under `html{scroll-behavior:smooth}` - ForcedReflow **553 ms -> 166 ms** over a five-hop session, CLS 0.00, console down to exactly the two allowed logs (one `Logged-in user`, was two). **Layout:** a sweep of every `.page` at 1710/820/580/500 px reports zero document overflow and zero elements past the viewport (the only inner scroller is the calendar `month-grid` at `min-width:700`, by design; `.pp-banner-layer` excluded as the intentional drift layer); `.pp-grid>*{min-width:0}` + `.field-hint{overflow-wrap:anywhere}` pin the settings right rail - `#banner-upload-hint` wraps at 170 px / 5 lines inside its rail with `right=1620 < innerWidth=1710`. **Collapse:** `#sidebar-collapse` sits in the new `.sidebar-head` beside the brand and flips `html[data-sidebar]` between `expanded` and `collapsed`, persisted in `localStorage` and applied by the head script before first paint (no jump on reload, verified across `ignoreCache` reloads); desktop rail 260 -> 84 px with `.main{margin-left}` following, labels visually-hidden (not removed, so links keep their accessible names) with a native `title` tooltip per nav item, `aria-expanded`/`aria-label`/`title` all re-synced on toggle, nav hover translate and the promo card suppressed, `.user-mini` re-gridded to avatar+button and its 196 px menu re-anchored to `left:0` so it opens into the page instead of off-screen; at <=820 px the button is `display:none` and the hamburger drawer is untouched (opens at 260 px with the overlay, closes on nav, `main` margin stays 0) - and the collapsed state stays inert down there. Reduced-motion and print both strip the new transitions.

## Results - 2026-12-19 (lag, layout, collapse)

**165 verified in Chrome** after an `ignoreCache` reload: 1 font CSS
request, 9 boot requests staggered serially, one session log, forced
reflow 166 ms over 5 page hops, collapse/expand round-trip measured
(260 -> 84 px, `aria-expanded` flips, `planify.sidebar` persisted,
state restored before paint on reload), drawer + hamburger untouched at
580 px, zero overflow at every breakpoint, `#banner-upload-hint` wraps
inside its rail.

Battery: **299/299** main chain (88 unit + 108 smoke + 19 rate-limit +
70 scenarios + 14 creator) **+ 27 oauth-banners e2e + 45 PHP = 371
checks, 0 failures**. Note: the PHP suite's first run failed 12 checks
on stale rows left in the disposable `planify_unit_tmp` ("account
already exists" / "Account not found"); recreating it fresh (base
`database/planify.sql` + `migrate.php --apply`, all ADOPTED) restored
45/45 - front-end changes were not implicated. Invariants: `login_attempts`
= 0 rows, `integ01` banned=0 / seeded_tasks=0 / tasks=0. `node --check`
OK, `php -l` on all changed PHP OK, CSS braces 1818/1818,
`git diff --check` clean, console carries only `PROFILE.JS IS RUNNING!`
and `Logged-in user:`.
