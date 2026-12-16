<?php
// public/verify.php — the e-mail confirmation step of the sign-in flow.
// Session-bound: AuthController signs the account in at register/login,
// so this page only ever sees its own session's row — no code or address
// ever rides in the URL.
require_once __DIR__ . '/../models/User.php';
require_once __DIR__ . '/../models/Traffic.php';
logTraffic('verify');

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
    ]);
    session_start();
}

$uid = (int) ($_SESSION['user_id'] ?? 0);
$user = $uid ? findUserById($uid) : null;
if (!$user) {
    header('Location: login.php');
    exit;
}
if (!empty($user['email_verified_at'])) {
    header('Location: index.php#dashboard');
    exit;
}

$registered = isset($_GET['registered']);
$resent = (string) ($_GET['resent'] ?? '');
$mailOk = !empty($_SESSION['verify_mail_ok']);
$devCode = $mailOk ? null : ($_SESSION['verify_code_plain'] ?? null);

// ab***@domain — enough to recognise the mailbox, not enough to harvest
$email = (string) $user['email'];
$at = strrpos($email, '@');
$masked = $at === false
    ? $email
    : substr($email, 0, max(2, min(4, $at - 1))) . '***' . substr($email, $at);
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <title>Verify your e-mail — Planify</title>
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
  <script>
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
    <symbol id="i-mail" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></symbol>
  </svg>
  <main class="auth-card">
    <a class="brand" href="index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">One more step</p>
    <h1>Verify your e-mail</h1>
    <p class="lead">We sent a 6-digit code to <strong><?= htmlspecialchars($masked, ENT_QUOTES, 'UTF-8') ?></strong>. It expires in 10 minutes.</p>

    <?php if ($registered): ?>
      <p class="auth-note">Your account is ready — confirm the address below to open the workspace.</p>
    <?php endif; ?>
    <?php if ($resent === '1'): ?>
      <p class="auth-note">A fresh code is on its way.</p>
    <?php elseif ($resent === 'cooldown'): ?>
      <p class="auth-note">Hold on a moment — you can request another code in a few seconds.</p>
    <?php endif; ?>
    <?php if ($devCode !== null): ?>
      <p class="auth-note">This machine has no mail server to deliver through, so here is your code: <strong><?= htmlspecialchars($devCode, ENT_QUOTES, 'UTF-8') ?></strong></p>
    <?php endif; ?>

    <form id="verify-form" action="../controllers/AuthController.php" method="POST">
      <label>6-digit code
        <input type="text" name="code" id="verify-code" inputmode="numeric" pattern="[0-9]{6}"
               maxlength="6" autocomplete="one-time-code" required autofocus
               placeholder="000000" aria-describedby="verify-hint">
        <small class="field-hint" id="verify-hint">Enter the code from the e-mail to open your workspace.</small>
      </label>
      <button class="primary-button full lg" type="submit">
        Verify &amp; open Planify <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg>
      </button>
      <input type="hidden" name="action" value="verify">
    </form>

    <form id="resend-form" action="../controllers/AuthController.php" method="POST" style="margin-top:10px">
      <button class="secondary-button full" type="submit" id="resend-button">Send a new code</button>
      <input type="hidden" name="action" value="resend-code">
    </form>

    <p class="auth-switch"><a href="../public/logout.php">Use a different account</a></p>
    <p class="auth-switch"><a href="index.php">Continue as guest</a></p>
  </main>

  <script>
  (function () {
    /* digits only — a paste of "code: 123456" just works */
    var input = document.getElementById('verify-code');
    input.addEventListener('input', function () {
      var clean = input.value.replace(/\D/g, '').slice(0, 6);
      if (clean !== input.value) input.value = clean;
    });

    /* the resend button counts its 30-second server cooldown down */
    var resend = document.getElementById('resend-button');
    var left = 30;
    resend.disabled = true;
    resend.textContent = 'Resend in ' + left + 's';
    var tick = setInterval(function () {
      left -= 1;
      if (left <= 0) {
        clearInterval(tick);
        resend.disabled = false;
        resend.textContent = 'Send a new code';
      } else {
        resend.textContent = 'Resend in ' + left + 's';
      }
    }, 1000);
  })();
  </script>
</body>
</html>
