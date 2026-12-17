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
logTraffic('register');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <title>Create account — Planify</title>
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
    <p class="eyebrow">Get started</p>
    <h1>Create your account</h1>
    <p class="lead">Tasks, calendar and booking — one calm workspace.</p>
    <p class="auth-note">Create your Planify account to manage tasks and appointments.</p>

    <?php if ($oauthFlash): ?>
      <div class="auth-flash auth-flash-<?= htmlspecialchars($oauthFlash['type'], ENT_QUOTES, 'UTF-8') ?>" role="alert" style="border:1px solid <?= $oauthFlash['type'] === 'error' ? 'var(--red)' : 'var(--rule)' ?>;background:<?= $oauthFlash['type'] === 'error' ? 'color-mix(in srgb,var(--red) 10%,transparent)' : 'var(--ghost)' ?>;border-radius:10px;padding:10px 12px;margin:0 0 14px;font-size:.82rem;line-height:1.5">
        <p style="margin:0"><?= htmlspecialchars($oauthFlash['message'], ENT_QUOTES, 'UTF-8') ?></p>
        <?php if (!empty($oauthFlash['cta']['href']) && !empty($oauthFlash['cta']['label'])): ?>
          <p style="margin:8px 0 0"><a href="<?= htmlspecialchars($oauthFlash['cta']['href'], ENT_QUOTES, 'UTF-8') ?>" style="font-weight:600"><?= htmlspecialchars($oauthFlash['cta']['label'], ENT_QUOTES, 'UTF-8') ?> &rarr;</a></p>
        <?php endif; ?>
      </div>
    <?php endif; ?>

    <div class="sso-row">
      <button type="button" class="sso-button" id="sso-outlook" data-oauth-provider="microsoft" data-oauth-intent="register"><svg class="ico solid" aria-hidden="true"><use href="#i-microsoft"/></svg> <span>Microsoft</span></button>
      <button type="button" class="sso-button" id="sso-gmail" data-oauth-provider="google" data-oauth-intent="register"><svg class="ico solid" aria-hidden="true"><use href="#i-google"/></svg> <span>Google</span></button>
    </div>
    <p class="auth-divider">or sign up with e-mail</p>

   <!-- Register --> 
    <form id="register-form" action="../controllers/AuthController.php" method="POST">
      <div class="auth-methods" role="group" aria-label="Sign-up method">
        <button type="button" class="active" data-method="email">Email</button>
        <button type="button" data-method="university">University</button>
      </div>
      <label>First name
        <input type="text" name="first_name" required autocomplete="given-name" placeholder="Your first name">
      </label>
      <label>Last name
        <input type="text" name="last_name" required autocomplete="family-name" placeholder="Your last name">
      </label>
      <label>Username
        <input type="text" name="username" required minlength="5" maxlength="20" autocomplete="username" placeholder="e.g. planifier">
      </label>
      <label id="email-field">Email address
        <input type="email" name="email" required autocomplete="email" placeholder="yourMail@example.com">
        <small class="field-hint">We'll e-mail you a 6-digit code to verify this address — it expires in 10 minutes.</small>
      </label>
      <label id="uni-field" hidden>University
        <select name="university"></select>
        <small class="field-hint" id="auth-email-hint">Pick your university to see the e-mail format.</small>
      </label>
      <label>Password
        <input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters" aria-describedby="pw-checks">
      </label>
      <div class="pw-meter" id="pw-meter" aria-live="polite">
        <div class="pw-bar"><i id="pw-bar-fill"></i></div>
        <span class="pw-label" id="pw-label">Password strength</span>
      </div>
      <ul class="pw-checks" id="pw-checks">
        <li data-rule="length">At least 8 characters</li>
        <li data-rule="upper">One uppercase letter</li>
        <li data-rule="lower">One lowercase letter</li>
        <li data-rule="digit">One number</li>
        <li data-rule="special">One special character</li>
      </ul>
      <label>Confirm password
        <input type="password" name="confirm_password" required minlength="8" autocomplete="new-password" placeholder="Repeat your password">
      </label>
      <button class="primary-button full lg" type="submit">
        Create account <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg>
      </button>
      
    <!-- Communicate with Gusnam(PHP)-->
      <input type="hidden" name="registration_type" value="normal">
      <input type="hidden" name="csrf_token" value="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">

    </form>
    <p class="auth-switch">By registering you agree to our <a href="terms.php">Terms</a> and <a href="privacy.php">Privacy Policy</a>.</p>
    <p class="auth-switch">Already have an account? <a href="login.php">Sign in</a></p>
    <p class="auth-switch"><a href="index.php">Continue as guest</a></p>
  </main>

  <script src="assets/js/universities.js"></script>
  <script nonce="<?= htmlspecialchars($cspNonce, ENT_QUOTES, 'UTF-8') ?>">
  (function () {
    var form = document.getElementById('register-form');
    var uniField = document.getElementById('uni-field');
    var email = form.querySelector('input[name="email"]');
    var password = form.querySelector('input[name="password"]');
    var confirm = form.querySelector('input[name="confirm_password"]');
    var uni = form.querySelector('select[name="university"]');
    var hint = document.getElementById('auth-email-hint');
    var methods = form.querySelector('.auth-methods');
    var mode = 'email';
    var registrationType = form.querySelector(
    'input[name="registration_type"]'
    );

    if (window.planifyUniversityOptions) uni.innerHTML = window.planifyUniversityOptions('', 'Select your university');

    var emailFieldLabel = document.getElementById('email-field');
    var EMAIL_PLACEHOLDER = 'yourMail@example.com';

    function applyHint() {
      // Back on the plain e-mail method the university format must not leak
      // across the toggle: restore the normal placeholder and label.
      if (mode !== 'university') {
        email.placeholder = EMAIL_PLACEHOLDER;
        if (emailFieldLabel) emailFieldLabel.firstChild.nodeValue = 'Email address';
        hint.textContent = 'Pick your university to see the e-mail format.';
        return;
      }
      if (emailFieldLabel) emailFieldLabel.firstChild.nodeValue = 'University email';
      if (!window.planifyUniversityHint) return;
      var info = window.planifyUniversityHint(uni.value);
      email.placeholder = info.placeholder;
      hint.textContent = uni.value
        ? info.hint
        : 'Pick your university to see the e-mail format — not listed? Use the Email sign-up instead.';
    }
    function validateUniversity() {
      if (!window.planifyEmailError) return;
      email.setCustomValidity(mode === 'university' ? window.planifyEmailError(uni.value, email.value) : '');
    }
    function validateConfirm() {
      confirm.setCustomValidity(confirm.value && confirm.value !== password.value ? 'Passwords do not match' : '');
    }

    /* ---- strength meter + condition checklist (mirrors the server rules) ---- */
    var pwMeter = document.getElementById('pw-meter');
    var pwFill = document.getElementById('pw-bar-fill');
    var pwLabel = document.getElementById('pw-label');
    var pwChecks = document.getElementById('pw-checks');

    function pwState(value) {
      var rules = {
        length: value.length >= 8,
        upper: /[A-Z]/.test(value),
        lower: /[a-z]/.test(value),
        digit: /[0-9]/.test(value),
        special: /[^A-Za-z0-9]/.test(value)
      };
      var met = 0;
      for (var key in rules) { if (rules[key]) met++; }
      return { rules: rules, met: met };
    }
    function renderStrength() {
      var value = password.value;
      var state = pwState(value);
      pwChecks.querySelectorAll('li').forEach(function (li) {
        li.classList.toggle('ok', !!state.rules[li.dataset.rule]);
      });
      var level = '', width = '0%', text = 'Password strength';
      if (value) {
        if (state.met <= 2) { level = 'weak'; width = '33%'; text = 'Weak password'; }
        else if (state.met < 5) { level = 'medium'; width = '66%'; text = 'Medium password'; }
        else { level = 'strong'; width = '100%'; text = 'Strong password'; }
      }
      pwMeter.className = 'pw-meter' + (level ? ' ' + level : '');
      pwFill.style.width = width;
      pwLabel.textContent = text;
      return state;
    }

    /* ---- a university account hides the other sign-up methods ---- */
    var ssoRow = document.querySelector('.sso-row');
    var divider = document.querySelector('.auth-divider');
    function syncMethodVisibility() {
      var hide = mode === 'university';
      ssoRow.hidden = hide;
      divider.hidden = hide;
    }

    methods.addEventListener('click', function (e) {
      var b = e.target.closest('[data-method]');
      if (!b) return;

      mode = b.dataset.method;

      // Match the registration type expected by PHP
      registrationType.value = mode === 'email' ? 'normal' : 'university';
      methods.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
      uniField.hidden = mode !== 'university';
      uni.required = mode === 'university';
      // In university mode the blank entry is a dead end — submitting it would
      // create an account with no university behind it. Only real
      // institutions stay selectable; the Email method covers everyone else.
      if (uni.options.length) uni.options[0].disabled = mode === 'university';
      email.setCustomValidity('');
      applyHint();
      syncMethodVisibility();
      if (mode === 'university') validateUniversity();
    });
    uni.addEventListener('change', function () { applyHint(); validateUniversity(); });
    email.addEventListener('input', function () { if (mode === 'university') validateUniversity(); });
    password.addEventListener('input', function () {
      password.setCustomValidity('');
      renderStrength();
      validateConfirm();
    });
    confirm.addEventListener('input', validateConfirm);
    renderStrength();
    syncMethodVisibility();

    /* Microsoft / Google OIDC registration with loading state */
    document.querySelectorAll('[data-oauth-provider]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        var provider = btn.dataset.oauthProvider;
        var intent = btn.dataset.oauthIntent || 'register';
        btn.disabled = true;
        var span = btn.querySelector('span');
        if (span) span.textContent = 'Redirecting…';
        location.href = 'oauth-start.php?provider=' + encodeURIComponent(provider) + '&intent=' + encodeURIComponent(intent);
      });
    });

    
    form.addEventListener('submit', function (e) {
    if (mode === 'university') validateUniversity();
    validateConfirm();
    var state = renderStrength();
    var allMet = state.rules.length && state.rules.upper && state.rules.lower && state.rules.digit && state.rules.special;
    password.setCustomValidity(allMet ? '' : 'Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a special character.');
    if (!form.checkValidity()) {
    e.preventDefault();
    form.reportValidity();
    }});
  })();
  </script>
</body>
</html>
