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
logTraffic('index');

// The page load is the e-mail reminder scheduler (deduped in email_log).
if (!empty($_SESSION['user_id'])) {
    require_once __DIR__ . '/../models/Reminder.php';
    maybeSendEmailReminders((int) $_SESSION['user_id']);
}

// Landing counters: real numbers off the database. An empty table keeps
// the copy the page has always shipped, and any failure is swallowed —
// the landing must render even with storage down.
$landingStats = ['people' => 7, 'providers' => 3, 'weekly' => 72, 'bookings' => 8];
try {
    require_once __DIR__ . '/../config/database.php';
    $cnx = getCnx();
    $people = (int) $cnx->query("SELECT COUNT(*) FROM users")->fetchColumn();
    $providers = (int) $cnx->query(
        "SELECT COUNT(*) FROM users WHERE role IN ('Service provider', 'Student & Service provider')"
    )->fetchColumn();
    $weekly = $cnx->query(
        "SELECT ROUND(100 * SUM(status = 'completed') / COUNT(*)) FROM tasks"
    )->fetchColumn();
    $bookings = (int) $cnx->query(
        "SELECT COUNT(*) FROM appointments WHERE appointment_datetime >= DATE_FORMAT(NOW(), '%Y-%m-01')"
    )->fetchColumn();
    if ($people > 0)    $landingStats['people'] = $people;
    if ($providers > 0) $landingStats['providers'] = $providers;
    if ($weekly !== null && $weekly !== false && (int) $weekly > 0) {
        $landingStats['weekly'] = (int) $weekly;
    }
    $landingStats['bookings'] = $bookings;
} catch (Throwable $e) {
    error_log($e->getMessage());
}
?>
<!DOCTYPE html>
<html lang="en" data-auth="guest">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Planify — tasks, appointments and availability in one place">
  <meta name="csrf-token" content="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">
  <title>Planify — Productivity & Scheduling</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="manifest" href="manifest.json">
  <link rel="apple-touch-icon" href="assets/icons/icon-192.png">
  <!-- Fonts are declared here as well as @import-ed inside planify.css: the
       @import can only start after the stylesheet has downloaded, which
       serialises four round trips before first paint. These links start
       immediately, and the identical URLs mean the @import resolves from
       cache instead of fetching again. -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&amp;family=Fraunces:opsz,wght@9..144,600;9..144,700&amp;family=Manrope:wght@500;600;700&amp;family=Plus+Jakarta+Sans:wght@600;700;800&amp;family=Syne:wght@600;700;800&amp;family=Space+Grotesk:wght@400;500;600;700&amp;family=IBM+Plex+Sans:wght@400;500;600;700&amp;family=IBM+Plex+Mono:wght@500;600;700&amp;family=Outfit:wght@400;500;600;700;800&amp;display=swap">
  <link rel="stylesheet" href="assets/css/planify.css">
  <script src="assets/js/holidays.js"></script>
  <script nonce="<?= htmlspecialchars($cspNonce, ENT_QUOTES, 'UTF-8') ?>">
  /* apply saved appearance before first paint — avoids a light-theme flash */
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem('planify.theme')||'light';
    d.dataset.theme=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
    /* per-mode accent palette: light and dark each keep their own saved choice */
    d.dataset.accent=localStorage.getItem('planify.accent.'+(d.dataset.theme==='dark'?'dark':'light'))||localStorage.getItem('planify.accent')||'green';
    d.dataset.density=localStorage.getItem('planify.density')||'comfortable';
    d.dataset.textsize=localStorage.getItem('planify.textsize')||'default';
    /* sidebar rail state before first paint (expanded is the default) */
    d.dataset.sidebar=localStorage.getItem('planify.sidebar')==='collapsed'?'collapsed':'expanded';
    /* design version (paper / glass / sage / fluenta / noir / blueprint / citrus) before first paint */
    var v=localStorage.getItem('planify.version');
    d.dataset.version=(v==='glassy'||v==='aiadmin'||v==='fluenta'||v==='noir'||v==='blueprint'||v==='citrus')?v:'original';
    /* date-reserved holiday theme layered over the version (assets/js/holidays.js);
       `planify.holiday.skip` = id:YYYY-MM-DD pauses today's window only */
    var n=new Date(),pd=function(x){return(x<10?'0':'')+x};
    var iso=n.getFullYear()+'-'+pd(n.getMonth()+1)+'-'+pd(n.getDate());
    var hol=window.PlanifyHolidays&&PlanifyHolidays.active(iso);
    if(hol&&localStorage.getItem('planify.holiday.skip')!==hol.id+':'+iso)d.dataset.holiday=hol.id;
  }catch(e){}})();
  </script>
  <script src="assets/js/vendor/socket.io.min.js" defer></script>
  <script src="assets/js/universities.js" defer></script>
  <script src="assets/js/planify-core.js" defer></script>
  <script src="assets/js/planify.js" defer></script>
  <script src="assets/js/chat.js" defer></script>
  <script src="assets/js/profile.js" defer></script>
</head>
<body class="intro-active">
  <!-- scroll progress (Magic UI port) — a thin accent line tracking the page -->
  <div class="scroll-progress" aria-hidden="true"><i id="scroll-progress"></i></div>
  <noscript><style>#intro{display:none!important}body.intro-active{overflow:auto}</style></noscript>

  <!-- inline icon sprite -->
  <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
    <symbol id="i-home" viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></symbol>
    <symbol id="i-check-square" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12.5 3 3 5.5-6.5"/></symbol>
    <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></symbol>
    <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.2-4.2"/></symbol>
    <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3.2 2"/></symbol>
    <symbol id="i-settings" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.4 5.4l1.9 1.9M16.7 16.7l1.9 1.9M18.6 5.4l-1.9 1.9M7.3 16.7l-1.9 1.9"/></symbol>
    <symbol id="i-arrow-ur" viewBox="0 0 24 24"><path d="M7 17 17 7M8.5 7H17v8.5"/></symbol>
    <symbol id="i-arrow-r" viewBox="0 0 24 24"><path d="M4.5 12h15M13.5 6l6 6-6 6"/></symbol>
    <symbol id="i-arrow-l" viewBox="0 0 24 24"><path d="M19.5 12h-15M10.5 6l-6 6 6 6"/></symbol>
    <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
    <symbol id="i-copy" viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M5.5 15.5h-.7A1.8 1.8 0 0 1 3 13.7V4.8A1.8 1.8 0 0 1 4.8 3h8.9a1.8 1.8 0 0 1 1.8 1.8v.7"/></symbol>
    <symbol id="i-x" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
    <symbol id="i-trash" viewBox="0 0 24 24"><path d="M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v5M14 11v5"/></symbol>
    <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>
    <symbol id="i-bell" viewBox="0 0 24 24"><path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5"/><path d="M10.2 20a2.2 2.2 0 0 0 3.6 0"/></symbol>
    <symbol id="i-dots" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-star" viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.2 1.1 5.9-5.3-2.8-5.3 2.8 1.1-5.9L3.5 9.7l5.9-.8z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></symbol>
    <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5"/></symbol>
    <symbol id="i-palette" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c1.7 0 2.4-1.2 1.7-2.4-.8-1.4.1-3.1 1.7-3.1H18a3 3 0 0 0 3-3c0-5-4-9.5-9-9.5z"/><circle cx="8" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="10" r="1.1" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></symbol>
    <symbol id="i-chat" viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.6-4.4A8.4 8.4 0 0 1 3.5 11 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></symbol>
    <symbol id="i-users" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><path d="M16 5.6a3.2 3.2 0 0 1 0 6.2M17.6 14.9c1.9.6 3.3 2.1 3.9 4.1"/></symbol>
    <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3l7 3v5.5c0 4.3-3 8.2-7 9.5-4-1.3-7-5.2-7-9.5V6l7-3z"/><path d="m9 12 2 2 4-4"/></symbol>
    <symbol id="i-send" viewBox="0 0 24 24"><path d="M21.5 3.5 10.5 14.5"/><path d="M21.5 3.5l-6.5 17-4-7.5-7.5-4 18-6z"/></symbol>
    <symbol id="i-ban" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/></symbol>
    <symbol id="i-badge" viewBox="0 0 24 24"><path d="M12 3l2.3 1.7 2.8-.2.9 2.7 2.3 1.7-1 2.7 1 2.7-2.3 1.7-.9 2.7-2.8-.2L12 21l-2.3-1.7-2.8.2-.9-2.7L3.7 15l1-2.7-1-2.7 2.3-1.7.9-2.7 2.8.2z"/></symbol>
    <symbol id="i-link" viewBox="0 0 24 24"><path d="M9.5 14.5 14.5 9.5"/><path d="m12.5 6.8 1.8-1.8a4.6 4.6 0 0 1 6.5 6.5l-1.8 1.8"/><path d="m11.5 17.2-1.8 1.8a4.6 4.6 0 0 1-6.5-6.5l1.8-1.8"/></symbol>
    <symbol id="i-trending" viewBox="0 0 24 24"><path d="M3.5 16.5 10 10l4 4 6.5-6.5"/><path d="M14.5 7.5H20V13"/></symbol>
    <symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7"/></symbol>

    <symbol id="i-moon" viewBox="0 0 24 24"><path d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8 8.6 8.6 0 1 0 20.2 14.6"/></symbol>

    <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.1 5.1l1.7 1.7M17.2 17.2l1.7 1.7M18.9 5.1l-1.7 1.7M6.8 17.2l-1.7 1.7"/></symbol>

    <symbol id="i-download" viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/></symbol>
    <symbol id="i-columns" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.2 4.5v15M14.8 4.5v15"/></symbol>
    <symbol id="i-keyboard" viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M6.5 14h11"/></symbol>
    <symbol id="i-play" viewBox="0 0 24 24"><path d="M8.5 5.8v12.4L19 12z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-pause" viewBox="0 0 24 24"><path d="M9.5 5.8v12.4M14.5 5.8v12.4"/></symbol>
    <symbol id="i-volume" viewBox="0 0 24 24"><path d="M4 9.5v5h3.2L12 18.5V5.5L7.2 9.5H4z"/><path d="M15.4 9.4a3.8 3.8 0 0 1 0 5.2"/><path d="M18 6.8a7.4 7.4 0 0 1 0 10.4"/></symbol>
    <symbol id="i-upload" viewBox="0 0 24 24"><path d="M12 16V5M7.5 9.5 12 5l4.5 4.5"/><path d="M5 19.5h14"/></symbol>
    <symbol id="i-repeat" viewBox="0 0 24 24"><path d="M4 12a6.5 6.5 0 0 1 11-4.7M20 12a6.5 6.5 0 0 1-11 4.7"/><path d="M15 4.5V7.5H18.5"/><path d="M9 19.5V16.5H5.5"/></symbol>
    <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2"/><path d="M19.6 4.8V9.4H15"/></symbol>
    <symbol id="i-target" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-alert" viewBox="0 0 24 24"><path d="M12 4.5 21 19.5H3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-paperclip" viewBox="0 0 24 24"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></symbol>
    <symbol id="i-smile" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.6 2.2 2.2 3.5 2.2s2.5-.6 3.5-2.2"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-reply" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></symbol>
    <symbol id="i-edit" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></symbol>
    <symbol id="i-file" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></symbol>
    <symbol id="i-archive" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4"/></symbol>
    <symbol id="i-bell-off" viewBox="0 0 24 24"><path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="M18.6 13A17.9 17.9 0 0 1 18 8.5a6 6 0 0 0-9.3-5"/><path d="M6.3 6.3A6 6 0 0 0 6 8.5c0 6-2.5 7.5-2.5 7.5h13"/><path d="m2 2 20 20"/></symbol>
    <symbol id="i-check-double" viewBox="0 0 24 24"><path d="m2.5 12.5 4.2 4.2L15 8.5"/><path d="m8.5 12.5 4.2 4.2L21.5 8"/></symbol>
  </svg>


  <!-- ===== INTRO / LANDING (first page, scroll-animated) ===== -->
  <div class="intro" id="intro" aria-label="Planify introduction">
    <div class="intro-progress" aria-hidden="true"><i id="intro-progress"></i></div>

    <header class="intro-nav">
      <a class="brand" href="#intro-top" aria-label="Planify home">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <strong>Planify</strong>
      </a>
      <nav class="intro-links" aria-label="Introduction navigation">
        <a href="#intro-features">Features</a>
        <a href="#intro-preview">Preview</a>
        <a class="secondary-button" href="login.php">Log in</a>
        <a class="primary-button" href="register.php">Sign up</a>
      </nav>
    </header>

    <!-- category chips — filter the browse grid below (DesignBookmark layout) -->
    <div class="intro-chips reveal" role="group" aria-label="Categories">
      <button type="button" class="intro-chip active" data-filter="all" aria-pressed="true">All</button>
      <button type="button" class="intro-chip" data-filter="tasks" aria-pressed="false">Tasks</button>
      <button type="button" class="intro-chip" data-filter="calendar" aria-pressed="false">Calendar</button>
      <button type="button" class="intro-chip" data-filter="booking" aria-pressed="false">Booking</button>
      <button type="button" class="intro-chip" data-filter="insights" aria-pressed="false">Insights</button>
      <button type="button" class="intro-chip" data-filter="account" aria-pressed="false">Account</button>
    </div>

    <section class="intro-hero" id="intro-top">
      <div class="intro-blobs" aria-hidden="true"><i></i><i></i></div>
      <div class="hero-rules" aria-hidden="true"></div>
      <div class="hero-spot" aria-hidden="true"></div>
      <span class="kicker reveal">Tasks · Calendar · Booking in one place</span>
      <h1 class="reveal" style="--d:.08s">Plan your day.<br><em class="hero-rotate">Own your time.</em></h1>
      <p class="reveal" style="--d:.16s">Planify keeps your assignments, appointments and availability in one calm workspace — built for students and service providers who juggle everything at once.</p>
      <div class="intro-cta reveal" style="--d:.24s">
        <button class="primary-button lg" data-enter-app>Open Planify <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
        <a class="secondary-button lg" href="#intro-features">See how it works</a>
      </div>
      <div class="hero-figures reveal" style="--d:.3s">
        <figure class="hero-figure"><strong data-count="<?php echo (int) $landingStats['people']; ?>">0</strong><figcaption>people already planning</figcaption></figure>
        <figure class="hero-figure"><strong data-count="<?php echo (int) $landingStats['providers']; ?>">0</strong><figcaption>providers ready to book</figcaption></figure>
        <figure class="hero-figure"><strong data-count="6">0</strong><figcaption>connected screens</figcaption></figure>
      </div>
      <div class="dateline reveal" style="--d:.32s" aria-hidden="true">
        <span>Est. 2026</span><span>6 connected screens</span><span>PHP + MySQL</span><span>Built for focus</span>
      </div>
      <div class="scroll-cue reveal" style="--d:.4s"><span class="mouse"><i></i></span><small>Scroll to explore</small></div>
    </section>

    <!-- "what's new" marquee strip — pauses on hover, static under reduced motion -->
    <div class="intro-ticker reveal">
      <span class="strip-label">Fresh in Planify</span>
      <div class="ticker-viewport">
        <div class="ticker-track">
          <div class="ticker-seq">
            <span>Dark mode</span><i></i><span>Zen focus mode</span><i></i><span>4 design versions</span><i></i><span>Role-based access</span><i></i><span>Live availability links</span><i></i><span>Offer booking</span><i></i><span>Team chat</span><i></i><span>Insights &amp; trends</span><i></i><span>Profile banners</span><i></i><span>Phone verification</span><i></i><span>Toasts with undo</span><i></i><span>Keyboard-first board</span><i></i>
          </div>
          <div class="ticker-seq" aria-hidden="true">
            <span>Dark mode</span><i></i><span>Zen focus mode</span><i></i><span>4 design versions</span><i></i><span>Role-based access</span><i></i><span>Live availability links</span><i></i><span>Offer booking</span><i></i><span>Team chat</span><i></i><span>Insights &amp; trends</span><i></i><span>Profile banners</span><i></i><span>Phone verification</span><i></i><span>Toasts with undo</span><i></i><span>Keyboard-first board</span><i></i>
          </div>
        </div>
      </div>
    </div>

    <section class="intro-section" id="intro-features">
      <p class="eyebrow reveal">Everything you need</p>
      <h2 class="reveal" style="--d:.08s">One workspace for study, work and meetings</h2>
      <div class="feature-list">
        <article class="feature-item reveal" style="--d:.1s">
          <span class="feature-num">01</span>
          <h3>Smart tasks</h3>
          <p>Board or list, priorities, deadlines and categories — everything stays visible so nothing slips through.</p>
        </article>
        <article class="feature-item reveal" style="--d:.2s">
          <span class="feature-num">02</span>
          <h3>Shared calendar</h3>
          <p>Your classes, syncs and study sessions on one timeline, right next to the tasks they belong to.</p>
        </article>
        <article class="feature-item reveal" style="--d:.3s">
          <span class="feature-num">03</span>
          <h3>Instant booking</h3>
          <p>Publish your availability, share one link and let people book a slot that already works for you.</p>
        </article>
      </div>
    </section>

    <!-- browse grid — chips above filter these cards; each jumps into the app -->
    <section class="intro-section" id="intro-browse">
      <p class="eyebrow reveal">Browse the workspace</p>
      <div class="browse-head reveal" style="--d:.08s">
        <h2>Jump to any corner</h2>
        <span class="browse-state" id="browse-state" aria-live="polite">6 areas</span>
      </div>
      <div class="browse-grid">
        <a class="browse-card reveal" href="#tasks" data-goto="tasks" data-cat="tasks" style="--d:.06s">
          <span class="browse-tag">Tasks</span>
          <h3>Smart tasks</h3>
          <p>Board or list, priorities, deadlines and categories — auto-ranked into an “Up next” queue so nothing slips.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
        <a class="browse-card reveal" href="#calendar" data-goto="calendar" data-cat="calendar" style="--d:.12s">
          <span class="browse-tag">Calendar</span>
          <h3>Shared calendar</h3>
          <p>One timeline for classes, syncs and study sessions — sitting right beside the tasks they belong to.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
        <a class="browse-card reveal" href="#booking" data-goto="booking" data-cat="booking" style="--d:.18s">
          <span class="browse-tag">Booking</span>
          <h3>Book A Meeting</h3>
          <p>See who is free this week and grab a slot that works for both sides — no back-and-forth messages.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
        <a class="browse-card reveal" href="#offers" data-goto="offers" data-cat="booking" style="--d:.24s">
          <span class="browse-tag">Booking</span>
          <h3>Offers &amp; services</h3>
          <p>Publish what you offer and take bookings that land straight in your calendar.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
        <a class="browse-card reveal" href="#insights" data-goto="insights" data-cat="insights" style="--d:.3s">
          <span class="browse-tag">Insights</span>
          <h3>Insights &amp; trends</h3>
          <p>Completion rates, busy days and booking momentum — the numbers behind your week.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
        <a class="browse-card reveal" href="#settings" data-goto="settings" data-cat="account" style="--d:.36s">
          <span class="browse-tag">Account</span>
          <h3>Roles &amp; settings</h3>
          <p>Student, service provider or the earned combination — each role sees its own tools, theme and text size.</p>
          <span class="browse-go">Open <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span>
        </a>
      </div>
    </section>

    <section class="intro-section" id="intro-preview">
      <p class="eyebrow reveal">A look inside</p>
      <h2 class="reveal" style="--d:.08s">Designed to feel effortless</h2>
      <div class="preview-stage">
        <div class="preview-window reveal" data-tilt style="--d:.16s">
          <div class="pw-top"><i></i><i></i><i></i><span>planify — live dashboard</span></div>
          <iframe class="preview-frame" src="index.php#dashboard" title="Interactive Planify dashboard" loading="lazy"></iframe>
        </div>
      </div>
    </section>

    <section class="intro-section intro-stats" id="intro-stats">
      <div class="stat reveal"><strong data-count="6">0</strong><span>connected screens</span></div>
      <div class="stat reveal" style="--d:.1s"><strong data-count="<?php echo (int) $landingStats['weekly']; ?>" data-suffix="%">0</strong><span>weekly plan completed</span></div>
      <div class="stat reveal" style="--d:.2s"><strong data-count="<?php echo (int) $landingStats['bookings']; ?>" data-suffix="+">0</strong><span>bookings every month</span></div>
    </section>

    <!-- "the weekly drop" newsletter block (DesignBookmark layout) -->
    <section class="intro-section intro-drop">
      <div class="drop-card reveal">
        <div class="drop-copy">
          <p class="eyebrow">The weekly drop</p>
          <h2>One email, every Friday.</h2>
          <p>Release notes, booking tips and new templates — the week worth of Planify in a two-minute read.</p>
        </div>
        <form class="drop-form" id="drop-form">
          <label class="drop-label" for="drop-email">Email address</label>
          <input id="drop-email" name="email" type="email" required placeholder="you@campus.edu" autocomplete="email">
          <button class="primary-button" type="submit">Join the list</button>
          <p class="drop-note">No spam, no sharing. One drop a week — unsubscribe any time.</p>
          <p class="drop-sent" role="status"><i aria-hidden="true"></i>You're on the list — first drop lands Friday.</p>
        </form>
      </div>
    </section>

    <section class="intro-section intro-final">
      <h2 class="reveal">Everything in one place.<br><em>Ready when you are.</em></h2>
      <p class="reveal" style="--d:.08s">Step into the workspace and pick up exactly where your day left off.</p>
      <div class="intro-cta reveal" style="--d:.16s">
        <button class="primary-button lg" data-enter-app>Enter Planify <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
        <a class="secondary-button lg" href="register.php">Create an account</a>
      </div>
    </section>

    <footer class="intro-footer">
      <div class="foot-brand">
        <a class="brand" href="#intro-top" aria-label="Planify home">
          <span class="brand-mark"><i></i><i></i><i></i></span>
          <strong>Planify</strong>
        </a>
        <p>Tasks · Appointments · Availability — one calm workspace for students and service providers.</p>
      </div>
      <nav class="foot-col" aria-label="Guides">
        <strong>Guides</strong>
        <a href="#intro-features">How it works</a>
        <a href="#intro-browse">Browse the app</a>
        <a href="#intro-preview">Live preview</a>
        <a href="#intro-stats">By the numbers</a>
      </nav>
      <nav class="foot-col" aria-label="Legal">
        <strong>Legal</strong>
        <button type="button" data-legal="privacy">Privacy</button>
        <button type="button" data-legal="terms">Terms</button>
        <button type="button" data-legal="cookies">Cookies</button>
      </nav>
      <div class="foot-base">
        <span>© 2026 Planify</span>
        <span>Tasks · Appointments · Availability</span>
      </div>
    </footer>

    <!-- legal notices open above the intro -->
    <div class="legal-pop" id="legal-pop" hidden>
      <div class="legal-backdrop" data-legal-close></div>
      <section class="legal-card" role="dialog" aria-modal="true" aria-labelledby="legal-title">
        <button type="button" class="legal-x" data-legal-close aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>
        <p class="eyebrow">Legal</p>
        <h2 id="legal-title">Privacy</h2>
        <div class="legal-body" id="legal-body"></div>
      </section>
    </div>
  </div>

  <div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-head">
        <a class="brand" href="#dashboard" aria-label="Planify home">
          <span class="brand-mark"><i></i><i></i><i></i></span>
          <strong>Planify</strong>
        </a>
        <!-- collapse: shrinks the rail to icons and gives the page the full
             width back; state lives in html[data-sidebar] (set from
             localStorage before first paint) so there is no jump on load -->
        <button type="button" class="sidebar-collapse" id="sidebar-collapse" aria-expanded="true" aria-controls="sidebar" aria-label="Collapse sidebar" title="Collapse sidebar"><svg class="ico" aria-hidden="true"><use href="#i-arrow-l"/></svg></button>
      </div>

      <nav aria-label="Main navigation">
        <p class="nav-label">Workspace</p>
        <a class="nav-item active" href="#dashboard" data-page="dashboard"><svg class="icon" aria-hidden="true"><use href="#i-home"/></svg><span>Dashboard</span></a>
        <a class="nav-item" href="#insights" data-page="insights"><svg class="icon" aria-hidden="true"><use href="#i-trending"/></svg><span>Insights</span></a>
        <a class="nav-item" href="#tasks" data-page="tasks"><svg class="icon" aria-hidden="true"><use href="#i-check-square"/></svg><span>My Tasks</span><span class="nav-count" id="task-count">6</span></a>
        <a class="nav-item" href="#calendar" data-page="calendar"><svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg><span>My Calendar</span></a>
        <p class="nav-label">Appointments</p>
        <a class="nav-item" href="#booking" data-page="booking"><svg class="icon" aria-hidden="true"><use href="#i-search"/></svg><span>Book A Meeting</span></a>
        <a class="nav-item nav-provider" href="#availability" data-page="availability"><svg class="icon" aria-hidden="true"><use href="#i-clock"/></svg><span>My Availability</span></a>
        <a class="nav-item" href="#offers" data-page="offers"><svg class="icon" aria-hidden="true"><use href="#i-star"/></svg><span>Offers</span><span class="nav-count" id="offer-count" hidden></span></a>
        <a class="nav-item" href="#messages" data-page="messages"><svg class="icon" aria-hidden="true"><use href="#i-chat"/></svg><span>Messages</span><span class="nav-count" id="message-count" hidden></span></a>
        <p class="nav-label nav-creator">Creators</p>
        <a class="nav-item nav-creator" href="#creator" data-page="creator"><svg class="icon" aria-hidden="true"><use href="#i-trending"/></svg><span>Creator dashboard</span></a>
        <a class="nav-item nav-creator" href="#moderation" data-page="moderation"><svg class="icon" aria-hidden="true"><use href="#i-shield"/></svg><span>Moderation</span></a>
        <p class="nav-label">Account</p>
        <a class="nav-item" href="#settings" data-page="settings"><svg class="icon" aria-hidden="true"><use href="#i-settings"/></svg><span>Profile & Settings</span></a>
        <a class="nav-item" href="logout.php" id="logout-button"><svg class="icon" aria-hidden="true"><use href="#i-logout"/></svg><span>Log out</span></a>
        <a class="nav-item nav-guest nav-signup" href="register.php" id="guest-signup-button"><svg class="icon" aria-hidden="true"><use href="#i-user"/></svg><span>Sign up</span></a>
        <a class="nav-item nav-guest" href="login.php" id="guest-login-button"><svg class="icon" aria-hidden="true"><use href="#i-arrow-r"/></svg><span>Log in</span></a>
      </nav>

      <div class="sidebar-card">
        <div class="mini-orbit"><svg class="ico" aria-hidden="true"><use href="#i-arrow-ur"/></svg></div>
        <strong>Stay on track</strong>
        <p id="sidebar-track-text">Your weekly plan at a glance.</p>
        <div class="tiny-progress"><i id="sidebar-track-bar" style="width:0%"></i></div>
      </div>

      <div class="user-mini">
        <div class="avatar avatar-purple" id="sidebar-avatar">P</div>
        <div><strong>Planifier</strong><small>Student · Provider</small></div>
        <button aria-label="More options" id="user-menu-button" aria-haspopup="menu" aria-expanded="false" aria-controls="user-menu"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button>
        <div class="user-menu" id="user-menu" hidden role="menu">
          <button type="button" role="menuitem" data-user-action="settings"><svg class="ico" aria-hidden="true"><use href="#i-settings"/></svg> Profile &amp; Settings</button>
          <button type="button" role="menuitem" class="nav-guest" data-user-action="signup"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg> Sign up</button>
          <button type="button" role="menuitem" data-user-action="auth"><svg class="ico" aria-hidden="true" id="user-menu-auth-icon"><use href="#i-arrow-r" id="user-menu-auth-use"/></svg> <span id="user-menu-auth-label">Log in</span></button>
        </div>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <button class="menu-button" id="menu-button" aria-label="Open menu"><svg class="ico" aria-hidden="true"><use href="#i-menu"/></svg></button>
        <label class="global-search"><span><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg></span><input id="global-search" type="search" placeholder="Search tasks, people, appointments…"><kbd>⌘ K</kbd></label>
        <div class="top-actions">
          <button class="icon-button" id="theme-toggle" aria-label="Toggle dark mode"><svg class="ico" aria-hidden="true"><use href="#i-moon"/></svg></button>
          <button class="icon-button" id="notification-button" aria-label="Notifications" aria-expanded="false" aria-controls="notification-panel"><svg class="ico" aria-hidden="true"><use href="#i-bell"/></svg><span class="notification-dot"></span></button>
          <button class="icon-button" id="focus-session-button" aria-label="Start a focus session"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg></button>
          <button class="icon-button" id="shortcuts-button" aria-label="Keyboard shortcuts"><svg class="ico" aria-hidden="true"><use href="#i-keyboard"/></svg></button>
          <button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New task</button>
        </div>
      </header>

      <!-- topbar notifications dropdown -->
      <div class="notif-panel" id="notification-panel" hidden role="dialog" aria-label="Notifications">
        <div class="notif-panel-head"><div><p class="eyebrow">Today</p><h3>Notifications</h3></div><button class="text-button" id="notif-mark-read" type="button">Mark all read</button></div>
        <div class="notif-panel-list" id="notification-list"></div>
        <div class="notif-panel-foot"><div class="notif-remind"><small id="notif-status">Reminders appear here — deadlines and meetings, once per event.</small></div><button class="text-button" data-page-link="calendar" type="button">Open calendar <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
      </div>

      <div id="toast" class="toast" role="status" aria-live="polite"></div>

      <!-- DASHBOARD -->
      <section class="page active" id="page-dashboard" data-title="Dashboard">
        <div class="page-heading split">
          <div><p class="eyebrow" id="dashboard-date">Today</p><h1 id="dashboard-greeting">Good day, Planifier</h1><p>Here’s what needs your attention today.</p></div>
          <div class="heading-actions"><button class="secondary-button" data-page-link="calendar">View calendar</button><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add task</button></div>
        </div>

        <!-- optional one-line banner, customised in Profile & Settings → Appearance -->
        <div class="dash-banner" id="dash-banner" hidden>
          <span class="db-mark" aria-hidden="true"></span>
          <p id="dash-banner-text">Plan the day, protect the focus block, close the loop.</p>
        </div>

        <aside class="first-run" id="first-run" hidden aria-label="Getting started checklist">
          <div class="fr-intro">
            <p class="eyebrow">Start here</p>
            <h2>Three moves and you’re set</h2>
            <p class="fr-note">This card gets out of your way once all three are done.</p>
          </div>
          <ol class="fr-steps">
            <li data-fr="complete"><i aria-hidden="true"></i><span>Complete a task</span></li>
            <li data-fr="calendar"><i aria-hidden="true"></i><span>Open your calendar</span></li>
            <li data-fr="focus"><i aria-hidden="true"></i><span>Start a focus session</span></li>
          </ol>
        </aside>

        <div class="metrics-grid">
          <article class="metric-card dark"><span class="metric-icon"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span><p>Tasks completed</p><strong><span id="completed-metric">0</span><small id="completed-total"> / 0</small></strong><div class="metric-foot"><span id="completed-note">From your board</span></div></article>
          <article class="metric-card"><span class="metric-icon violet"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg></span><p>Focus time</p><strong><span id="focus-metric">0.0</span><small> hrs</small></strong><div class="spark-bars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></article>
          <article class="metric-card"><span class="metric-icon green"><svg class="ico" aria-hidden="true"><use href="#i-trending"/></svg></span><p>Productivity</p><strong><span id="productivity-metric">0</span><small>%</small></strong><div class="ring"><span id="productivity-ring">0</span></div></article>
          <article class="metric-card"><span class="metric-icon orange"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg></span><p>Appointments</p><strong><span id="appointments-metric">0</span><small> upcoming</small></strong><div class="metric-foot"><span id="appointments-next">Nothing booked yet</span></div></article>
        </div>

        <div class="dashboard-grid">
          <article class="panel task-panel">
            <div class="panel-head"><div><p class="eyebrow">Priority queue</p><h2>Today’s tasks</h2></div><button class="text-button" data-page-link="tasks">View all <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
            <div class="progress-row"><span id="progress-label">0 of 0 completed</span><div class="progress"><i id="progress-bar" style="width:0%"></i></div><strong id="progress-pct">0%</strong></div>
            <div class="task-list" id="dashboard-task-list"></div>
          </article>

          <article class="panel schedule-panel">
            <div class="panel-head"><div><p class="eyebrow">Your agenda</p><h2>Upcoming</h2></div><button class="round-button" data-page-link="calendar" aria-label="Open calendar"><svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
            <!-- both filled by renderDashboardAgenda(): five real days from
                 today, then that day's meetings and deadlines — no canned rows -->
            <div class="date-strip" id="dash-date-strip"></div>
            <div class="timeline" id="dash-timeline"></div>
          </article>

          <article class="panel focus-timer" id="focus-timer">
            <div class="panel-head"><div><p class="eyebrow">Focus session</p><h2>Deep work timer</h2></div><div class="segmented" id="timer-mode"><button class="active" data-timer-mode="focus" aria-pressed="true">Focus 25</button><button data-timer-mode="break" aria-pressed="false">Break 5</button></div></div>
            <div class="fs-choices timer-durs" role="radiogroup" aria-label="Focus length">
              <button type="button" class="fs-choice" data-focus-mins="15" role="radio" aria-checked="false" title="Warm-up — the just-start dose">15 min</button>
              <button type="button" class="fs-choice active" data-focus-mins="25" role="radio" aria-checked="true" title="Pomodoro — the standard unit">25 min</button>
              <button type="button" class="fs-choice" data-focus-mins="45" role="radio" aria-checked="false" title="Deep work — one substantive task">45 min</button>
              <button type="button" class="fs-choice" data-focus-mins="60" role="radio" aria-checked="false" title="A full round hour">1 hour</button>
            </div>
            <div class="timer-body">
              <div class="timer-clock tabular" id="timer-time" role="timer" aria-label="Time remaining"><span class="sr-only" data-flip-text>25:00</span><span class="flip-digits" aria-hidden="true"></span></div>
              <div class="timer-hourglass" aria-hidden="true">
                <svg viewBox="0 0 40 64" shape-rendering="crispEdges" focusable="false">
                  <defs>
                    <!-- the glass interior: stepped pixel walls, drawn as one
                         path that is both the stroke and the clip, so sand
                         can never paint over the outline -->
                    <clipPath id="hg-inner" clipPathUnits="userSpaceOnUse">
                      <path d="M7 6 H33 V20 H28 V26 H25 V38 H28 V44 H33 V58 H7 V44 H12 V38 H15 V26 H12 V20 H7 Z"/>
                    </clipPath>
                    <!-- the drain line: --hg-sm drops the top surface from
                         y=10 (full) to y=36 (empty), bottom edge pinned -->
                    <clipPath id="hg-drain" clipPathUnits="userSpaceOnUse">
                      <rect id="hg-top-reveal" x="0" y="10" width="40" height="26"/>
                    </clipPath>
                    <!-- the fill line: --hg-fill scales the pile's own
                         stepped silhouette up from the floor centre, so the
                         bottom chamber starts empty and grows as a mound
                         (clip, never a transform on the sand itself — the
                         dither must stay pixel-crisp at every size) -->
                    <clipPath id="hg-bot-fill" clipPathUnits="userSpaceOnUse">
                      <path id="hg-bot-reveal" d="M19 40 H21 V43 H24 V47 H27 V52 H30 V55 H33 V58 H7 V55 H10 V52 H13 V47 H16 V43 H19 Z"/>
                    </clipPath>
                    <!-- 2x2 checker: the dither every grain of sand is cut
                         from, kept static while the drain clip moves -->
                    <pattern id="hg-dither" width="4" height="4" patternUnits="userSpaceOnUse">
                      <rect class="hg-dith-on" x="0" y="0" width="2" height="2"/>
                      <rect class="hg-dith-on" x="2" y="2" width="2" height="2"/>
                    </pattern>
                  </defs>
                  <g class="hg-glass">
                    <g clip-path="url(#hg-inner)">
                      <path class="hg-sand-top" clip-path="url(#hg-drain)"
                            d="M7 10 H33 V20 H29 V26 H26 V31 H24 V34 H21 L20 36 L19 34 H16 V31 H14 V26 H11 V20 H7 Z"/>
                      <rect class="hg-stream-line" x="19" y="34" width="2" height="24"/>
                      <!-- four 2x2 pixel grains tick down the neck while focus runs -->
                      <g class="hg-grains">
                        <rect class="hg-grain" x="19" y="34" width="2" height="2"/>
                        <rect class="hg-grain" x="19" y="34" width="2" height="2"/>
                        <rect class="hg-grain" x="19" y="34" width="2" height="2"/>
                        <rect class="hg-grain" x="19" y="34" width="2" height="2"/>
                      </g>
                      <path class="hg-sand-bot" clip-path="url(#hg-bot-fill)"
                            d="M19 40 H21 V43 H24 V47 H27 V52 H30 V55 H33 V58 H7 V55 H10 V52 H13 V47 H16 V43 H19 Z"/>
                    </g>
                    <path class="hg-outline" d="M7 6 H33 V20 H28 V26 H25 V38 H28 V44 H33 V58 H7 V44 H12 V38 H15 V26 H12 V20 H7 Z"/>
                  </g>
                  <rect class="hg-bar" x="0" y="0" width="40" height="6"/>
                  <rect class="hg-bar" x="0" y="58" width="40" height="6"/>
                </svg>
              </div>
              <div class="timer-side">
                <div class="timer-state"><span class="timer-chrono" id="timer-chrono" hidden>Chronometer</span><span id="timer-state">Ready to focus</span><span class="timer-dots" id="timer-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>
                <div class="timer-controls"><button class="primary-button" id="timer-toggle"><svg class="ico" aria-hidden="true"><use href="#i-play"/></svg> <span id="timer-toggle-label">Start</span></button><button class="secondary-button" id="timer-reset"><svg class="ico" aria-hidden="true"><use href="#i-refresh"/></svg> Reset</button></div>
              </div>
            </div>
            <p class="timer-note">Finished focus blocks add their minutes to your Focus time metric.</p>
          </article>
        </div>
      </section>

      <!-- INSIGHTS: focus statistics + week in review -->
      <section class="page" id="page-insights" data-title="Insights">
        <div class="page-heading split">
          <div><p class="eyebrow">Your patterns</p><h1>Insights</h1><p>Where your focus goes, and how the week went.</p></div>
          <div class="heading-actions"><button class="secondary-button" id="insights-refresh"><svg class="ico" aria-hidden="true"><use href="#i-refresh"/></svg> Refresh</button><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add task</button></div>
        </div>

        <div class="insights-grid">
          <article class="panel focus-stats">
            <div class="panel-head"><div><p class="eyebrow">Last 14 days</p><h2>Focus statistics</h2></div><span class="range-chip tabular" id="focus-total-chip">0 min</span></div>
            <div class="stat-chips">
              <div class="stat-chip"><svg class="ico" aria-hidden="true"><use href="#i-trending"/></svg><strong id="focus-streak">0</strong><span>day streak</span></div>
              <div class="stat-chip"><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg><strong id="focus-best">0</strong><span>best streak</span></div>
              <div class="stat-chip"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg><strong id="focus-sessions">0</strong><span>sessions</span></div>
              <div class="stat-chip"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><strong id="focus-week-hrs">0</strong><span>hrs this week</span></div>
            </div>
            <div class="focus-chart" id="focus-chart" role="img" aria-label="Focus minutes per day over the last 14 days"></div>
            <div class="chart-axis" id="focus-chart-axis" aria-hidden="true"></div>
            <p class="chart-note" id="focus-chart-note">Loading your focus history…</p>
            <!-- streak + collaboration badges, claimed against the server -->
            <div class="badge-shelf" id="badge-shelf" aria-label="Your badges" hidden></div>
          </article>

          <article class="panel week-review">
            <div class="panel-head"><div><p class="eyebrow">This week</p><h2>Week in review</h2></div><span class="range-chip" id="review-range"></span></div>
            <div class="review-bars">
              <div class="review-row"><span>Planned</span><div class="progress"><i id="review-planned-bar" style="width:0%"></i></div><strong id="review-planned">0</strong></div>
              <div class="review-row"><span>Completed</span><div class="progress"><i id="review-done-bar" style="width:0%"></i></div><strong id="review-done">0</strong></div>
              <div class="review-row"><span>Focus</span><div class="progress"><i id="review-focus-bar" style="width:0%"></i></div><strong id="review-focus">0 h</strong></div>
              <div class="review-row"><span>Meetings</span><div class="progress"><i id="review-meetings-bar" style="width:0%"></i></div><strong id="review-meetings">0</strong></div>
            </div>
            <div class="review-score">
              <div class="ring"><span id="review-ring">0</span></div>
              <div><strong id="review-verdict">—</strong><p id="review-summary">—</p></div>
            </div>
            <div class="review-slipped">
              <h3><svg class="ico" aria-hidden="true"><use href="#i-alert"/></svg> What slipped</h3>
              <ul id="review-slipped-list"><li class="slip-empty">Nothing overdue — nice week.</li></ul>
            </div>
          </article>
        </div>
      </section>

      <!-- TASKS -->
      <section class="page" id="page-tasks" data-title="My Tasks">
        <div class="page-heading split"><div><p class="eyebrow">Workspace</p><h1>My Tasks</h1><p>Prioritize your work and keep every deadline visible.</p></div><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New task</button></div>
        <div class="toolbar"><div class="segmented"><button class="active" data-task-view="board">Board</button><button data-task-view="list">List</button></div><label class="small-search"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg> <input id="task-search" placeholder="Search tasks"></label><select id="priority-filter" aria-label="Filter by priority"><option value="all">All priorities</option><option>High</option><option>Medium</option><option>Low</option></select><select id="task-sort" aria-label="Sort tasks"><option value="smart" selected>Sort: due × priority</option><option value="due">Sort: due date</option><option value="priority">Sort: priority</option><option value="manual">Sort: manual</option></select></div>
        <!-- shared lists: the study-group bar above the board (signed-in only) -->
        <div class="shared-bar" id="shared-bar" hidden><span class="shared-label"><svg class="ico" aria-hidden="true"><use href="#i-users"/></svg> Shared lists</span><div class="shared-chips" id="shared-chips"></div><button type="button" class="text-button shared-new" id="new-list-btn"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New list</button></div>
        <div class="kanban" id="kanban"></div>
        <div class="kanban-delete" id="kanban-delete" hidden><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg> Drag a task here to delete</div>

        <!-- the shared three-dots menu: one popover serves every task card
             and table row, positioned next to the button that opened it -->
        <div class="task-menu" id="task-menu" hidden role="menu" aria-label="Task actions">
          <button type="button" role="menuitem" data-tm="edit"><svg class="ico" aria-hidden="true"><use href="#i-settings"/></svg> Edit</button>
          <button type="button" role="menuitem" data-tm="complete"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg> <span data-tm-label>Mark complete</span></button>
          <button type="button" role="menuitem" data-tm="duplicate"><svg class="ico" aria-hidden="true"><use href="#i-copy"/></svg> Duplicate</button>
          <button type="button" role="menuitem" data-tm="comments"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg> Comments <span class="tm-count" data-tm-comments hidden></span></button>
          <span class="tm-group" role="presentation">Move to</span>
          <div class="tm-move" role="group" aria-label="Move to column">
            <button type="button" role="menuitemradio" data-tm="move" data-status="To do">To do</button>
            <button type="button" role="menuitemradio" data-tm="move" data-status="In progress">In progress</button>
            <button type="button" role="menuitemradio" data-tm="move" data-status="Completed">Done</button>
          </div>
          <hr>
          <button type="button" role="menuitem" data-tm="delete" class="tm-danger"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg> Delete</button>
        </div>
        <div class="task-table-wrap" id="task-table-wrap" hidden><table class="task-table"><thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Deadline</th><th></th></tr></thead><tbody id="task-table-body"></tbody></table></div>
      </section>

      <!-- CALENDAR -->
      <section class="page" id="page-calendar" data-title="My Calendar">
        <div class="page-heading split"><div><p class="eyebrow" id="cal-eyebrow">November 2026</p><h1>My Calendar</h1><p>Tasks and appointments, together in one view.</p></div><div class="heading-actions"><div class="segmented" id="cal-view"><button class="active" data-cal-view="month" aria-pressed="true">Month</button><button data-cal-view="week" aria-pressed="false">Week</button></div><button class="secondary-button" id="cal-today">Today</button><button class="secondary-button" id="cal-export"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg> Export</button><button class="secondary-button" id="cal-import"><svg class="ico" aria-hidden="true"><use href="#i-upload"/></svg> Import</button><button class="secondary-button" id="cal-subscribe"><svg class="ico" aria-hidden="true"><use href="#i-link"/></svg> Subscribe</button><input type="file" id="ics-file" accept=".ics,text/calendar" hidden><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add</button></div></div>
        <div class="calendar-layout">
          <article class="panel calendar-panel"><div class="calendar-head"><button aria-label="Previous month" data-cal-nav="prev"><svg class="ico" aria-hidden="true"><use href="#i-arrow-l"/></svg></button><h2 id="cal-title">November 2026</h2><button aria-label="Next month" data-cal-nav="next"><svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div><div class="weekdays"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div><div class="month-grid" id="month-grid"></div></article>
          <aside class="panel day-agenda"><p class="eyebrow" id="agenda-weekday">Friday</p><h2 id="agenda-date">November 13</h2><div class="agenda-big-day" id="agenda-daynum">13</div><div class="agenda-events" id="agenda-events"></div></aside>
        </div>
        <div class="panel week-view" id="week-view" hidden></div>
      </section>

      <!-- BOOKING -->
      <section class="page" id="page-booking" data-title="Book A Meeting">
        <div class="page-heading"><p class="eyebrow">Connect & collaborate</p><h1>Book A Meeting</h1><p>Find the right person and choose a time that works for both of you.</p></div>
        <div class="booking-search"><span><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg></span><input id="provider-search" placeholder="Search by name, skill, or service"><button>Search</button></div>
        <!-- real facets of the published offers: how fast a booking confirms -->
        <div class="chip-row" id="provider-chips"><button class="active" data-chip="all">All offers</button><button data-chip="instant">Instant confirm</button><button data-chip="approval">On approval</button></div>
        <div class="provider-layout"><div class="provider-grid" id="provider-grid"></div><aside class="panel booking-summary" id="booking-summary"><div class="empty-booking"><div><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg></div><h3>Select a provider</h3><p>Choose someone to see their available appointment slots.</p></div></aside></div>
      </section>

      <!-- AVAILABILITY -->
      <section class="page" id="page-availability" data-title="My Availability">
        <div class="page-heading split"><div><p class="eyebrow">Provider workspace</p><h1>My Availability</h1><p>Publish times when other users can book an appointment with you.</p></div><button class="primary-button" data-action="new-slot"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add time slot</button></div>
        <div class="availability-layout">
          <article class="panel weekly-availability"><div class="panel-head"><div><p class="eyebrow">Recurring schedule</p><h2>Weekly hours</h2></div><label class="switch-row"><input type="checkbox" id="weekly-active" name="weekly-active" checked><span></span>Active</label></div><div id="availability-days"></div></article>
          <aside><article class="panel share-card"><div class="share-icon"><svg class="ico" aria-hidden="true"><use href="#i-link"/></svg></div><p class="eyebrow">Public booking page</p><h3 id="share-link-text">Sign in to get your link</h3><p>Share this link so people can book a meeting with you.</p><button class="secondary-button full" id="copy-link">Copy link</button></article><article class="panel booking-stats"><p class="eyebrow">This month</p><div><strong id="stat-bookings">0</strong><span>Bookings received</span></div><div><strong id="stat-hours">0h</strong><span>Time scheduled</span></div><div><strong id="stat-confirmed">0</strong><span>Confirmed</span></div></article></aside>
        </div>
        <article class="panel" id="unavailability-panel" style="margin-top:16px">
          <div class="panel-head">
            <div>
              <p class="eyebrow">Exceptions &amp; time off</p>
              <h2>Unavailable periods</h2>
            </div>
          </div>
          <form id="unavailability-form" class="form-grid" style="margin-top:12px" novalidate>
            <label>Start date &amp; time
              <input type="datetime-local" id="unavail-start" name="start_datetime" required>
            </label>
            <label>End date &amp; time
              <input type="datetime-local" id="unavail-end" name="end_datetime" required>
            </label>
            <label class="full-field">Reason (optional)
              <input type="text" id="unavail-reason" name="reason" maxlength="255" placeholder="e.g. Exam week, holiday, or personal appointment">
            </label>
            <div class="form-actions full-field" style="margin-top:0">
              <button type="submit" class="primary-button" id="unavail-submit">Add unavailable period</button>
            </div>
          </form>
          <p class="field-hint" id="unavail-status" hidden></p>
          <div id="unavailability-list" style="margin-top:14px"></div>
        </article>
      </section>

      <!-- OFFERS: the marketplace every role can browse; providers publish -->
      <section class="page" id="page-offers" data-title="Offers">
        <div class="page-heading split">
          <div><p class="eyebrow">Marketplace</p><h1>Offers</h1><p id="offers-lead">Browse what people are offering — book one in a couple of clicks.</p></div>
          <button class="primary-button nav-provider" id="new-offer" hidden><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New offer</button>
        </div>
        <div class="chip-row" id="offer-chips"><button class="active" data-offer-chip="all">All</button><button data-offer-chip="published">Published</button><button data-offer-chip="draft">My drafts</button></div>
        <div class="offer-grid" id="offer-grid"></div>
        <div class="panel empty-offers" id="empty-offers" hidden><div><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg></div><h3>No offers yet</h3><p id="empty-offers-text">When someone publishes an offer it shows up here.</p></div>

        <div class="panel bookings-panel" id="bookings-panel" hidden>
          <div class="panel-head"><div><p class="eyebrow">Appointments</p><h2>Your bookings</h2></div></div>
          <div class="booking-columns">
            <div class="booking-column">
              <p class="pp-subhead booking-subhead">As a client</p>
              <div id="bookings-as-client"></div>
            </div>
            <div class="booking-column">
              <p class="pp-subhead booking-subhead">On your offers</p>
              <div id="bookings-as-provider"></div>
            </div>
          </div>
        </div>
      </section>

      <!-- MESSAGES: real-time direct chat -->
      <section class="page" id="page-messages" data-title="Messages">
        <div class="page-heading split chat-page-heading">
          <div>
            <p class="eyebrow">Real-time messaging</p>
            <h1>Messages</h1>
            <p>Instant direct chat with students and service providers — bookings, files, and updates.</p>
          </div>
          <div class="heading-actions chat-head-actions">
            <span class="chat-conn-pill" id="chat-conn-status" data-state="connecting" aria-live="polite"><i class="chat-conn-dot" aria-hidden="true"></i><span id="chat-conn-label">Connecting…</span></span>
            <button type="button" class="primary-button" id="chat-new-btn"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New message</button>
          </div>
        </div>
        <!-- unread @mentions, one click each: opening the thread clears them -->
        <div class="mention-wrap" id="mention-wrap" hidden>
          <button type="button" class="mention-bar" id="mention-bar"><svg class="ico" aria-hidden="true"><use href="#i-badge"/></svg><span>Mentions</span><span class="cc-unread" id="mention-count">0</span></button>
          <div class="mention-list" id="mention-list" hidden></div>
        </div>
        <div class="chat-layout" id="chat-layout">
          <aside class="panel chat-sidebar" id="chat-sidebar" aria-label="Conversations">
            <div class="chat-sidebar-top">
              <div class="chat-search-wrap">
                <svg class="ico" aria-hidden="true"><use href="#i-search"/></svg>
                <label for="chat-search" class="visually-hidden">Search conversations</label>
                <input type="search" id="chat-search" placeholder="Search messages or people…" autocomplete="off">
              </div>
              <div class="segmented chat-filter-tabs" id="chat-filter-tabs" role="tablist" aria-label="Conversation filter">
                <button type="button" class="active" data-chat-filter="active" role="tab" aria-selected="true">Active</button>
                <button type="button" data-chat-filter="archived" role="tab" aria-selected="false">Archived</button>
              </div>
            </div>
            <div class="chat-list" id="chat-list" role="listbox" aria-label="Conversation list">
              <div class="chat-list-empty">No conversations yet.</div>
            </div>
          </aside>

          <section class="panel chat-thread" id="chat-thread" aria-label="Active conversation">
            <div class="chat-empty" id="chat-empty">
              <span class="chat-empty-circle"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg></span>
              <h3>Your messages</h3>
              <p>Select a conversation on the left, message a service provider, or start a new chat.</p>
              <button type="button" class="secondary-button" id="chat-empty-new-btn"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Start a conversation</button>
            </div>

            <header class="chat-head" id="chat-head" hidden>
              <button type="button" class="icon-button chat-back-btn" id="chat-back-btn" aria-label="Back to conversations"><svg class="ico" aria-hidden="true"><use href="#i-arrow-l"/></svg></button>
              <div class="chat-head-avatar-wrap">
                <div class="avatar" id="chat-avatar">?</div>
                <span class="chat-online-dot" id="chat-head-online" hidden aria-hidden="true"></span>
              </div>
              <div class="chat-head-info">
                <strong id="chat-name">—</strong>
                <small id="chat-status" aria-live="polite">—</small>
              </div>
              <div class="chat-head-menu-wrap">
                <button type="button" class="icon-button" id="chat-menu-btn" aria-label="Conversation options" aria-expanded="false" aria-controls="chat-menu"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button>
                <div class="chat-dropdown" id="chat-menu" role="menu" hidden>
                  <button type="button" role="menuitem" data-chat-action="mute"><svg class="ico" aria-hidden="true"><use href="#i-bell-off"/></svg> <span id="chat-menu-mute-label">Mute notifications</span></button>
                  <button type="button" role="menuitem" data-chat-action="archive"><svg class="ico" aria-hidden="true"><use href="#i-archive"/></svg> <span id="chat-menu-archive-label">Archive conversation</span></button>
                  <button type="button" role="menuitem" data-chat-action="hide"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg> <span>Delete chat for me</span></button>
                  <button type="button" role="menuitem" class="danger" data-chat-action="block"><svg class="ico" aria-hidden="true"><use href="#i-ban"/></svg> <span id="chat-menu-block-label">Block user</span></button>
                </div>
              </div>
            </header>

            <div class="chat-context-bar" id="chat-context-bar" hidden></div>
            <div class="chat-blocked-bar" id="chat-blocked-bar" hidden></div>

            <div class="chat-body" id="chat-body" hidden>
              <div class="chat-load-older-wrap" id="chat-load-older-wrap" hidden>
                <button type="button" class="secondary-button chat-load-older-btn" id="chat-load-older">Load older messages</button>
              </div>
              <div class="chat-messages" id="chat-messages" aria-live="polite"></div>
              <div class="chat-typing-row" id="chat-typing-row" hidden aria-live="polite">
                <div class="chat-typing-bubble"><span></span><span></span><span></span></div>
                <small id="chat-typing-text">Typing…</small>
              </div>
            </div>

            <button type="button" class="chat-jump-bottom" id="chat-jump-bottom" hidden aria-label="Jump to latest messages">New messages ↓</button>

            <div class="chat-compose-wrap" id="chat-compose-wrap" hidden>
              <div class="chat-reply-bar" id="chat-reply-bar" hidden>
                <div class="chat-reply-bar-info">
                  <strong id="chat-reply-bar-title">Replying</strong>
                  <small id="chat-reply-bar-text"></small>
                </div>
                <button type="button" class="icon-button" id="chat-reply-cancel" aria-label="Cancel reply or edit"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>
              </div>

              <div class="chat-attach-preview" id="chat-attach-preview" hidden>
                <img id="chat-attach-thumb" alt="Attachment preview" hidden>
                <span class="chat-attach-file-ico" id="chat-attach-file-ico" hidden><svg class="ico" aria-hidden="true"><use href="#i-file"/></svg></span>
                <div class="chat-attach-meta">
                  <strong id="chat-attach-name"></strong>
                  <small id="chat-attach-size"></small>
                </div>
                <button type="button" class="icon-button" id="chat-attach-clear" aria-label="Remove attachment"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>
              </div>

              <div class="chat-emoji-popover" id="chat-emoji-popover" role="dialog" aria-label="Emoji picker" hidden></div>
              <div class="mention-menu" id="mention-menu" hidden role="listbox" aria-label="Mention someone"></div>

              <form class="chat-compose" id="chat-compose">
                <input type="file" id="chat-file-input" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,.docx" hidden>
                <button type="button" class="icon-button chat-tool-btn" id="chat-attach-btn" aria-label="Attach image or document"><svg class="ico" aria-hidden="true"><use href="#i-paperclip"/></svg></button>
                <button type="button" class="icon-button chat-tool-btn" id="chat-emoji-btn" aria-label="Insert emoji" aria-expanded="false" aria-controls="chat-emoji-popover"><svg class="ico" aria-hidden="true"><use href="#i-smile"/></svg></button>
                <label for="chat-input" class="visually-hidden">Write a message</label>
                <textarea id="chat-input" rows="1" maxlength="4000" placeholder="Message…" autocomplete="off"></textarea>
                <button type="submit" class="primary-button chat-send-btn" id="chat-send-btn" aria-label="Send message"><svg class="ico" aria-hidden="true"><use href="#i-send"/></svg></button>
              </form>
            </div>
          </section>
        </div>
      </section>

      <!-- MODERATION: creators only -->
      <section class="page" id="page-moderation" data-title="Moderation">
        <div class="page-heading"><p class="eyebrow">Creators</p><h1>Moderation</h1><p>Ban, verify and recommend accounts — every action is logged.</p></div>
        <div class="mod-stats" id="mod-stats"></div>
        <div class="panel mod-panel">
          <div class="panel-head"><div><p class="eyebrow">Accounts</p><h2>All users</h2></div><input id="mod-search" placeholder="Search name or e-mail" class="mod-search"></div>
          <div class="mod-table-wrap"><table class="mod-table"><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Activity</th><th>Stats</th><th class="mod-actions-col">Actions</th></tr></thead><tbody id="mod-rows"></tbody></table></div>
        </div>
        <div class="panel mod-audit">
          <div class="panel-head"><div><p class="eyebrow">Trail</p><h2>Recent actions</h2></div></div>
          <div id="mod-audit-list"></div>
        </div>
      </section>

      <!-- CREATOR DASHBOARD: creators only — every visit on the site -->
      <section class="page" id="page-creator" data-title="Creator dashboard">
        <div class="page-heading split">
          <div><p class="eyebrow">Creators</p><h1>Creator dashboard</h1><p>Every visit, member and action on Planify — live.</p></div>
          <div class="heading-actions"><button class="secondary-button" data-page-link="moderation"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg> Open moderation</button></div>
        </div>
        <div class="metrics-grid" id="creator-stats"></div>
        <div class="creator-grid">
          <div class="panel">
            <div class="panel-head"><div><p class="eyebrow">Last 14 days</p><h2>Site traffic</h2></div><span class="traffic-total" id="traffic-total"></span></div>
            <div class="traffic-chart" id="traffic-chart" role="img" aria-label="Visits per day over the last 14 days"></div>
          </div>
          <div class="panel">
            <div class="panel-head"><div><p class="eyebrow">Last 30 days</p><h2>Top pages</h2></div></div>
            <ul class="traffic-pages" id="traffic-pages"></ul>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><div><p class="eyebrow">Last 7 days</p><h2>Who is visiting</h2></div></div>
          <div class="traffic-who" id="traffic-who"></div>
        </div>
        <div class="panel">
          <div class="panel-head"><div><p class="eyebrow">Trail</p><h2>Recent creator actions</h2></div></div>
          <div id="creator-audit-list"></div>
        </div>
      </section>

      <!-- SETTINGS -->
      <section class="page" id="page-settings" data-title="Profile & Settings">
        <div class="page-heading"><p class="eyebrow">Account</p><h1>Profile & Settings</h1><p>Manage your identity, preferences and booking profile.</p></div>
        <div class="settings-layout">
          <nav class="settings-nav"><button class="active" data-settings-tab="profile"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>Profile</button><button data-settings-tab="appearance"><svg class="ico" aria-hidden="true"><use href="#i-palette"/></svg>Appearance</button><button data-settings-tab="sounds"><svg class="ico" aria-hidden="true"><use href="#i-volume"/></svg>Sounds</button><button data-settings-tab="notifications"><svg class="ico" aria-hidden="true"><use href="#i-bell"/></svg>Notifications</button><button data-settings-tab="booking-prefs"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>Booking preferences</button><button data-settings-tab="security"><svg class="ico" aria-hidden="true"><use href="#i-lock"/></svg>Security</button></nav>
          <div class="settings-panels">
            <form class="panel settings-form" id="settings-form" data-settings-panel="profile">
              <div class="pp-banner" id="profile-banner" data-style="aurora"><div class="pp-banner-layer"></div><img class="pp-banner-img" id="profile-banner-img" alt="Custom profile banner" hidden><canvas class="pp-banner-still" id="profile-banner-still" aria-hidden="true" hidden></canvas><button type="button" class="pp-banner-motion-btn" id="profile-banner-motion-toggle" hidden>Pause animation</button></div>
              <div class="panel-head pp-head"><div><p class="eyebrow">Public profile</p><h2>Profile</h2><p class="pp-lead">This is how you appear across Planify — booking pages, appointments and mentions.</p></div></div>
              <div class="pp-grid">
                <div class="pp-fields">
                  <div class="form-grid">
                    <label>First name<input name="first_name" value="Planifier" required autocomplete="given-name" maxlength="100"></label>
                    <label>Last name<input name="last_name" value="1234" required autocomplete="family-name" maxlength="100"></label>
                    <p class="full-name-row full-field">Full name <strong id="full-name-preview">Planifier 1234</strong><small class="field-hint">Your first and last name combined — change it by picking either one.</small></p>
                    <label>Username<input name="username" type="text" value="planifier" required autocomplete="username" maxlength="20" pattern="[a-z0-9][a-z0-9_]{3,18}[a-z0-9]" title="5 to 20 characters: lowercase letters, numbers or underscores" aria-describedby="username-hint"><small class="field-hint" id="username-hint">Your public handle — how people find you: 5–20 lowercase letters, numbers or underscores.</small></label>
                    <label>University<select name="university" id="profile-university" autocomplete="off"></select></label>
                    <label>Email address<input name="email" type="email" value="Planifier.Guest@emsi-edu.ma" required autocomplete="email" maxlength="150" aria-describedby="profile-email-hint"><small class="field-hint" id="profile-email-hint">Any valid e-mail address.</small></label>
                    <label>Role<select name="role" id="profile-role" autocomplete="off"><option value="Student">Student — browse offers and book</option><option value="Service provider">Service provider — publish offers</option></select><small class="field-hint" id="role-hint">Pick how you use Planify. The combined “Student &amp; Service provider” role is earned — publish 3 offers rated 4.0+ and it is added for you.</small></label>
                    <label>Timezone<select name="timezone" id="profile-timezone" autocomplete="timezone"></select></label>
                    <label class="full-field">Bio<textarea name="bio" rows="3" maxlength="500" autocomplete="off" placeholder="A short line about you — what you study, offer or are looking for.">3IIR student at EMSI. Available for PHP and Unix study sessions.</textarea><small class="field-hint"><span id="bio-count">78</span>/500 characters</small></label>
                    <label>Pronouns<input name="pronouns" maxlength="50" autocomplete="off" placeholder="e.g. they/them"></label>
                    <label>Company<input name="company" maxlength="100" autocomplete="organization" placeholder="School, club or company"></label>
                    <label>Location<input name="location" maxlength="100" autocomplete="address-level2" placeholder="Casablanca, Morocco"></label>
                    <label>Website<input name="url" type="url" autocomplete="url" placeholder="https://your-site.com"></label>
                    <label>Public email<input name="public_email" type="email" maxlength="150" autocomplete="email" placeholder="Shown on your public profile" aria-describedby="public-email-hint"><small class="field-hint" id="public-email-hint">Leave empty to keep your contact e-mail private.</small></label>
                  </div>
                  <p class="pp-subhead">Social accounts</p>
                  <div class="form-grid pp-social">
                    <label>X<input name="social_x" type="url" maxlength="255" autocomplete="url" placeholder="https://x.com/username"></label>
                    <label>LinkedIn<input name="social_linkedin" type="url" maxlength="255" autocomplete="url" placeholder="https://linkedin.com/in/username"></label>
                    <label>GitHub<input name="social_github" type="url" maxlength="255" autocomplete="url" placeholder="https://github.com/username"></label>
                  </div>
                </div>
                <aside class="pp-aside">
                  <div class="avatar avatar-purple large" id="profile-avatar">P</div>
                  <div class="pp-photo-actions">
                    <input type="file" id="photo-input" accept="image/png,image/jpeg" hidden>
                    <!-- one row, three verbs: swap it, re-crop what is there, or drop it -->
                    <div class="tri-choice" role="group" aria-label="Profile photo">
                      <button type="button" class="secondary-button" id="change-photo">Change</button>
                      <button type="button" class="secondary-button" id="resize-photo" hidden>Resize</button>
                      <button type="button" class="text-button tri-danger" id="delete-photo" hidden>Delete</button>
                    </div>
                    <p id="photo-hint">JPG or PNG, maximum 2 MB. You can crop and position it before it is saved.</p>
                  </div>
                  <div class="pp-banner-actions">
                    <p class="pp-subhead">Animated banner</p>
                    <div class="banner-row" id="banner-choices" role="group" aria-label="Profile banner style">
                      <button type="button" class="banner-swatch active" data-banner="aurora" style="--bs:linear-gradient(120deg,#1F6F50,#2B5F9E,#6C5CE7)" aria-label="Aurora"></button>
                      <button type="button" class="banner-swatch" data-banner="sunset" style="--bs:linear-gradient(120deg,#B8455F,#E07A3F,#96680F)" aria-label="Sunset"></button>
                      <button type="button" class="banner-swatch" data-banner="ocean" style="--bs:linear-gradient(120deg,#0F3D5E,#2B5F9E,#4FA3D1)" aria-label="Ocean"></button>
                      <button type="button" class="banner-swatch" data-banner="violet" style="--bs:linear-gradient(120deg,#4A2F8F,#6C5CE7,#B5A0F9)" aria-label="Violet"></button>
                      <button type="button" class="banner-swatch" data-banner="mono" style="--bs:linear-gradient(120deg,#1B1B1B,#4A4A4A,#8A8A8A)" aria-label="Monochrome"></button>
                      <button type="button" class="banner-swatch" data-banner="forest" style="--bs:linear-gradient(120deg,#123B2A,#1F6F50,#7FB69B)" aria-label="Forest"></button>
                      <button type="button" class="banner-swatch" data-banner="rose" style="--bs:linear-gradient(120deg,#7A2540,#B8455F,#F0A9B8)" aria-label="Rose"></button>
                      <button type="button" class="banner-swatch" data-banner="none" style="--bs:linear-gradient(120deg,#D8D4CB,#D8D4CB)" aria-label="No banner"></button>
                    </div>
                    <p class="field-hint">The colour drifts slowly across your profile header.</p>
                    <div class="banner-cover">
                      <input type="file" id="banner-input" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
                      <!-- the same three verbs as the photo, so the cover reads the same way -->
                      <div class="tri-choice" role="group" aria-label="Cover image">
                        <button type="button" class="secondary-button" id="banner-change">Change</button>
                        <button type="button" class="secondary-button" id="banner-resize" hidden>Resize</button>
                        <button type="button" class="text-button tri-danger" id="banner-delete" hidden>Delete</button>
                      </div>
                      <p class="field-hint" id="banner-upload-hint">Static JPG, PNG or WebP (600×150 to 3840×2160, max 3 MB), or animated GIF/WebP (600×150 to 1920×1080, max 5 MB) when supported by the server.</p>
                    </div>
                  </div>
                </aside>
              </div>
              <div class="form-actions"><button type="button" class="secondary-button" id="settings-cancel">Cancel</button><button class="primary-button">Save changes</button></div>
            </form>

            <section class="panel settings-panel" data-settings-panel="appearance" hidden><div class="panel-head"><div><p class="eyebrow">Make it yours</p><h2>Appearance</h2></div></div><div class="appearance-list"><div class="appearance-row"><div><strong>Theme</strong><p>Light, dark, or follow your system setting.</p></div><div class="segmented" id="theme-segment" role="group" aria-label="Theme"><button data-theme-choice="light" class="active">Light</button><button data-theme-choice="dark">Dark</button><button data-theme-choice="system">System</button></div></div><div class="appearance-row version-row"><div><strong>Design version</strong><p>Restyle the whole dashboard — the paper original, frosted glass, the sage admin, lavender Fluenta, ink noir, blueprint, or citrus pop.</p></div><div class="segmented" id="version-segment" role="group" aria-label="Design version"><button data-version-choice="original" class="active">Original</button><button data-version-choice="glassy">Glassy</button><button data-version-choice="aiadmin">AI Admin</button><button data-version-choice="fluenta">Fluenta</button><button data-version-choice="noir">Noir</button><button data-version-choice="blueprint">Blueprint</button><button data-version-choice="citrus">Citrus</button></div></div><div class="appearance-row"><div><strong>Accent — light mode</strong><p>The paper palette, used for actions, links and focus rings in light mode.</p></div><div class="swatch-row" id="accent-swatches" role="group" aria-label="Light mode accent colour"><button class="swatch active" data-accent-choice="green" style="--sw:#1F6F50" aria-label="Forest"></button><button class="swatch" data-accent-choice="blue" style="--sw:#2B5F9E" aria-label="Ocean"></button><button class="swatch" data-accent-choice="violet" style="--sw:#6C5CE7" aria-label="Violet"></button><button class="swatch" data-accent-choice="rose" style="--sw:#B8455F" aria-label="Rose"></button><button class="swatch" data-accent-choice="amber" style="--sw:#96680F" aria-label="Amber"></button></div></div><div class="appearance-row"><div><strong>Accent — dark mode</strong><p>A separate night palette for dark surfaces — each colour is tuned to read on night paper.</p></div><div class="swatch-row" id="accent-swatches-dark" role="group" aria-label="Dark mode accent colour"><button class="swatch active" data-accent-dark-choice="green" style="--sw:#70A38F" aria-label="Forest"></button><button class="swatch" data-accent-dark-choice="blue" style="--sw:#83ADE3" aria-label="Ocean"></button><button class="swatch" data-accent-dark-choice="violet" style="--sw:#B5A0F9" aria-label="Violet"></button><button class="swatch" data-accent-dark-choice="rose" style="--sw:#EB95A9" aria-label="Rose"></button><button class="swatch" data-accent-dark-choice="amber" style="--sw:#DCB46F" aria-label="Amber"></button></div></div><div class="appearance-row"><div><strong>Density</strong><p>Comfortable spacing, or a tighter fit for big lists.</p></div><div class="segmented" id="density-segment" role="group" aria-label="Density"><button data-density-choice="comfortable" class="active">Comfortable</button><button data-density-choice="compact">Compact</button></div></div><div class="appearance-row"><div><strong>Text size</strong><p>Scale the interface text up or down.</p></div><div class="segmented" id="textsize-segment" role="group" aria-label="Text size"><button data-textsize-choice="default" class="active">Default</button><button data-textsize-choice="large">Large</button></div></div><div class="appearance-row"><div><strong>Stay on track message</strong><p>The sidebar card’s line. Use <code>{pct}</code> for the weekly percentage — leave it empty for the default sentence.</p></div><input type="text" class="appearance-input" id="sidebar-message-input" maxlength="120" placeholder="You completed 72% of your weekly plan." aria-label="Stay on track message"></div><div class="appearance-row"><div><strong>Dashboard banner</strong><p>A one-line banner above the dashboard greeting — message, colour, and a switch to hide it.</p></div><div class="dash-banner-controls"><label class="switch-row"><input type="checkbox" id="dash-banner-toggle"><span></span>Show banner</label><input type="text" class="appearance-input" id="dash-banner-message-input" maxlength="120" placeholder="Plan the day, protect the focus block, close the loop." aria-label="Dashboard banner message"><div class="banner-row" id="dash-banner-choices" role="group" aria-label="Dashboard banner style"><button type="button" class="banner-swatch active" data-db-style="forest" style="--bs:linear-gradient(120deg,#123B2A,#1F6F50,#7FB69B)" aria-label="Forest"></button><button type="button" class="banner-swatch" data-db-style="ocean" style="--bs:linear-gradient(120deg,#0F3D5E,#2B5F9E,#4FA3D1)" aria-label="Ocean"></button><button type="button" class="banner-swatch" data-db-style="sunset" style="--bs:linear-gradient(120deg,#B8455F,#E07A3F,#96680F)" aria-label="Sunset"></button><button type="button" class="banner-swatch" data-db-style="violet" style="--bs:linear-gradient(120deg,#4A2F8F,#6C5CE7,#B5A0F9)" aria-label="Violet"></button></div></div></div></div></section>

            <section class="panel settings-panel" data-settings-panel="sounds" hidden><div class="panel-head"><div><p class="eyebrow">Cues</p><h2>Sounds</h2></div><button type="button" class="secondary-button" id="sound-preview"><svg class="ico" aria-hidden="true"><use href="#i-volume"/></svg> Preview</button></div><div class="segmented sound-target" id="sound-target" role="group" aria-label="Which event"><button class="active" data-sound-target="timer" aria-pressed="true">Timer finished</button><button data-sound-target="task" aria-pressed="false">Task completed</button></div><p class="sound-note">Pick the chime for each event — the grid below edits whichever one is selected. Every cue is synthesised in your browser: nothing to download, works offline.</p><div class="sound-controls"><label class="switch-row sound-enable"><input type="checkbox" id="sound-enabled" checked><span></span>Play a sound when a session finishes</label><div class="volume-control"><svg class="ico" aria-hidden="true"><use href="#i-volume"/></svg><input type="range" id="sound-volume" min="0" max="100" step="5" value="70" aria-label="Sound volume"><span class="volume-value" id="sound-volume-value">70%</span></div></div><div class="quiet-row"><label class="switch-row quiet-enable"><input type="checkbox" id="quiet-enabled"><span></span>Quiet hours</label><div class="quiet-times"><input type="time" id="quiet-start" value="22:00" aria-label="Quiet hours start"><span>to</span><input type="time" id="quiet-end" value="07:00" aria-label="Quiet hours end"></div><small id="quiet-hint">No sounds between these times.</small></div><div class="sound-grid" id="sound-grid"></div></section>

            <section class="panel settings-panel" data-settings-panel="notifications" hidden><div class="panel-head"><div><p class="eyebrow">Stay in the loop</p><h2>Notifications</h2></div><button type="button" class="secondary-button" id="enable-browser-notifs">Enable browser notifications</button></div><div class="notif-list"><label class="notif-row"><div><strong>Direct messages</strong><p>Show in-app and browser alerts when someone sends you a chat message.</p></div><span class="switch-row"><input type="checkbox" name="notif-messages" id="notif-messages-toggle" checked><span></span></span></label><label class="notif-row"><div><strong>Hide my online status</strong><p>Appear offline to other users while still sending and receiving messages in real time.</p></div><span class="switch-row"><input type="checkbox" name="chat-hide-online" id="chat-hide-online-toggle"><span></span></span></label><label class="notif-row"><div><strong>Booking requests</strong><p>Email me when someone books one of my slots.</p></div><span class="switch-row"><input type="checkbox" name="notif-booking" checked><span></span></span></label><label class="notif-row"><div><strong>Appointment reminders</strong><p>Send a reminder 30 minutes before each meeting.</p></div><span class="switch-row"><input type="checkbox" name="notif-reminders" checked><span></span></span></label><label class="notif-row"><div><strong>Task deadlines</strong><p>Alert me 24 hours before a task is due.</p></div><span class="switch-row"><input type="checkbox" name="notif-deadlines" checked><span></span></span></label><label class="notif-row"><div><strong>Weekly summary</strong><p>A Monday morning recap of tasks and bookings.</p></div><span class="switch-row"><input type="checkbox" name="notif-weekly"><span></span></span></label><label class="notif-row"><div><strong>Product news</strong><p>Occasional updates about what is new in Planify.</p></div><span class="switch-row"><input type="checkbox" name="notif-news"><span></span></span></label></div></section>

            <form class="panel settings-form" data-settings-panel="booking-prefs" id="booking-prefs-form" hidden><div class="panel-head"><div><p class="eyebrow">How people book you</p><h2>Booking preferences</h2></div></div><div class="form-grid"><label>Slot duration<select name="duration" autocomplete="off"><option>30 minutes</option><option selected>45 minutes</option><option>60 minutes</option></select></label><label>Minimum notice<select name="notice" autocomplete="off"><option>2 hours</option><option>12 hours</option><option selected>24 hours</option><option>48 hours</option></select></label><label>Booking mode<select name="mode" autocomplete="off"><option selected>Auto-confirm bookings</option><option>Approve each request</option></select></label><label>Default meeting place<select name="place" autocomplete="off"><option selected>Google Meet</option><option>On campus</option><option>Phone call</option></select></label><label class="full-field">Booking page note<input name="note" autocomplete="off" value="Keep it short — I reply between classes."></label></div><div class="form-actions"><button type="button" class="secondary-button" data-settings-reset="booking-prefs">Cancel</button><button class="primary-button">Save preferences</button></div></form>

            <form class="panel settings-form" data-settings-panel="security" id="security-form" hidden><div class="panel-head"><div><p class="eyebrow">Protect your account</p><h2>Security</h2></div></div><input type="text" name="username" id="security-username" autocomplete="username" hidden tabindex="-1" aria-hidden="true"><div class="form-grid"><label class="full-field">Current password<input name="current" type="password" required autocomplete="current-password" placeholder="Your current password"></label><label>New password<input name="new" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label><label>Confirm new password<input name="confirm" type="password" required autocomplete="new-password" placeholder="Repeat the new password"></label></div><label class="switch-row security-2fa"><input type="checkbox" name="security-2fa" autocomplete="off" checked><span></span>Two-factor authentication</label><div class="form-grid"><label class="full-field">Phone number — verification<input name="phone" type="tel" autocomplete="tel" placeholder="+212 6 12 34 56 78" aria-describedby="phone-verify-hint"><small class="field-hint" id="phone-verify-hint">Your phone is only used as a second factor when you sign in or reset your password — it is never shown on your profile.</small></label></div><div class="form-actions"><button type="button" class="secondary-button" id="verify-phone">Send verification code</button><button class="primary-button">Update password</button></div><div class="oauth-links-section" id="oauth-links-panel" hidden><p class="eyebrow">Sign-in methods</p><h3 style="margin:2px 0 4px;font-size:1rem">Connected accounts</h3><p class="field-hint" id="oauth-links-note" style="margin:0 0 8px">Link Google or Microsoft to sign in with one click. Linking or unlinking requires confirming your current password.</p><div class="oauth-links-list" id="oauth-links-list"></div></div></form>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div class="modal" id="task-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="task-modal-title"><div class="modal-head"><div><p class="eyebrow">Create</p><h2 id="task-modal-title">New task</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><form id="task-form"><label>Task title<input id="new-task-title" required placeholder="What needs to be done?"></label><label>Description<textarea id="new-task-description" rows="3" placeholder="Add some context…"></textarea></label><div class="form-grid"><label>Deadline<input id="new-task-deadline" type="date" required></label><label>Priority<select id="new-task-priority"><option>High</option><option selected>Medium</option><option>Low</option></select></label><label>Status<select id="new-task-status"><option>To do</option><option>In progress</option><option>Completed</option></select></label><label>Category<select id="new-task-category"><option>Study</option><option>Personal</option><option>Project</option></select></label><label id="new-task-group-field" hidden>Shared list<select id="new-task-group"><option value="">Just me</option></select></label></div><label class="switch-row task-repeat"><input type="checkbox" id="new-task-repeat"><span></span><svg class="ico" aria-hidden="true"><use href="#i-repeat"/></svg> Repeat weekly — completing it schedules next week’s copy</label><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button">Create task</button></div></form></section></div>

  <!-- shared list: create a study group, or manage one (members, invite, leave, disband) -->
  <div class="modal" id="group-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="group-modal-title"><div class="modal-head"><div><p class="eyebrow" id="group-modal-eyebrow">Shared list</p><h2 id="group-modal-title">New list</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>
    <form id="group-create-form"><label>List name<input id="group-name-input" required maxlength="80" placeholder="e.g. Database study group" autocomplete="off"></label><p class="field-hint">Everyone on the list sees its cards on their board and can move them between columns. Only you can edit or delete the cards.</p><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button">Create list</button></div></form>
    <div id="group-manage" hidden><p class="field-hint" id="group-manage-hint">Members share every card on this list.</p><ul class="group-members" id="group-members"></ul><form id="group-invite-form" class="group-invite"><input id="group-invite-input" placeholder="Username to invite" autocomplete="off" maxlength="20" aria-label="Username to invite"><button class="secondary-button" type="submit">Invite</button></form><div class="modal-actions"><button type="button" class="secondary-button" id="group-leave-btn">Leave list</button><button type="button" class="secondary-button modal-danger" id="group-disband-btn">Disband list</button></div></div>
  </section></div>

  <!-- the conversation attached to one task -->
  <div class="modal" id="comments-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="comments-title"><div class="modal-head"><div><p class="eyebrow">Discussion</p><h2 id="comments-title">Comments</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>
    <div class="comments-list" id="comments-list"></div>
    <form id="comment-form"><textarea id="comment-body" rows="2" maxlength="2000" placeholder="Add a comment… use @username to point at someone" aria-label="Add a comment"></textarea><div class="comment-compose-row"><button type="button" class="text-button" id="comment-attach-btn"><svg class="ico" aria-hidden="true"><use href="#i-copy"/></svg> Attach</button><span class="comment-file-chip" id="comment-file-chip" hidden></span><input type="file" id="comment-file-input" hidden accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.md"><button type="submit" class="primary-button">Post</button></div></form>
  </section></div>

  <div class="modal" id="slot-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true"><div class="modal-head"><div><p class="eyebrow">Availability</p><h2>Add a time slot</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><form id="slot-form"><label>Date<input id="slot-date" type="date" required></label><div class="form-grid"><label>Start time<input id="slot-start" type="time" required></label><label>End time<input id="slot-end" type="time" required></label></div><label>Meeting type<select name="meeting-type" autocomplete="off"><option>Study session</option><option>Project help</option><option>General meeting</option></select></label><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button">Publish slot</button></div></form></section></div>

  <div class="modal" id="shortcuts-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title"><div class="modal-head"><div><p class="eyebrow">Keyboard</p><h2 id="shortcuts-title">Shortcuts</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><div class="shortcut-list">
    <div class="shortcut-row"><span>Command palette</span><span class="keys"><kbd>⌘</kbd><kbd>K</kbd></span></div>
    <div class="shortcut-row"><span>This help sheet</span><span class="keys"><kbd>?</kbd></span></div>
    <div class="shortcut-row"><span>New task</span><span class="keys"><kbd>N</kbd></span></div>
    <div class="shortcut-row"><span>Search</span><span class="keys"><kbd>/</kbd></span></div>
    <div class="shortcut-row"><span>Go to dashboard</span><span class="keys"><kbd>G</kbd><kbd>D</kbd></span></div>
    <div class="shortcut-row"><span>Go to insights</span><span class="keys"><kbd>G</kbd><kbd>I</kbd></span></div>
    <div class="shortcut-row"><span>Go to tasks</span><span class="keys"><kbd>G</kbd><kbd>T</kbd></span></div>
    <div class="shortcut-row"><span>Go to calendar</span><span class="keys"><kbd>G</kbd><kbd>C</kbd></span></div>
    <div class="shortcut-row"><span>Go to booking</span><span class="keys"><kbd>G</kbd><kbd>B</kbd></span></div>
    <div class="shortcut-row"><span>Go to availability</span><span class="keys"><kbd>G</kbd><kbd>A</kbd></span></div>
    <div class="shortcut-row"><span>Go to settings</span><span class="keys"><kbd>G</kbd><kbd>S</kbd></span></div>
    <div class="shortcut-row"><span>Close any overlay</span><span class="keys"><kbd>Esc</kbd></span></div>
  </div></section></div>

  <div class="modal" id="focus-session-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="focus-session-title"><div class="modal-head"><div><p class="eyebrow">Focus session</p><h2 id="focus-session-title">Start a session</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>
    <div class="fs-block"><p class="fs-label">What are you working on?</p><div class="fs-choices" id="fs-task-list" role="radiogroup" aria-label="Task to focus on"></div></div>
    <div class="fs-block"><p class="fs-label">How long do you need?</p><div class="fs-choices" id="fs-duration-list" role="radiogroup" aria-label="Focus duration"><button type="button" class="fs-choice" data-mins="15" role="radio" aria-checked="false" title="Warm-up — the just-start dose">15 min</button><button type="button" class="fs-choice active" data-mins="25" role="radio" aria-checked="true" title="Pomodoro — the standard unit">25 min</button><button type="button" class="fs-choice" data-mins="45" role="radio" aria-checked="false" title="Deep work — one substantive task">45 min</button><button type="button" class="fs-choice" data-mins="60" role="radio" aria-checked="false" title="A full round hour">1 hour</button><button type="button" class="fs-choice" data-mins="90" role="radio" aria-checked="false" title="Flow block — one ultradian cycle">90 min</button><label class="fs-custom">Custom<input type="number" id="fs-custom-mins" min="5" max="240" step="5" placeholder="min" aria-label="Custom minutes"></label></div></div>
    <p class="fs-note">Focus mode locks the screen until the timer runs out. Leave early and the task is marked <strong>In progress</strong>.</p>
    <div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button" id="fs-start">Enter focus mode <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
  </section></div>

  <!-- ZEN FOCUS MODE — covers the whole app while a session runs -->
  <div class="zen" id="zen-overlay" hidden>
    <div class="zen-welcome" id="zen-welcome">
      <div class="zen-loader" aria-hidden="true">
        <svg viewBox="0 0 100 100" focusable="false">
          <g class="zl-badge">
            <circle class="zl-ring" cx="50" cy="50" r="45"/>
            <g class="zl-glyph">
              <path class="zl-rib" d="M24 23 H76 M24 77 H76 M24 30 L76 70 M76 23 C79 31 74 38 63 39 M24 77 C21 69 26 62 37 61"/>
            </g>
          </g>
        </svg>
      </div>
      <p class="eyebrow">Focus mode</p>
      <h2>Welcome to focus mode</h2>
      <p class="zen-sub" id="zen-welcome-sub">One task. One timer. Nothing else.</p>
      <button class="primary-button" id="zen-begin" type="button">Begin <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
    </div>
    <div class="zen-stage" id="zen-stage" hidden>
      <div class="zen-ghost" aria-hidden="true">
        <svg viewBox="0 0 100 100" focusable="false">
          <g class="zl-badge">
            <circle class="zl-ring" cx="50" cy="50" r="45"/>
            <g class="zl-glyph">
              <path class="zl-rib" d="M24 23 H76 M24 77 H76 M24 30 L76 70 M76 23 C79 31 74 38 63 39 M24 77 C21 69 26 62 37 61"/>
            </g>
          </g>
        </svg>
      </div>
      <p class="zen-eyebrow" id="zen-task-label">Free focus</p>
      <div class="zen-clock tabular" id="zen-clock" role="timer" aria-label="Focus time remaining"><span class="sr-only" data-flip-text>25:00</span><span class="flip-digits" aria-hidden="true"></span></div>
      <div class="zen-bar"><i id="zen-bar-fill"></i></div>
      <p class="zen-sub" id="zen-hint">Stay with it until the timer runs out.</p>
      <button class="secondary-button zen-leave" id="zen-leave" type="button" aria-label="Hold to leave focus mode"><span class="zen-leave-fill" aria-hidden="true"></span><span class="zen-leave-label">Hold to leave focus mode</span></button>
      <p class="zen-leave-hint" id="zen-leave-hint" aria-live="polite"></p>
    </div>
    <div class="zen-done" id="zen-done" hidden>
      <span class="zen-check"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span>
      <h2>Session complete</h2>
      <p class="zen-sub" id="zen-done-sub">25 min added to Focus time.</p>
    </div>
  </div>

  <div class="modal palette" id="command-palette" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card palette-card" role="dialog" aria-modal="true" aria-label="Command palette"><div class="palette-search"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg><input id="palette-input" type="text" placeholder="Search pages, tasks and actions…" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div><div class="palette-results" id="palette-results" role="listbox" aria-label="Results"></div><div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to run</span></div></section></div>

  <div class="modal" id="photo-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="photo-modal-title"><div class="modal-head"><div><p class="eyebrow">Profile photo</p><h2 id="photo-modal-title">Position your photo</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><div class="photo-stage" id="photo-stage" role="img" aria-label="Photo positioning preview"></div><label class="photo-zoom">Zoom<input type="range" id="photo-zoom" min="100" max="300" step="5" value="100" aria-label="Zoom the photo"></label><p class="photo-hint">Drag the image to reposition it — it is cropped to a square when saved.</p><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button type="button" class="primary-button" id="photo-apply">Save photo</button></div></section></div>

  <div class="modal" id="banner-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="banner-modal-title"><div class="modal-head"><div><p class="eyebrow">Profile banner</p><h2 id="banner-modal-title">Position your banner</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><div class="banner-preview-stage" id="banner-preview-block" hidden><img id="banner-preview-img" alt="Selected banner preview"><canvas class="banner-preview-still" id="banner-preview-still" aria-hidden="true" hidden></canvas><button type="button" class="pp-banner-motion-btn" id="banner-preview-motion-toggle" hidden>Pause preview</button></div><p class="field-hint" id="banner-preview-meta" hidden></p><div class="banner-stage" id="banner-stage" role="img" aria-label="Banner positioning preview" hidden></div><label class="photo-zoom" id="banner-zoom-wrap" hidden>Zoom<input type="range" id="banner-zoom" min="100" max="260" step="5" value="100" aria-label="Zoom the banner"></label><p class="photo-hint" id="banner-crop-hint" hidden>Drag to reposition — it is cropped to a wide cover when saved.</p><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button type="button" class="primary-button" id="banner-apply">Save banner</button></div></section></div>

  <div class="modal" id="role-modal" hidden><div class="modal-backdrop"></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="role-modal-title"><div class="modal-head"><div><p class="eyebrow">Welcome to Planify</p><h2 id="role-modal-title">How will you use Planify?</h2></div></div><p class="role-lead">Pick the role that fits you — you can change it any time in Profile &amp; Settings.</p><div class="role-choices" id="role-choices"><button type="button" class="role-choice" data-role="Student"><svg class="ico" aria-hidden="true"><use href="#i-check-square"/></svg><strong>Student</strong><span>Track tasks, deadlines and your calendar.</span></button><button type="button" class="role-choice" data-role="Service provider"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><strong>Service provider</strong><span>Publish availability and take bookings.</span></button></div><p class="role-earned-note">Publish 3 offers rated 4.0+ and the combined “Student &amp; Service provider” role is added for you automatically.</p></section></div>

  <div class="modal" id="offer-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="offer-modal-title"><div class="modal-head"><div><p class="eyebrow">Offers</p><h2 id="offer-modal-title">New offer</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><form id="offer-form"><label>Title<input id="offer-title" required maxlength="255" placeholder="e.g. Maths tutoring — 45 min"></label><label>Description<textarea id="offer-description" rows="3" required maxlength="2000" placeholder="What you offer, and what the buyer gets."></textarea></label><div class="form-grid"><label>Price (MAD)<input id="offer-price" type="number" min="0" max="999999" step="0.5" value="0" required></label><label>Booking mode<select id="offer-mode"><option>Auto-confirm</option><option>Approve each request</option></select></label></div><label class="switch-row offer-draft"><input type="checkbox" id="offer-draft"><span></span>Save as draft — only you can see it</label><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button type="submit" class="primary-button">Publish offer</button></div></form></section></div>

  <div class="modal" id="chat-new-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="chat-new-modal-title"><div class="modal-head"><div><p class="eyebrow">Messages</p><h2 id="chat-new-modal-title">New conversation</h2></div><button type="button" data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><label for="chat-user-search" class="visually-hidden">Search users</label><input type="search" id="chat-user-search" placeholder="Search by name or @username…" autocomplete="off"><div class="chat-user-results" id="chat-user-results"><p class="chat-list-empty">Type a name or pick someone below.</p></div></section></div>

  <div class="modal" id="chat-lightbox-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card chat-lightbox-card" role="dialog" aria-modal="true" aria-labelledby="chat-lightbox-title"><div class="modal-head"><h2 id="chat-lightbox-title">Image preview</h2><div class="chat-lightbox-actions"><a class="secondary-button" id="chat-lightbox-download" download><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg> Download</a><button type="button" data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div></div><div class="chat-lightbox-stage"><img id="chat-lightbox-img" alt="Full size attachment preview"></div></section></div>

  <dialog class="guest-auth-dialog" id="guest-auth-dialog" closedby="any" aria-labelledby="guest-auth-title">
    <div class="guest-auth-card">
      <div class="modal-head">
        <div>
          <p class="eyebrow">Account required</p>
          <h2 id="guest-auth-title">Create a free account to book</h2>
        </div>
        <button type="button" data-close-guest-dialog aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>
      </div>
      <p class="guest-auth-offer" id="guest-auth-offer" hidden></p>
      <p class="guest-auth-message" id="guest-auth-message">Create a free Planify account to book this offer and connect with other users.</p>
      <div class="guest-auth-actions">
        <a class="primary-button" href="register.php" id="guest-auth-signup" autofocus>Sign up</a>
        <a class="secondary-button" href="login.php" id="guest-auth-login">Log in</a>
        <button type="button" class="text-button" data-close-guest-dialog>Not now</button>
      </div>
    </div>
  </dialog>

  <div class="mobile-overlay" id="mobile-overlay"></div>

  <script nonce="<?= htmlspecialchars($cspNonce, ENT_QUOTES, 'UTF-8') ?>">
  /* Installable + offline shell. Registration is best-effort: an unsupported
     context (private mode, file://) must never log an error or block the app. */
  (function () {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  })();
  </script>
  <?php if ($oauthFlash): ?>
  <div id="oauth-flash-data" hidden data-type="<?= htmlspecialchars((string) $oauthFlash['type'], ENT_QUOTES, 'UTF-8') ?>" data-message="<?= htmlspecialchars((string) $oauthFlash['message'], ENT_QUOTES, 'UTF-8') ?>"></div>
  <?php endif; ?>
</body>
</html>
