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
  <title>Terms and Conditions — Planify</title>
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
    <h1>Terms and Conditions</h1>
    <p class="lead">By creating a Planify account (with email/password, Google, or Microsoft), you agree to the terms below.</p>
    <div style="display:grid;gap:12px;font-size:.9rem;line-height:1.65;color:var(--ink);margin:18px 0 24px">
      <p><strong>1. Use of Service.</strong> Planify is provided for managing academic tasks, calendars, availability, and student-provider appointments. You are responsible for keeping your credentials secure and for the accuracy of tasks, offers, bookings, and messages you submit.</p>
      <p><strong>2. Account Authentication.</strong> You may sign in with a Planify password or link a Google or Microsoft account via OpenID Connect. You may not impersonate another person, register duplicate accounts to evade bans, or abuse rate limits or booking controls.</p>
      <p><strong>3. Uploaded Media.</strong> Profile photos and custom banners must be images you are permitted to use and must not contain unlawful, abusive, or executable content. Planify validates uploaded files server-side and may remove media that violates these terms.</p>
      <p><strong>4. Moderation &amp; Enforcement.</strong> Platform creators may verify, recommend, demote, or suspend accounts that engage in harassment, fake service listings, rating manipulation, or attempts to disrupt the platform. Suspended sessions are revoked immediately.</p>
      <p><strong>5. Policy Updates.</strong> These terms may be updated as Planify evolves. The effective policy version is recorded alongside your account consent.</p>
    </div>
    <p class="auth-switch"><a href="privacy.php">Read the Privacy Policy</a> · <a href="register.php">Back to registration</a> · <a href="index.php">Home</a></p>
  </main>
</body>
</html>
