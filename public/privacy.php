<?php
require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';

planifyStartSession();
planifySendSecurityHeaders(true);
$cspNonce = htmlspecialchars(planifyCspNonce(), ENT_QUOTES, 'UTF-8');
$version = htmlspecialchars(PLANIFY_LEGAL_VERSION, ENT_QUOTES, 'UTF-8');
header('Content-Type: text/html; charset=utf-8');
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Privacy Policy — Planify</title>
  <link rel="stylesheet" href="assets/css/planify.css">
  <script nonce="<?= $cspNonce ?>">
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem('planify.theme')||'light';
    d.dataset.theme=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
    d.dataset.accent=localStorage.getItem('planify.accent.'+(d.dataset.theme==='dark'?'dark':'light'))||localStorage.getItem('planify.accent')||'green';
  }catch(e){}})();
  </script>
</head>
<body class="redirect-body">
  <main class="auth-card" style="max-width:680px">
    <a class="brand" href="index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">Legal · Version <?= $version ?></p>
    <h1>Privacy Policy</h1>
    <p class="lead">How Planify collects, stores, and protects your account information.</p>
    <div style="display:grid;gap:12px;font-size:.9rem;line-height:1.65;color:var(--ink);margin:18px 0 24px">
      <p><strong>1. Data Stored by Planify.</strong> Planify stores your profile details (first name, last name, username, email, optional university, role, timezone, bio, public links, avatar, and banner preference), tasks, availability schedules, service offers, appointments, ratings, and messages in its MariaDB/MySQL database. Passwords are stored exclusively as salted bcrypt hashes via PHP <code>password_hash()</code> and never in plaintext.</p>
      <p><strong>2. Optional Google &amp; Microsoft Sign-In.</strong> If you choose to register, sign in, or link an account with Google or Microsoft, your browser is redirected to that provider for OpenID Connect authentication. Planify verifies the provider's signed ID token server-side and stores only the minimum identity fields required: the provider name, the provider's stable unique account identifier (<code>sub</code>), your verified email address, and your first and last name. Planify does <strong>not</strong> store provider access tokens or refresh tokens, does not read your email inbox or contacts, and never auto-links external accounts solely by matching email addresses.</p>
      <p><strong>3. Security &amp; Session Cookies.</strong> Planify uses a strictly necessary session cookie (<code>HttpOnly</code>, <code>SameSite=Lax</code>, and <code>Secure</code> over HTTPS) along with session-bound CSRF tokens to protect authenticated actions. Failed sign-in attempts are temporarily logged for brute-force rate limiting and cleared on successful login.</p>
      <p><strong>4. Uploaded Media.</strong> Custom profile banners are validated server-side and stored with randomized filenames outside the public web root. You can replace or delete your custom banner at any time from Profile &amp; Settings.</p>
      <p><strong>5. Consent &amp; Control.</strong> Account creation via external providers requires your explicit consent to this Privacy Policy and the Terms and Conditions. Your consent timestamp and policy version (<?= $version ?>) are stored on your account. You can unlink external providers from Settings → Security whenever another sign-in method remains active.</p>
    </div>
    <p class="auth-switch"><a href="terms.php">Read Terms and Conditions</a> · <a href="register.php">Back to registration</a> · <a href="index.php">Home</a></p>
  </main>
</body>
</html>
