<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <title>Create account — Planify</title>
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="manifest" href="manifest.json">
  <link rel="stylesheet" href="assets/css/planify.css">
  <script>
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem('planify.theme')||'light';
    d.dataset.theme=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
    /* per-mode accent palette: light and dark each keep their own saved choice */
    d.dataset.accent=localStorage.getItem('planify.accent.'+(d.dataset.theme==='dark'?'dark':'light'))||localStorage.getItem('planify.accent')||'green';
    d.dataset.density=localStorage.getItem('planify.density')||'comfortable';
    d.dataset.textsize=localStorage.getItem('planify.textsize')||'default';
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

    <div class="sso-row">
      <button type="button" class="sso-button" id="sso-outlook"><svg class="ico solid" aria-hidden="true"><use href="#i-microsoft"/></svg> Outlook</button>
      <button type="button" class="sso-button" id="sso-gmail"><svg class="ico solid" aria-hidden="true"><use href="#i-google"/></svg> Gmail</button>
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
      </label>
      <label id="uni-field" hidden>University
        <select name="university"></select>
        <small class="field-hint" id="auth-email-hint">Pick your university to see the e-mail format.</small>
      </label>
      <label>Password
        <input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters">
      </label>
      <label>Confirm password
        <input type="password" name="confirm_password" required minlength="8" autocomplete="new-password" placeholder="Repeat your password">
      </label>
      <button class="primary-button full lg" type="submit">
        Create account <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg>
      </button>
      
    <!-- Communicate with Gusnam(PHP)-->
      <input type="hidden" name="registration_type" value="normal">

    </form>
    <p class="auth-switch">Already have an account? <a href="login.php">Sign in</a></p>
    <p class="auth-switch"><a href="index.php">Continue as guest</a></p>
  </main>

  <script src="assets/js/universities.js"></script>
  <script>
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

    function applyHint() {
      if (!window.planifyUniversityHint) return;
      var info = window.planifyUniversityHint(uni.value);
      email.placeholder = info.placeholder;
      hint.textContent = uni.value ? info.hint : 'Pick your university to see the e-mail format.';
    }
    function validateUniversity() {
      if (!window.planifyEmailError) return;
      email.setCustomValidity(mode === 'university' ? window.planifyEmailError(uni.value, email.value) : '');
    }
    function validateConfirm() {
      confirm.setCustomValidity(confirm.value && confirm.value !== password.value ? 'Passwords do not match' : '');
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
      email.setCustomValidity('');
      applyHint();
      if (mode === 'university') validateUniversity();
    });
    uni.addEventListener('change', function () { applyHint(); validateUniversity(); });
    email.addEventListener('input', function () { if (mode === 'university') validateUniversity(); });
    password.addEventListener('input', validateConfirm);
    confirm.addEventListener('input', validateConfirm);

    /* Outlook / Gmail sign-up — front-end prototype: straight to the workspace */
    document.getElementById('sso-outlook').addEventListener('click', function () { location.href = 'index.php#dashboard'; });
    document.getElementById('sso-gmail').addEventListener('click', function () { location.href = 'index.php#dashboard'; });

    
    form.addEventListener('submit', function (e) {
    if (mode === 'university') validateUniversity();
    validateConfirm();
    if (!form.checkValidity()) {
    e.preventDefault();
    form.reportValidity();
    }});
  })();
  </script>
</body>
</html>
