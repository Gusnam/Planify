<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Planify — tasks, appointments and availability in one place">
  <title>Planify — Productivity & Scheduling</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1A15'/%3E%3Crect x='8' y='16' width='4' height='8' fill='%23A9D9C1'/%3E%3Crect x='14' y='9' width='4' height='15' fill='%23A9D9C1'/%3E%3Crect x='20' y='13' width='4' height='11' fill='%23A9D9C1'/%3E%3C/svg%3E">
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="manifest" href="manifest.json">
  <link rel="apple-touch-icon" href="assets/icons/icon-192.png">
  <link rel="stylesheet" href="assets/css/planify.css">
  <script>
  /* apply saved appearance before first paint — avoids a light-theme flash */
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
  <script src="assets/js/universities.js" defer></script>
  <script src="assets/js/planify-core.js" defer></script>
  <script src="assets/js/planify.js" defer></script>
  <script src="assets/js/profile.js" defer></script>
</head>
<body class="intro-active">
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
    <symbol id="i-x" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
    <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>
    <symbol id="i-bell" viewBox="0 0 24 24"><path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5"/><path d="M10.2 20a2.2 2.2 0 0 0 3.6 0"/></symbol>
    <symbol id="i-dots" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-star" viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.2 1.1 5.9-5.3-2.8-5.3 2.8 1.1-5.9L3.5 9.7l5.9-.8z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></symbol>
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
        <a class="secondary-button" href="login.php">Sign in</a>
        <button class="primary-button" data-enter-app>Get started</button>
      </nav>
    </header>

    <section class="intro-hero" id="intro-top">
      <span class="kicker reveal">Tasks · Calendar · Booking in one place</span>
      <h1 class="reveal" style="--d:.08s">Plan your day.<br><em>Own your time.</em></h1>
      <p class="reveal" style="--d:.16s">Planify keeps your assignments, appointments and availability in one calm workspace — built for students and service providers who juggle everything at once.</p>
      <div class="intro-cta reveal" style="--d:.24s">
        <button class="primary-button lg" data-enter-app>Open Planify <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
        <a class="secondary-button lg" href="#intro-features">See how it works</a>
      </div>
      <div class="dateline reveal" style="--d:.32s" aria-hidden="true">
        <span>Est. 2026</span><span>6 connected screens</span><span>Front-end prototype</span><span>Built for focus</span>
      </div>
      <div class="scroll-cue reveal" style="--d:.4s"><span class="mouse"><i></i></span><small>Scroll to explore</small></div>
    </section>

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

    <section class="intro-section" id="intro-preview">
      <p class="eyebrow reveal">A look inside</p>
      <h2 class="reveal" style="--d:.08s">Designed to feel effortless</h2>
      <div class="preview-stage">
        <div class="preview-window reveal" data-tilt style="--d:.16s">
          <div class="pw-top"><i></i><i></i><i></i><span>planify — live dashboard</span></div>
          <iframe class="preview-frame" src="index.php#dashboard" title="Interactive Planify dashboard prototype" loading="lazy"></iframe>
        </div>
      </div>
    </section>

    <section class="intro-section intro-stats">
      <div class="stat reveal"><strong data-count="6">0</strong><span>connected screens</span></div>
      <div class="stat reveal" style="--d:.1s"><strong data-count="72" data-suffix="%">0</strong><span>weekly plan completed</span></div>
      <div class="stat reveal" style="--d:.2s"><strong data-count="8" data-suffix="+">0</strong><span>bookings every month</span></div>
    </section>

    <section class="intro-section intro-final">
      <h2 class="reveal">Everything in one place.<br><em>Ready when you are.</em></h2>
      <p class="reveal" style="--d:.08s">Step into the workspace and pick up exactly where your day left off.</p>
      <div class="intro-cta reveal" style="--d:.16s">
        <button class="primary-button lg" data-enter-app>Enter Planify <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
        <a class="secondary-button lg" href="register.php">Create an account</a>
      </div>
    </section>

    <footer class="intro-footer"><span>© 2026 Planify</span><span>Tasks · Appointments · Availability</span></footer>
  </div>

  <div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#dashboard" aria-label="Planify home">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <strong>Planify</strong>
      </a>

      <nav aria-label="Main navigation">
        <p class="nav-label">Workspace</p>
        <a class="nav-item active" href="#dashboard" data-page="dashboard"><svg class="icon" aria-hidden="true"><use href="#i-home"/></svg><span>Dashboard</span></a>
        <a class="nav-item" href="#insights" data-page="insights"><svg class="icon" aria-hidden="true"><use href="#i-trending"/></svg><span>Insights</span></a>
        <a class="nav-item" href="#tasks" data-page="tasks"><svg class="icon" aria-hidden="true"><use href="#i-check-square"/></svg><span>My Tasks</span><span class="nav-count" id="task-count">6</span></a>
        <a class="nav-item" href="#calendar" data-page="calendar"><svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg><span>My Calendar</span></a>
        <p class="nav-label">Appointments</p>
        <a class="nav-item" href="#booking" data-page="booking"><svg class="icon" aria-hidden="true"><use href="#i-search"/></svg><span>Book a meeting</span></a>
        <a class="nav-item" href="#availability" data-page="availability"><svg class="icon" aria-hidden="true"><use href="#i-clock"/></svg><span>My Availability</span></a>
        <p class="nav-label">Account</p>
        <a class="nav-item" href="#settings" data-page="settings"><svg class="icon" aria-hidden="true"><use href="#i-settings"/></svg><span>Profile & Settings</span></a>
        <a class="nav-item" href="logout.php" id="logout-button"><svg class="icon" aria-hidden="true"><use href="#i-logout"/></svg><span>Log out</span></a>
      </nav>

      <div class="sidebar-card">
        <div class="mini-orbit"><svg class="ico" aria-hidden="true"><use href="#i-arrow-ur"/></svg></div>
        <strong>Stay on track</strong>
        <p>You completed 72% of your weekly plan.</p>
        <div class="tiny-progress"><i></i></div>
      </div>

      <div class="user-mini">
        <div class="avatar avatar-purple">P</div>
        <div><strong>Planifier</strong><small>Student · Provider</small></div>
        <button aria-label="More options"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button>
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
        <div class="notif-panel-foot"><div class="notif-remind"><button class="text-button" id="notif-enable" type="button"><svg class="ico" aria-hidden="true"><use href="#i-bell"/></svg> Enable browser reminders</button><small id="notif-status">Deadline + meeting alerts, once per event.</small></div><button class="text-button" data-page-link="calendar" type="button">Open calendar <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
      </div>

      <div id="toast" class="toast" role="status" aria-live="polite"></div>

      <!-- DASHBOARD -->
      <section class="page active" id="page-dashboard" data-title="Dashboard">
        <div class="page-heading split">
          <div><p class="eyebrow" id="dashboard-date">Today</p><h1 id="dashboard-greeting">Good day, Planifier</h1><p>Here’s what needs your attention today.</p></div>
          <div class="heading-actions"><button class="secondary-button" data-page-link="calendar">View calendar</button><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add task</button></div>
        </div>

        <div class="metrics-grid">
          <article class="metric-card dark"><span class="metric-icon"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span><p>Tasks completed</p><strong><span id="completed-metric">12</span><small id="completed-total"> / 18</small></strong><div class="metric-foot"><span>↑ 18% this week</span><div class="avatars"><i>YK</i><i>SA</i><i>+2</i></div></div></article>
          <article class="metric-card"><span class="metric-icon violet"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg></span><p>Focus time</p><strong><span id="focus-metric">14.5</span><small> hrs</small></strong><div class="spark-bars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></article>
          <article class="metric-card"><span class="metric-icon green"><svg class="ico" aria-hidden="true"><use href="#i-trending"/></svg></span><p>Productivity</p><strong><span id="productivity-metric">82</span><small>%</small></strong><div class="ring"><span id="productivity-ring">82</span></div></article>
          <article class="metric-card"><span class="metric-icon orange"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg></span><p>Appointments</p><strong><span id="appointments-metric">4</span><small> upcoming</small></strong><div class="metric-foot"><span id="appointments-next">Next in 45 min</span></div></article>
        </div>

        <div class="dashboard-grid">
          <article class="panel task-panel">
            <div class="panel-head"><div><p class="eyebrow">Priority queue</p><h2>Today’s tasks</h2></div><button class="text-button" data-page-link="tasks">View all <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
            <div class="progress-row"><span id="progress-label">1 of 6 completed</span><div class="progress"><i id="progress-bar" style="width:17%"></i></div><strong id="progress-pct">17%</strong></div>
            <div class="task-list" id="dashboard-task-list"></div>
          </article>

          <article class="panel schedule-panel">
            <div class="panel-head"><div><p class="eyebrow">Your agenda</p><h2>Upcoming</h2></div><button class="round-button" data-page-link="calendar" aria-label="Open calendar"><svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
            <div class="date-strip" id="dash-date-strip"><button type="button"><small>MON</small><strong>10</strong></button><button type="button" class="selected"><small>TUE</small><strong>11</strong></button><button type="button"><small>WED</small><strong>12</strong></button><button type="button"><small>THU</small><strong>13</strong></button><button type="button"><small>FRI</small><strong>14</strong></button></div>
            <div class="timeline" id="dash-timeline">
              <div class="time-row"><time>09:00</time><div class="event violet-event"><small>09:00 — 09:45</small><strong>Project sync</strong><span><i class="avatar tiny">SA</i> Sara Amrani</span></div></div>
              <div class="time-row"><time>11:30</time><div class="event green-event"><small>11:30 — 12:00</small><strong>PHP office hours</strong><span><i class="avatar tiny">MY</i> Mehdi Yassine</span></div></div>
              <div class="time-row"><time>14:00</time><div class="event orange-event"><small>14:00 — 15:30</small><strong>Unix lab session</strong><span><i class="avatar tiny">YK</i> Yasmine Karim</span></div></div>
            </div>
          </article>

          <article class="panel focus-timer" id="focus-timer">
            <div class="panel-head"><div><p class="eyebrow">Focus session</p><h2>Deep work timer</h2></div><div class="segmented" id="timer-mode"><button class="active" data-timer-mode="focus" aria-pressed="true">Focus 25</button><button data-timer-mode="break" aria-pressed="false">Break 5</button></div></div>
            <div class="timer-body">
              <div class="timer-clock tabular" id="timer-time" role="timer" aria-label="Time remaining">25:00</div>
              <div class="timer-side">
                <div class="timer-state"><span id="timer-state">Ready to focus</span><span class="timer-dots" id="timer-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>
                <div class="timer-controls"><button class="primary-button" id="timer-toggle"><svg class="ico" aria-hidden="true"><use href="#i-play"/></svg> <span id="timer-toggle-label">Start</span></button><button class="secondary-button" id="timer-reset"><svg class="ico" aria-hidden="true"><use href="#i-refresh"/></svg> Reset</button></div>
              </div>
            </div>
            <p class="timer-note">Finished focus blocks add 25 minutes to your Focus time metric.</p>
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
        <div class="kanban" id="kanban"></div>
        <div class="task-table-wrap" id="task-table-wrap" hidden><table class="task-table"><thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Deadline</th><th></th></tr></thead><tbody id="task-table-body"></tbody></table></div>
      </section>

      <!-- CALENDAR -->
      <section class="page" id="page-calendar" data-title="My Calendar">
        <div class="page-heading split"><div><p class="eyebrow" id="cal-eyebrow">November 2026</p><h1>My Calendar</h1><p>Tasks and appointments, together in one view.</p></div><div class="heading-actions"><div class="segmented" id="cal-view"><button class="active" data-cal-view="month" aria-pressed="true">Month</button><button data-cal-view="week" aria-pressed="false">Week</button></div><button class="secondary-button" id="cal-today">Today</button><button class="secondary-button" id="cal-export"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg> Export</button><button class="secondary-button" id="cal-import"><svg class="ico" aria-hidden="true"><use href="#i-upload"/></svg> Import</button><input type="file" id="ics-file" accept=".ics,text/calendar" hidden><button class="primary-button" data-action="new-task"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add</button></div></div>
        <div class="calendar-layout">
          <article class="panel calendar-panel"><div class="calendar-head"><button aria-label="Previous month" data-cal-nav="prev"><svg class="ico" aria-hidden="true"><use href="#i-arrow-l"/></svg></button><h2 id="cal-title">November 2026</h2><button aria-label="Next month" data-cal-nav="next"><svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div><div class="weekdays"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div><div class="month-grid" id="month-grid"></div></article>
          <aside class="panel day-agenda"><p class="eyebrow" id="agenda-weekday">Friday</p><h2 id="agenda-date">November 13</h2><div class="agenda-big-day" id="agenda-daynum">13</div><div class="agenda-events" id="agenda-events"></div></aside>
        </div>
        <div class="panel week-view" id="week-view" hidden></div>
      </section>

      <!-- BOOKING -->
      <section class="page" id="page-booking" data-title="Book an Appointment">
        <div class="page-heading"><p class="eyebrow">Connect & collaborate</p><h1>Book an Appointment</h1><p>Find the right person and choose a time that works for both of you.</p></div>
        <div class="booking-search"><span><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg></span><input id="provider-search" placeholder="Search by name, skill, or service"><button>Search</button></div>
        <div class="chip-row" id="provider-chips"><button class="active" data-chip="all">All</button><button data-chip="study">Study partners</button><button data-chip="tutoring">Tutoring</button><button data-chip="project">Project help</button><button data-chip="career">Career advice</button></div>
        <div class="provider-layout"><div class="provider-grid" id="provider-grid"></div><aside class="panel booking-summary" id="booking-summary"><div class="empty-booking"><div><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg></div><h3>Select a provider</h3><p>Choose someone to see their available appointment slots.</p></div></aside></div>
      </section>

      <!-- AVAILABILITY -->
      <section class="page" id="page-availability" data-title="My Availability">
        <div class="page-heading split"><div><p class="eyebrow">Provider workspace</p><h1>My Availability</h1><p>Publish times when other users can book an appointment with you.</p></div><button class="primary-button" data-action="new-slot"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add time slot</button></div>
        <div class="availability-layout">
          <article class="panel weekly-availability"><div class="panel-head"><div><p class="eyebrow">Recurring schedule</p><h2>Weekly hours</h2></div><label class="switch-row"><input type="checkbox" checked><span></span>Active</label></div><div id="availability-days"></div></article>
          <aside><article class="panel share-card"><div class="share-icon"><svg class="ico" aria-hidden="true"><use href="#i-link"/></svg></div><p class="eyebrow">Public booking page</p><h3>planify.ma/abderrahmane</h3><p>Share this link so people can book a meeting with you.</p><button class="secondary-button full" id="copy-link">Copy link</button></article><article class="panel booking-stats"><p class="eyebrow">This month</p><div><strong>8</strong><span>Bookings received</span></div><div><strong>12.5h</strong><span>Time scheduled</span></div><div><strong>2</strong><span>Slots remaining</span></div></article></aside>
        </div>
      </section>

      <!-- SETTINGS -->
      <section class="page" id="page-settings" data-title="Profile & Settings">
        <div class="page-heading"><p class="eyebrow">Account</p><h1>Profile & Settings</h1><p>Manage your identity, preferences and booking profile.</p></div>
        <div class="settings-layout">
          <nav class="settings-nav"><button class="active" data-settings-tab="profile">Profile</button><button data-settings-tab="appearance">Appearance</button><button data-settings-tab="sounds">Sounds</button><button data-settings-tab="notifications">Notifications</button><button data-settings-tab="booking-prefs">Booking preferences</button><button data-settings-tab="security">Security</button></nav>
          <div class="settings-panels">
            <form class="panel settings-form" id="settings-form" data-settings-panel="profile"><div class="profile-photo"><div class="avatar avatar-purple large" id="profile-avatar">P</div><div><strong>Profile photo</strong><p>JPG or PNG, maximum 2 MB.</p><input type="file" id="photo-input" accept="image/png,image/jpeg" hidden><button type="button" class="secondary-button" id="change-photo">Change photo</button></div></div><div class="form-grid"><label>First name<input name="first_name" value="Planifier" required autocomplete="given-name"></label><label>Last name<input name="last_name" value="1234" required autocomplete="family-name"></label><label>Username<input type="text" name="username" value="planifier01" required></label><label>Email address<input name="email" type="email" value="Planifier@planify.com" required autocomplete="email" aria-describedby="profile-email-hint"><small class="field-hint" id="profile-email-hint">Format: Prenom.Nom@emsi-edu.ma</small></label><label>University<select name="university" id="profile-university"></select></label><label>Role<select id="profile-role" disabled><option value="student">Student</option><option value="provider">Service provider</option><option value="both">Student & Service provider</option></select><small class="field-hint">Your role is managed through administrator approval.</small></label><label>Timezone<select name="timezone" id="profile-timezone"><option value="Africa/Casablanca">Africa/Casablanca</option><option value="UTC">UTC</option><option value="Europe/Paris">Europe/Paris</option><option value="Europe/London">Europe/London</option><option value="America/New_York">America/New_York</option></select></label><label class="full-field">Bio<textarea name="bio" id="profile-bio" rows="4" maxlength="1000"placeholder="Tell us a little about yourself..."></textarea></label></div><div class="form-actions"><button type="button" class="secondary-button" id="settings-cancel">Cancel</button><button class="primary-button">Save changes</button></div></form>

            <section class="panel settings-panel" data-settings-panel="appearance" hidden><div class="panel-head"><div><p class="eyebrow">Make it yours</p><h2>Appearance</h2></div></div><div class="appearance-list"><div class="appearance-row"><div><strong>Theme</strong><p>Light, dark, or follow your system setting.</p></div><div class="segmented" id="theme-segment" role="group" aria-label="Theme"><button data-theme-choice="light" class="active">Light</button><button data-theme-choice="dark">Dark</button><button data-theme-choice="system">System</button></div></div><div class="appearance-row"><div><strong>Accent — light mode</strong><p>The paper palette, used for actions, links and focus rings in light mode.</p></div><div class="swatch-row" id="accent-swatches" role="group" aria-label="Light mode accent colour"><button class="swatch active" data-accent-choice="green" style="--sw:#1F6F50" aria-label="Forest"></button><button class="swatch" data-accent-choice="blue" style="--sw:#2B5F9E" aria-label="Ocean"></button><button class="swatch" data-accent-choice="violet" style="--sw:#6C5CE7" aria-label="Violet"></button><button class="swatch" data-accent-choice="rose" style="--sw:#B8455F" aria-label="Rose"></button><button class="swatch" data-accent-choice="amber" style="--sw:#96680F" aria-label="Amber"></button></div></div><div class="appearance-row"><div><strong>Accent — dark mode</strong><p>A separate night palette for dark surfaces — each colour is tuned to read on night paper.</p></div><div class="swatch-row" id="accent-swatches-dark" role="group" aria-label="Dark mode accent colour"><button class="swatch active" data-accent-dark-choice="green" style="--sw:#70A38F" aria-label="Forest"></button><button class="swatch" data-accent-dark-choice="blue" style="--sw:#83ADE3" aria-label="Ocean"></button><button class="swatch" data-accent-dark-choice="violet" style="--sw:#B5A0F9" aria-label="Violet"></button><button class="swatch" data-accent-dark-choice="rose" style="--sw:#EB95A9" aria-label="Rose"></button><button class="swatch" data-accent-dark-choice="amber" style="--sw:#DCB46F" aria-label="Amber"></button></div></div><div class="appearance-row"><div><strong>Density</strong><p>Comfortable spacing, or a tighter fit for big lists.</p></div><div class="segmented" id="density-segment" role="group" aria-label="Density"><button data-density-choice="comfortable" class="active">Comfortable</button><button data-density-choice="compact">Compact</button></div></div><div class="appearance-row"><div><strong>Text size</strong><p>Scale the interface text up or down.</p></div><div class="segmented" id="textsize-segment" role="group" aria-label="Text size"><button data-textsize-choice="default" class="active">Default</button><button data-textsize-choice="large">Large</button></div></div></div></section>

            <section class="panel settings-panel" data-settings-panel="sounds" hidden><div class="panel-head"><div><p class="eyebrow">Cues</p><h2>Sounds</h2></div><button type="button" class="secondary-button" id="sound-preview"><svg class="ico" aria-hidden="true"><use href="#i-volume"/></svg> Preview</button></div><div class="segmented sound-target" id="sound-target" role="group" aria-label="Which event"><button class="active" data-sound-target="timer" aria-pressed="true">Timer finished</button><button data-sound-target="task" aria-pressed="false">Task completed</button></div><p class="sound-note">Pick the chime for each event — the grid below edits whichever one is selected. Every cue is synthesised in your browser: nothing to download, works offline.</p><div class="sound-controls"><label class="switch-row sound-enable"><input type="checkbox" id="sound-enabled" checked><span></span>Play a sound when a session finishes</label><div class="volume-control"><svg class="ico" aria-hidden="true"><use href="#i-volume"/></svg><input type="range" id="sound-volume" min="0" max="100" step="5" value="70" aria-label="Sound volume"><span class="volume-value" id="sound-volume-value">70%</span></div></div><div class="quiet-row"><label class="switch-row quiet-enable"><input type="checkbox" id="quiet-enabled"><span></span>Quiet hours</label><div class="quiet-times"><input type="time" id="quiet-start" value="22:00" aria-label="Quiet hours start"><span>to</span><input type="time" id="quiet-end" value="07:00" aria-label="Quiet hours end"></div><small id="quiet-hint">No sounds between these times.</small></div><div class="sound-grid" id="sound-grid"></div></section>

            <section class="panel settings-panel" data-settings-panel="notifications" hidden><div class="panel-head"><div><p class="eyebrow">Stay in the loop</p><h2>Notifications</h2></div></div><div class="notif-list"><label class="notif-row"><div><strong>Booking requests</strong><p>Email me when someone books one of my slots.</p></div><span class="switch-row"><input type="checkbox" checked><span></span></span></label><label class="notif-row"><div><strong>Appointment reminders</strong><p>Send a reminder 30 minutes before each meeting.</p></div><span class="switch-row"><input type="checkbox" checked><span></span></span></label><label class="notif-row"><div><strong>Task deadlines</strong><p>Alert me 24 hours before a task is due.</p></div><span class="switch-row"><input type="checkbox" checked><span></span></span></label><label class="notif-row"><div><strong>Weekly summary</strong><p>A Monday morning recap of tasks and bookings.</p></div><span class="switch-row"><input type="checkbox"><span></span></span></label><label class="notif-row"><div><strong>Product news</strong><p>Occasional updates about what is new in Planify.</p></div><span class="switch-row"><input type="checkbox"><span></span></span></label></div></section>

            <form class="panel settings-form" data-settings-panel="booking-prefs" id="booking-prefs-form" hidden><div class="panel-head"><div><p class="eyebrow">How people book you</p><h2>Booking preferences</h2></div></div><div class="form-grid"><label>Slot duration<select name="duration"><option>30 minutes</option><option selected>45 minutes</option><option>60 minutes</option></select></label><label>Minimum notice<select name="notice"><option>2 hours</option><option>12 hours</option><option selected>24 hours</option><option>48 hours</option></select></label><label>Booking mode<select name="mode"><option selected>Auto-confirm bookings</option><option>Approve each request</option></select></label><label>Default meeting place<select name="place"><option selected>Google Meet</option><option>On campus</option><option>Phone call</option></select></label><label class="full-field">Booking page note<input name="note" value="Keep it short — I reply between classes."></label></div><div class="form-actions"><button type="button" class="secondary-button" data-settings-reset="booking-prefs">Cancel</button><button class="primary-button">Save preferences</button></div></form>

            <form class="panel settings-form" data-settings-panel="security" id="security-form" hidden><div class="panel-head"><div><p class="eyebrow">Protect your account</p><h2>Security</h2></div></div><div class="form-grid"><label class="full-field">Current password<input name="current" type="password" required placeholder="Your current password"></label><label>New password<input name="new" type="password" required minlength="8" placeholder="At least 8 characters"></label><label>Confirm new password<input name="confirm" type="password" required placeholder="Repeat the new password"></label></div><label class="switch-row security-2fa"><input type="checkbox" checked><span></span>Two-factor authentication</label><div class="form-grid"><label class="full-field">Phone number — verification<input name="phone" type="tel" autocomplete="tel" placeholder="+212 6 12 34 56 78" aria-describedby="phone-verify-hint"><small class="field-hint" id="phone-verify-hint">Your phone is only used as a second factor when you sign in or reset your password — it is never shown on your profile.</small></label></div><div class="form-actions"><button type="button" class="secondary-button" id="verify-phone">Send verification code</button><button class="primary-button">Update password</button></div></form>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div class="modal" id="task-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="task-modal-title"><div class="modal-head"><div><p class="eyebrow">Create</p><h2 id="task-modal-title">New task</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><form id="task-form"><label>Task title<input id="new-task-title" required placeholder="What needs to be done?"></label><label>Description<textarea id="new-task-description" rows="3" placeholder="Add some context…"></textarea></label><div class="form-grid"><label>Deadline<input id="new-task-deadline" type="date" required></label><label>Priority<select id="new-task-priority"><option>High</option><option selected>Medium</option><option>Low</option></select></label><label>Status<select id="new-task-status"><option>To do</option><option>In progress</option><option>Completed</option></select></label><label>Category<select id="new-task-category"><option>Study</option><option>Personal</option><option>Project</option></select></label></div><label class="switch-row task-repeat"><input type="checkbox" id="new-task-repeat"><span></span><svg class="ico" aria-hidden="true"><use href="#i-repeat"/></svg> Repeat weekly — completing it schedules next week’s copy</label><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button">Create task</button></div></form></section></div>

  <div class="modal" id="slot-modal" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card compact-modal" role="dialog" aria-modal="true"><div class="modal-head"><div><p class="eyebrow">Availability</p><h2>Add a time slot</h2></div><button data-close-modal aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><form id="slot-form"><label>Date<input id="slot-date" type="date" required></label><div class="form-grid"><label>Start time<input id="slot-start" type="time" required></label><label>End time<input id="slot-end" type="time" required></label></div><label>Meeting type<select><option>Study session</option><option>Project help</option><option>General meeting</option></select></label><div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button">Publish slot</button></div></form></section></div>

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
    <div class="fs-block"><p class="fs-label">How long do you need?</p><div class="fs-choices" id="fs-duration-list" role="radiogroup" aria-label="Focus duration"><button type="button" class="fs-choice" data-mins="15" role="radio" aria-checked="false">15 min</button><button type="button" class="fs-choice active" data-mins="25" role="radio" aria-checked="true">25 min</button><button type="button" class="fs-choice" data-mins="45" role="radio" aria-checked="false">45 min</button><button type="button" class="fs-choice" data-mins="60" role="radio" aria-checked="false">1 hour</button><label class="fs-custom">Custom<input type="number" id="fs-custom-mins" min="5" max="240" step="5" placeholder="min" aria-label="Custom minutes"></label></div></div>
    <p class="fs-note">Focus mode locks the screen until the timer runs out. Leave early and the task is marked <strong>In progress</strong>.</p>
    <div class="modal-actions"><button type="button" class="secondary-button" data-close-modal>Cancel</button><button class="primary-button" id="fs-start">Enter focus mode <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>
  </section></div>

  <!-- ZEN FOCUS MODE — covers the whole app while a session runs -->
  <div class="zen" id="zen-overlay" hidden>
    <div class="zen-welcome" id="zen-welcome">
      <span class="zen-mark"><i></i><i></i><i></i></span>
      <p class="eyebrow">Focus mode</p>
      <h2>Welcome to focus mode</h2>
      <p class="zen-sub" id="zen-welcome-sub">One task. One timer. Nothing else.</p>
      <button class="primary-button" id="zen-begin" type="button">Begin <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button>
    </div>
    <div class="zen-stage" id="zen-stage" hidden>
      <p class="zen-eyebrow" id="zen-task-label">Free focus</p>
      <div class="zen-clock tabular" id="zen-clock" role="timer" aria-label="Focus time remaining">25:00</div>
      <div class="zen-bar"><i id="zen-bar-fill"></i></div>
      <p class="zen-sub" id="zen-hint">Stay with it until the timer runs out.</p>
      <button class="secondary-button zen-leave" id="zen-leave" type="button">Leave focus mode</button>
    </div>
    <div class="zen-done" id="zen-done" hidden>
      <span class="zen-check"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span>
      <h2>Session complete</h2>
      <p class="zen-sub" id="zen-done-sub">25 min added to Focus time.</p>
    </div>
  </div>

  <div class="modal palette" id="command-palette" hidden><div class="modal-backdrop" data-close-modal></div><section class="modal-card palette-card" role="dialog" aria-modal="true" aria-label="Command palette"><div class="palette-search"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg><input id="palette-input" type="text" placeholder="Search pages, tasks and actions…" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div><div class="palette-results" id="palette-results" role="listbox" aria-label="Results"></div><div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to run</span></div></section></div>

  <div class="mobile-overlay" id="mobile-overlay"></div>
</body>
</html>
