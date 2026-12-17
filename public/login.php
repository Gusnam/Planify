<?php
require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';
planifyStartSession();
planifySendSecurityHeaders(true);
$csrfToken = planifyCsrfToken();
$cspNonce = planifyCspNonce();
$oauthFlash = oauthConsumeFlash();

// One page load = one visit on the creator dashboard (deduped per minute)
require_once __DIR__ . '/../models/Traffic.php';
logTraffic('login');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <title>Sign in — Planify</title>
  <meta name="csrf-token" content="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="manifest" href="manifest.json">
  <!-- Fonts are declared here as well as @import-ed inside planify.css: the
       @import can only start after the stylesheet has downloaded, which
       serialises four round trips before first paint. These links start
       immediately, and the identical URLs mean the @import resolves from
       cache instead of fetching again. -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&amp;family=Fraunces:opsz,wght@9..144,600;9..144,700&amp;display=swap">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700&amp;family=Plus+Jakarta+Sans:wght@600;700;800&amp;display=swap">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&amp;family=Space+Grotesk:wght@400;500;600;700&amp;family=IBM+Plex+Sans:wght@400;500;600;700&amp;family=IBM+Plex+Mono:wght@500;600;700&amp;family=Outfit:wght@400;500;600;700;800&amp;display=swap">
  <link rel="stylesheet" href="assets/css/planify.css">
  <script src="assets/js/holidays.js"></script>
  <script nonce="<?= htmlspecialchars($cspNonce, ENT_QUOTES, 'UTF-8') ?>">
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem('planify.theme')||'light';
    d.dataset.theme=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
    /* per-mode accent palette: light and dark each keep their own saved choice */
    d.dataset.accent=localStorage.getItem('planify.accent.'+(d.dataset.theme==='dark'?'dark':'light'))||localStorage.getItem('planify.accent')||'green';
    d.dataset.density=localStorage.getItem('planify.density')||'comfortable';
    d.dataset.textsize=localStorage.getItem('planify.textsize')||'default';
    /* date-reserved holiday theme (assets/js/holidays.js) — same window as the app */
    var n=new Date(),pd=function(x){return(x<10?'0':'')+x};
    var iso=n.getFullYear()+'-'+pd(n.getMonth()+1)+'-'+pd(n.getDate());
    var hol=window.PlanifyHolidays&&PlanifyHolidays.active(iso);
    if(hol&&localStorage.getItem('planify.holiday.skip')!==hol.id+':'+iso)d.dataset.holiday=hol.id;
  }catch(e){}})();
  </script>
</head>
<body class="redirect-body">
  <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
    <symbol id="i-arrow-r" viewBox="0 0 24 24"><path d="M4.5 12h15M13.5 6l6 6-6 6"/></symbol>
    <symbol id="i-microsoft" viewBox="0 0 24 24"><path d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z"/></symbol>
    <symbol id="i-google" viewBox="0 0 24 24"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.19-1.79 4.13-1.15 1.15-2.93 2.4-6.05 2.4-4.83 0-8.6-3.89-8.6-8.72s3.77-8.72 8.6-8.72c2.6 0 4.51 1.03 5.91 2.35l2.31-2.31C18.75 1.44 16.13 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.27-1.17 8.37-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05H12.48z"/></symbol>
  </svg>
  <main class="auth-card">
    <a class="brand" href="index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">Welcome back</p>
    <h1>Sign in to Planify</h1>
    <p class="lead">Pick up your day exactly where you left off.</p>
    <p class="auth-note">Sign in with your Planify account — your details are checked against the database.</p>
    <p class="auth-note" id="login-notice" hidden></p>

    <?php if ($oauthFlash): ?>
      <div class="auth-flash auth-flash-<?= htmlspecialchars($oauthFlash['type'], ENT_QUOTES, 'UTF-8') ?>" role="alert" style="border:1px solid <?= $oauthFlash['type'] === 'error' ? 'var(--red)' : 'var(--rule)' ?>;background:<?= $oauthFlash['type'] === 'error' ? 'color-mix(in srgb,var(--red) 10%,transparent)' : 'var(--ghost)' ?>;border-radius:10px;padding:10px 12px;margin:0 0 14px;font-size:.82rem;line-height:1.5">
        <p style="margin:0"><?= htmlspecialchars($oauthFlash['message'], ENT_QUOTES, 'UTF-8') ?></p>
        <?php if (!empty($oauthFlash['cta']['href']) && !empty($oauthFlash['cta']['label'])): ?>
          <p style="margin:8px 0 0"><a href="<?= htmlspecialchars($oauthFlash['cta']['href'], ENT_QUOTES, 'UTF-8') ?>" style="font-weight:600"><?= htmlspecialchars($oauthFlash['cta']['label'], ENT_QUOTES, 'UTF-8') ?> &rarr;</a></p>
        <?php endif; ?>
      </div>
    <?php endif; ?>

    <div class="sso-row">
      <button type="button" class="sso-button" id="sso-outlook" data-oauth-provider="microsoft" data-oauth-intent="login"><svg class="ico solid" aria-hidden="true"><use href="#i-microsoft"/></svg> <span>Microsoft</span></button>
      <button type="button" class="sso-button" id="sso-gmail" data-oauth-provider="google" data-oauth-intent="login"><svg class="ico solid" aria-hidden="true"><use href="#i-google"/></svg> <span>Google</span></button>
    </div>
    <p class="auth-divider">or continue with e-mail, username or phone</p>

    <form id="login-form" action="../controllers/AuthController.php" method="POST">
      <label>Email, username or phone number
        <input type="text" name="identity" required autocomplete="username" placeholder="Email · Username· Phone Number">
      </label>
      <label>Password
        <input type="password" name="password" required minlength="8" autocomplete="current-password" placeholder="Your Password">
      </label>
      <button class="primary-button full lg" type="submit">
        Sign in <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg>
      </button>

      <!-- Gusnam touchin this code again (no gay shii)-->
      <input type="hidden" name="action" value="login">
      <input type="hidden" name="csrf_token" value="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">
    </form>
    <p class="auth-switch">No account yet? <a href="register.php">Create one</a></p>
    <p class="auth-switch"><a href="terms.php">Terms</a> · <a href="privacy.php">Privacy Policy</a></p>
    <p class="auth-switch"><a href="index.php">Continue as guest</a></p>
  </main>

  <script src="assets/js/universities.js"></script>
  <script nonce="<?= htmlspecialchars($cspNonce, ENT_QUOTES, 'UTF-8') ?>">
  (function () {
    var form = document.getElementById('login-form');
    var identity = form.querySelector('input[name="identity"]');

    /* ?verified=1 lands here after the code was accepted; the legacy
       ?registered=1 still explains the step for old links */
    var notice = document.getElementById('login-notice');
    var params = new URLSearchParams(location.search);
    if (params.get('verified')) {
      notice.textContent = 'E-mail verified — sign in to open your workspace.';
      notice.hidden = false;
    } else if (params.get('registered')) {
      notice.textContent = 'Check your e-mail — enter the 6-digit code to finish signing up.';
      notice.hidden = false;
    }

    /* one field accepts an e-mail address, a phone number or a username */
    function identityError(value) {
      var v = (value || '').trim();
      if (!v) return 'Enter your e-mail, phone number or username.';
      var isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
      var isPhone = /^\+?[\d\s().-]{7,20}$/.test(v) && v.replace(/\D/g, '').length >= 9;
      var isUsername = /^[A-Za-z0-9._-]{3,20}$/.test(v);
      return isEmail || isPhone || isUsername ? '' : 'That does not look like an e-mail, phone number or username.';
    }

    identity.addEventListener('input', function () { identity.setCustomValidity(''); });

    /* a university account signs in with its university e-mail — the other
       methods (Outlook / Gmail / divider) are hidden while that is typed */
    var ssoRow = document.querySelector('.sso-row');
    var divider = document.querySelector('.auth-divider');
    function isUniversityEmail(value) {
      if (!window.PLANIFY_UNIVERSITIES) return false;
      var match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec((value || '').trim().toLowerCase());
      if (!match) return false;
      var domain = match[1];
      return window.PLANIFY_UNIVERSITIES.some(function (u) {
        return domain === u.domain || domain.slice(-(u.domain.length + 1)) === '.' + u.domain;
      });
    }
    function syncMethods() {
      var hide = isUniversityEmail(identity.value);
      ssoRow.hidden = hide;
      divider.hidden = hide;
    }
    identity.addEventListener('input', syncMethods);
    syncMethods();

    /* Microsoft / Google OIDC sign-in with loading state */
    document.querySelectorAll('[data-oauth-provider]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        var provider = btn.dataset.oauthProvider;
        var intent = btn.dataset.oauthIntent || 'login';
        btn.disabled = true;
        var span = btn.querySelector('span');
        if (span) span.textContent = 'Redirecting…';
        location.href = 'oauth-start.php?provider=' + encodeURIComponent(provider) + '&intent=' + encodeURIComponent(intent);
      });
    });

    form.addEventListener('submit', function (e) {
      identity.setCustomValidity(identityError(identity.value));

      if (!form.checkValidity()) {
          e.preventDefault();
          form.reportValidity();
      }
    });
  })();
  </script>
</body>
</html>
