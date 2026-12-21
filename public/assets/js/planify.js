/* Demo board dates are anchored to the day the page loads, so the guest
   workspace always shows a plausible current week — the sidebar percentage,
   the weekly review and the calendar all read the same clock. */
const seedDate = (function () {
  const base = new Date();
  const p = n => (n < 10 ? '0' : '') + n;
  return offset => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
})();

const tasks = [
  {id:1,title:'Finish PHP assignment',description:'Complete authentication and test CRUD operations.',deadline:seedDate(2),priority:'High',status:'In progress',category:'Study'},
  {id:2,title:'Prepare Unix lab report',description:'Add screenshots and write the final conclusion.',deadline:seedDate(1),priority:'High',status:'To do',category:'Study'},
  {id:3,title:'Review JavaScript chapter',description:'DOM events, arrays and object methods.',deadline:seedDate(3),priority:'Medium',status:'Completed',category:'Study'},
  {id:4,title:'Plan team presentation',description:'Split slides and assign speaking parts.',deadline:seedDate(4),priority:'Medium',status:'In progress',category:'Project'},
  {id:5,title:'Update portfolio',description:'Add the latest academic projects.',deadline:seedDate(8),priority:'Low',status:'To do',category:'Personal'},
  {id:6,title:'Submit database exercise',description:'ER diagram and SQL queries submitted.',deadline:seedDate(0),priority:'Medium',status:'Completed',category:'Study'}
];


/* ===== Planify Task API (By Gusnam)===== */

const TASK_API = '../controllers/TaskController.php';

/* ---- collaboration state (shared lists, comments, mentions, badges).
   Declared up here, ahead of the first synchronous render pass, so no
   early call can ever trip over the temporal dead zone. ---- */
let GROUPS = [];               // study groups the account sits on
let sharedFilter = null;       // board filtered to this list id, or null
let groupManageId = null;      // list whose manage modal is open
let commentsTask = null;       // task whose discussion modal is open
let pendingCommentFile = null; // attachment staged on the comment form
let BADGES = [];               // last badge catalogue from badges.php
let lastBadgeSync = 0;         // badge claims sweep at most once / 30 s
let MENTION_PEOPLE = null;     // lazy people directory behind @-mentions
let OFFERS = [];               // published offers — the booking grid reads these
let providerAvailability = null; // weekly hours of the offer picked on Book A Meeting

let CSRF_TOKEN = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
function setCsrfToken(token) {
  if (typeof token === 'string' && token.trim() !== '') {
    CSRF_TOKEN = token.trim();
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta) meta.setAttribute('content', CSRF_TOKEN);
  }
}
function csrfHeaders(extra = {}) {
  return CSRF_TOKEN ? { ...extra, 'X-CSRF-Token': CSRF_TOKEN } : { ...extra };
}
function submitLogout() {
  const f = document.createElement('form');
  f.method = 'POST';
  f.action = 'logout.php';
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'csrf_token';
  input.value = CSRF_TOKEN;
  f.appendChild(input);
  document.body.appendChild(f);
  f.submit();
}

function toDatabaseStatus(status) {
  return {
    'To do': 'pending',
    'In progress': 'in_progress',
    'Completed': 'completed'
  }[status] || 'pending';
}

function toDisplayStatus(status) {
  return {
    pending: 'To do',
    in_progress: 'In progress',
    completed: 'Completed'
  }[status] || 'To do';
}

function toDatabasePriority(priority) {
  return String(priority || 'Medium').toLowerCase();
}


function taskFromDatabase(row) {
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description || '',
    deadline: String(row.due_date).slice(0, 10),
    priority: row.priority.charAt(0).toUpperCase() + row.priority.slice(1),
    status: toDisplayStatus(row.status),
    category: row.category || 'Study',
    repeat: !!Number(row.repeat),
    /* shared list (study group) a card belongs to, if any */
    groupId: row.group_id === null || row.group_id === undefined ? null : Number(row.group_id),
    group: row.group_name || null,
    ownerId: Number(row.user_id || 0),
    comments: Number(row.comment_count || 0)
  };
}



async function taskApi(action, values = {}) {
  const body = new URLSearchParams({ action, ...values });

  const response = await fetch(TASK_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({
      'Content-Type': 'application/x-www-form-urlencoded'
    }),
    body
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Task request failed.');
  }

  return data;
}

let tasksAreRemote = false;


async function loadTasksFromDatabase() {
  const response = await fetch(TASK_API, {
    method: 'GET',
    credentials: 'same-origin'
  });

  const data = await response.json();

  if (response.status === 401) {
    tasksAreRemote = false;
    return false;
  }

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Could not load tasks.');
  }

  tasksAreRemote = true;

  tasks.splice(
    0,
    tasks.length,
    ...data.tasks.map(taskFromDatabase)
  );

  renderTasks();
  buildCalendar();
  renderInsights();

  return true;
}

// The booking page shows real published offers — there is no canned cast of
// providers. `providersFromOffers()` below shapes services.php rows for the
// cards, and confirming books through appointments.php like everywhere else.

function providersFromOffers(){
  return OFFERS.filter(o=>o.status==='published').map(o=>{
    const who=o.provider&&o.provider.name?o.provider.name:(o.provider&&o.provider.username)||'Provider';
    const whoKey=(o.provider&&o.provider.username)||who;
    return {
      id:o.id,
      providerId:Number(o.providerId)||null,   // the account behind the offer — availability is keyed by this, not by the offer id
      name:who,
      initials:(o.provider&&o.provider.initials)||who.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase(),
      role:o.title||'Meeting',
      rating:o.avgScore!==null&&o.avgScore!==undefined?Number(o.avgScore).toFixed(1):'—',
      color:avatarHue(whoKey),
      bio:o.description||'',
      skills:[o.bookingMode==='Auto-confirm'?'Instant booking':'On approval',money(o.price)],
      mode:o.bookingMode||'Auto-confirm',
      price:o.price,
      availability:Array.isArray(o.availability)?o.availability:[],
      slots:[]
    };
  });
}

/* one stable tint per account, so a person keeps the same colour across
   the booking grid, the calendar and the chat list */
function avatarHue(seed){
  let h=0;
  for(const ch of String(seed))h=(h*31+ch.charCodeAt(0))>>>0;
  return `hsl(${h%360} 34% 42%)`;
}

// Weekly hours shown on My Availability. `dow` is provider_availability's
// day_of_week: 0 = Sunday .. 6 = Saturday (JavaScript Date.getDay()).
const availability = [
  {day:'Monday',dow:1,id:null,enabled:true,start:'09:00',end:'16:00',defaultStart:'09:00',defaultEnd:'16:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Tuesday',dow:2,id:null,enabled:true,start:'10:00',end:'18:00',defaultStart:'10:00',defaultEnd:'18:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Wednesday',dow:3,id:null,enabled:true,start:'09:00',end:'15:00',defaultStart:'09:00',defaultEnd:'15:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Thursday',dow:4,id:null,enabled:false,start:'09:00',end:'17:00',defaultStart:'09:00',defaultEnd:'17:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Friday',dow:5,id:null,enabled:true,start:'14:00',end:'18:00',defaultStart:'14:00',defaultEnd:'18:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Saturday',dow:6,id:null,enabled:false,start:'09:00',end:'12:00',defaultStart:'09:00',defaultEnd:'12:00',multiBlock:false,blockCount:0,blocks:[]},
  {day:'Sunday',dow:0,id:null,enabled:false,start:'09:00',end:'12:00',defaultStart:'09:00',defaultEnd:'12:00',multiBlock:false,blockCount:0,blocks:[]}
];

// Booked appointments, rebuilt from appointments.php whenever the bookings
// panel loads — the demo ships no invented meetings, so the agenda, the
// calendar and the reminders only ever show meetings that really exist.
const meetings = [];

function syncMeetingsFromAppointments(rows){
  meetings.length = 0;
  for(const a of rows||[]){
    const when=String(a.when||'');
    const date=when.slice(0,10), time=when.slice(11,16);
    if(!date||!time||a.status==='cancelled')continue;
    meetings.push({
      id:'ap'+a.id,
      date,
      time,
      title:a.title||'Appointment',
      with:(a.other&&a.other.name)||'Booked meeting',
      tone:'violet'
    });
  }
}

function isoDate(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
const TODAY = isoDate(new Date());
/* pure logic lives in planify-core.js (shared with the node unit tests) */
const CORE = window.PLANIFY_CORE;

/* ===== Demo identity: generated guest name — the demo ships no personal data ===== */
const GUEST_NAME_KEY='planify.guest.name';
function guestName(){
  let saved='';
  try{saved=localStorage.getItem(GUEST_NAME_KEY)||'';}catch{}
  if(!/^Planifier \d+$/.test(saved)){
    saved=`Planifier ${1000+Math.floor(Math.random()*9000)}`;
    try{localStorage.setItem(GUEST_NAME_KEY,saved);}catch{}
  }
  return saved;
}
const USER_NAME=guestName();
/* what the greeting shows — the signed-in first name once the session resolves */
let DISPLAY_NAME=USER_NAME;

/* ===== Connection lost — one full-screen card for a dropped network or a
   dead server (controllers/ErrorPage.php renders the server-side twin).
   The fetch wrapper goes in before the first request: a network-level
   failure rethrows exactly as before, it only raises the card on the way
   past, and one live answer takes the card down again. ===== */
const netGuard = { el:null, shown:false, dismissed:false, prevFocus:null };

function buildConnectionCard(){
  const wrap=document.createElement('div');
  wrap.className='connection-lost';
  wrap.id='connection-lost';
  wrap.hidden=true;
  wrap.setAttribute('role','alertdialog');
  wrap.setAttribute('aria-modal','true');
  wrap.setAttribute('aria-labelledby','connection-title');
  wrap.innerHTML=
    '<div class="auth-card">'+
      '<a class="brand" href="index.php" aria-label="Planify home">'+
        '<span class="brand-mark"><i></i><i></i><i></i></span>'+
        '<strong>Planify</strong>'+
      '</a>'+
      '<p class="eyebrow">Connection lost</p>'+
      '<h1 id="connection-title">We cannot reach Planify</h1>'+
      '<p class="lead">Your network dropped or the server stopped answering. Nothing you saved is lost — try again when you are back.</p>'+
      '<button type="button" class="primary-button full lg" data-connection-retry>Try again</button>'+
      '<p class="auth-switch"><a href="#" data-connection-dismiss>Keep working offline</a></p>'+
    '</div>';
  wrap.querySelector('[data-connection-retry]').addEventListener('click', retryConnection);
  wrap.querySelector('[data-connection-dismiss]').addEventListener('click', function(e){ e.preventDefault(); dismissConnection(); });
  document.body.appendChild(wrap);
  return wrap;
}

function showConnectionLost(){
  if(netGuard.shown || netGuard.dismissed || !document.body) return;
  if(!netGuard.el) netGuard.el=buildConnectionCard();
  netGuard.prevFocus=document.activeElement;
  netGuard.el.hidden=false;
  netGuard.shown=true;
  const retry=netGuard.el.querySelector('[data-connection-retry]');
  if(retry) retry.focus();
}

function hideConnectionLost(){
  if(!netGuard.shown) return;
  netGuard.shown=false;
  if(netGuard.el) netGuard.el.hidden=true;
  const prev=netGuard.prevFocus;
  netGuard.prevFocus=null;
  if(prev && typeof prev.focus==='function'){ try{ prev.focus(); }catch(e){} }
}

function dismissConnection(){
  netGuard.dismissed=true;
  hideConnectionLost();
}

/* Try again probes the session endpoint: any live answer means the server
   is back and the page reloads into fresh state; a refusal keeps the card
   up so nothing pretends the connection returned. */
function retryConnection(){
  const retry=netGuard.el && netGuard.el.querySelector('[data-connection-retry]');
  if(retry){ retry.disabled=true; retry.textContent='Reconnecting…'; }
  fetch('session-status.php',{credentials:'same-origin'}).then(function(res){
    if(res.ok){ location.reload(); return; }
    if(retry){ retry.disabled=false; retry.textContent='Try again'; }
  }).catch(function(){
    if(retry){ retry.disabled=false; retry.textContent='Try again'; }
  });
}

window.addEventListener('offline', showConnectionLost);
window.addEventListener('online', function(){ netGuard.dismissed=false; hideConnectionLost(); });
document.addEventListener('keydown', function(e){
  if(netGuard.shown && e.key==='Escape') dismissConnection();
});

/* same request, same response, same rethrown error — a network-level
   failure just raises the card first */
const nativeFetch = window.fetch.bind(window);
window.fetch = function(){
  return nativeFetch.apply(null, arguments).then(function(res){
    netGuard.dismissed=false;
    if(netGuard.shown) hideConnectionLost();
    return res;
  }, function(err){
    if(err && err.name==='TypeError') showConnectionLost();
    throw err;
  });
};

if(navigator.onLine===false) showConnectionLost();

/* Gusnam put he's touch here */
/* check session status on page load — if the user is logged in, the server returns their name and email, otherwise it returns a guest identity */
/* One session probe per page: the guest-identity check at the top of the
   file and the auth bootstrap at the bottom both need the answer, and a
   second round trip on boot just queues behind the others (plus logs
   "Logged-in user" twice). The first call owns the fetch; a failed probe
   (null) clears the memo so an explicit later retry still works. */
let sessionStatusPromise=null;
async function checkSessionStatus() {
    if(sessionStatusPromise)return sessionStatusPromise;
    sessionStatusPromise=(async()=>{
    try {
        const response = await fetch('session-status.php', {
            credentials: 'same-origin'
        });

        if (!response.ok) {
            throw new Error('Session check failed: ' + response.status);
        }

        const data = await response.json();
        if (data && data.csrfToken) {
            setCsrfToken(data.csrfToken);
        }

        if (data.authenticated) {
            console.log('Logged-in user:', data.user);
        } else {
            console.log('Visitor is using guest mode.');
        }

        return data;

    } catch (error) {
        console.error('Could not check session:', error);
        return null;
    }finally{
        /* a null answer means "retry next time" — see the note above */
        sessionStatusPromise.then(d=>{if(!d)sessionStatusPromise=null;});
    }
    })();
    return sessionStatusPromise;
}

/* the same generated identity drives the greeting, the sidebar card and the profile form */
function applyGuestIdentity(){
  const first=(USER_NAME.split(/\s+/)[0]||'Planifier')[0].toUpperCase();
  const sideName=document.querySelector('.user-mini strong');
  if(sideName)sideName.textContent=USER_NAME;
  const sideAvatar=document.querySelector('.user-mini .avatar');
  if(sideAvatar)sideAvatar.textContent=first;
  const profileAvatar=document.querySelector('#profile-avatar');
  if(profileAvatar)profileAvatar.textContent=first;
  const nameParts=USER_NAME.split(/\s+/);
  const firstName=document.querySelector('#settings-form [name="first_name"]');
  if(firstName)firstName.value=nameParts[0]||'Planifier';
  const lastName=document.querySelector('#settings-form [name="last_name"]');
  if(lastName)lastName.value=nameParts.slice(1).join(' ');
  if(typeof syncFullName==='function')syncFullName();
  if(typeof syncBioCount==='function')syncBioCount();
  if(typeof snapshotForm==='function'){
    settingsInitial=snapshotForm();
    settingsInitialBanner=document.querySelector('#banner-choices .banner-swatch.active')?.dataset.banner||'aurora';
  }
}

//Gusnam: Apply the demo identity only when the visitor is not authenticated. This ensures that logged-in users see their own profile information, while guests see a generated identity.
// Apply demo identity only when the visitor is not authenticated.
checkSessionStatus().then(session => {
    if (!session?.authenticated) {
        applyGuestIdentity();
    }
});

const pages = document.querySelectorAll('.page');
const navItems = document.querySelectorAll('.nav-item[data-page]');
const toast = document.querySelector('#toast');
let toastTimer;
let selectedProvider = null;
let selectedSlot = null;
/* The signed-in member's own appointments, cached from the last bookings
   load so the slot picker can grey out hours that are already taken. */
let MY_APPOINTMENTS = [];
/* service_id -> score, for the reviews this account has already posted. */
let RATED = new Map();
let selectedChip = 'all';
let bookDate = TODAY;
const now = new Date();
let calYear = now.getFullYear();
let calMonth = now.getMonth();
let calSelected = TODAY;
let calView = 'month'; // 'month' | 'week'
const emptyBookingHTML = document.querySelector('#booking-summary').innerHTML;

/* zen focus-mode state — declared up here so every handler can read it */
const zen = { active:false, phase:'idle', taskId:null, task:null, mins:25, left:0,
  tick:null, welcomeTimer:null, confirmTimer:null, confirmLeave:false, pendingToast:null };

function showToast(message,undo){
  toast.replaceChildren();
  const msg=document.createElement('span');
  msg.className='toast-msg';
  msg.textContent=message;
  toast.appendChild(msg);
  if(typeof undo==='function'){
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='toast-undo';
    /* Undo pill (Spectrum UI port) — a countdown ring drains over the
       toast's lifetime so you can see how long the undo stays available */
    const ring=document.createElementNS('http://www.w3.org/2000/svg','svg');
    ring.setAttribute('class','toast-ring');
    ring.setAttribute('viewBox','0 0 24 24');
    ring.setAttribute('aria-hidden','true');
    const ringCircle=(cls)=>{
      const c=document.createElementNS('http://www.w3.org/2000/svg','circle');
      c.setAttribute('cx','12');c.setAttribute('cy','12');c.setAttribute('r','9');
      c.setAttribute('class',cls);
      return c;
    };
    ring.appendChild(ringCircle('toast-ring-track'));
    ring.appendChild(ringCircle('toast-ring-drain'));
    const label=document.createElement('span');
    label.textContent='Undo';
    btn.appendChild(ring);
    btn.appendChild(label);
    btn.addEventListener('click',()=>{clearTimeout(toastTimer);toast.classList.remove('show');undo();});
    toast.appendChild(btn);
  }
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove('show'),undo?5200:2600);
}

function openPage(name){
  /* look the chrome elements up before any class write: after the toggles
     below, a querySelector would run against a dirty tree and force the
     style recalc synchronously (the trace pinned 553 ms of forced reflow
     to this function across a navigation session) */
  const sidebar=document.querySelector('#sidebar');
  const overlay=document.querySelector('#mobile-overlay');
  pages.forEach(page=>page.classList.toggle('active',page.id===`page-${name}`));
  navItems.forEach(item=>item.classList.toggle('active',item.dataset.page===name));
  if(name==='calendar')firstRun.step('calendar');
  if(name==='dashboard')countUpMetrics();
  if(name==='creator')loadTraffic();
  if(name==='messages')loadConversations();
  if(sidebar)sidebar.classList.remove('open');
  if(overlay)overlay.classList.remove('show');
  /* land on top immediately: the global scroll-behavior:smooth would
     animate the jump, and every frame of that animation re-reads layout
     while the page classes are settling (the trace's forced reflow) —
     a page switch should feel like a switch, not a glide */
  window.scrollTo({top:0,behavior:'instant'});
}

function route(){
  const raw = location.hash.replace('#','') || 'dashboard';
  /* the creator dashboard is creators-only — once the session has settled,
     anyone else falls back and the hash follows (so a reload doesn't retry).
     Before the session answers, let the hash stand: the bootstrap gate in
     checkSessionStatus() makes the final call once the role is known. */
  if(raw==='creator'
     && document.documentElement.dataset.session==='ready'
     && document.documentElement.dataset.role!=='creator'){
    location.hash='#dashboard';
    return;
  }
  openPage(document.querySelector(`#page-${raw}`) ? raw : 'dashboard');
}
/* routing pauses while zen focus mode owns the screen */
window.addEventListener('hashchange',()=>{if(!zen.active)route()});
navItems.forEach(item=>item.addEventListener('click',()=>openPage(item.dataset.page)));
document.querySelectorAll('[data-page-link]').forEach(btn=>btn.addEventListener('click',()=>{location.hash=btn.dataset.pageLink}));

/* cursor spotlight — a soft sheen follows the pointer across cards */
const SPOT_SELECTOR='.metric-card,.panel,.kanban-card';
let spotCard=null,spotX=0,spotY=0,spotFrame=0;
document.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch')return;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  spotCard=e.target.closest?e.target.closest(SPOT_SELECTOR):null;
  if(!spotCard)return;
  spotX=e.clientX;spotY=e.clientY;
  if(spotFrame)return;
  spotFrame=requestAnimationFrame(()=>{
    spotFrame=0;
    if(!spotCard)return;
    const r=spotCard.getBoundingClientRect();
    spotCard.style.setProperty('--mx',((spotX-r.left)/r.width*100).toFixed(2)+'%');
    spotCard.style.setProperty('--my',((spotY-r.top)/r.height*100).toFixed(2)+'%');
  });
},{passive:true});

function priorityClass(priority){return priority.toLowerCase()}
function formatDate(value){return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
/* Guests keep the seeded demo arrays at the top of this file; a signed-in
   session swaps them for the rows the server stores (loadTasks / loadAvailability). */
const isSignedIn=()=>document.documentElement.dataset.auth==='user';

function renderDashboardTasks(){
  const list=document.querySelector('#dashboard-task-list');
  /* auto-ranked "Up next" queue: overdue first, then due date × priority */
  const queue=CORE.rankTasks(tasks,TODAY).slice(0,5);
  list.innerHTML=queue.length
    ? queue.map(({task,reason})=>`<div class="task-row"><button class="task-check ${task.status==='Completed'?'checked':''}" data-complete="${task.id}" aria-label="Toggle ${escapeHTML(task.title)}"></button><div class="task-info"><strong>${escapeHTML(task.title)}</strong><small>${escapeHTML(reason)} · ${escapeHTML(task.category)}${task.repeat?' · weekly':''}</small></div><span class="priority-pill ${priorityClass(task.priority)}" title="${escapeHTML(task.priority)} priority">${CORE.priorityChip(task.priority)}</span></div>`).join('')
    : `<p style="color:var(--muted);font-size:.74rem;text-align:center;padding:20px 0;margin:0">Nothing due — you’re all caught up.</p>`;
  document.querySelector('#task-count').textContent=tasks.filter(t=>t.status!=='Completed').length;
  // live dashboard — metrics, notifications and agenda all read the real data
  renderDashboardStats();
  renderNotifications();
  renderDashboardAgenda();
  // live progress row — always matches the real task data
  const done=tasks.filter(t=>t.status==='Completed').length;
  const pct=tasks.length?Math.round(done/tasks.length*100):0;
  const label=document.querySelector('#progress-label');
  const bar=document.querySelector('#progress-bar');
  const pctEl=document.querySelector('#progress-pct');
  if(label)label.textContent=`${done} of ${tasks.length} completed`;
  if(bar)bar.style.width=pct+'%';
  if(pctEl)pctEl.textContent=pct+'%';
}

/* ================= Dashboard: live metrics, greeting, agenda, notifications ================= */
const FOCUS_MINS_KEY='planify.focus.mins.v2';
/* No seeded totals: focus time starts at zero and only ever grows from
   sessions this account actually ran, so the metric and the Insights
   chart can never show minutes nobody sat down for. The .v2 suffix drops
   the legacy keys — the old build persisted its 14-day demo seed into
   localStorage, and renaming is the only way to retire that history for
   browsers that already carry it. */
const FOCUS_MINS_BASE=0;
const FOCUS_DAYS_KEY='planify.focus.days.v2';
const FOCUS_SESSIONS_KEY='planify.focus.sessions.v2';
const FOCUS_SESSIONS_BASE=0;
const FOCUS_DAYS_SEED=[];

function focusMinutes(){
  const stored=Number(localStorage.getItem(FOCUS_MINS_KEY));
  return Number.isFinite(stored)&&stored>0?stored:FOCUS_MINS_BASE;
}
function focusDays(){
  try{
    const raw=localStorage.getItem(FOCUS_DAYS_KEY);
    if(raw){const parsed=JSON.parse(raw);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed;}
  }catch{}
  const seed={};
  FOCUS_DAYS_SEED.forEach((mins,i)=>{seed[CORE.addDays(TODAY,-(13-i))]=mins;});
  try{localStorage.setItem(FOCUS_DAYS_KEY,JSON.stringify(seed));}catch{}
  return seed;
}
function saveFocusDays(days){try{localStorage.setItem(FOCUS_DAYS_KEY,JSON.stringify(days));}catch{}}
function focusSessionCount(){
  const n=Number(localStorage.getItem(FOCUS_SESSIONS_KEY));
  return Number.isFinite(n)&&n>0?n:FOCUS_SESSIONS_BASE;
}
function renderFocusMetric(){
  const el=document.querySelector('#focus-metric');
  if(el)el.textContent=(focusMinutes()/60).toFixed(1);
}
function addFocusMins(mins){
  try{
    localStorage.setItem(FOCUS_MINS_KEY,String(focusMinutes()+mins));
    const days=focusDays();
    days[TODAY]=(days[TODAY]||0)+mins;
    saveFocusDays(days);
    localStorage.setItem(FOCUS_SESSIONS_KEY,String(focusSessionCount()+1));
  }catch{}
  renderFocusMetric();
}

function renderGreeting(){
  const h=new Date().getHours();
  const part=h<12?'Good morning':h<18?'Good afternoon':'Good evening';
  const greet=document.querySelector('#dashboard-greeting');
  if(greet)greet.textContent=`${part}, ${DISPLAY_NAME}`;
  const date=document.querySelector('#dashboard-date');
  if(date)date.textContent=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
}

function nextAppointmentLabel(upcoming){
  if(!upcoming.length)return 'Nothing booked yet';
  const nowD=new Date();
  const todayNoon=new Date(`${TODAY}T12:00:00`);
  for(const m of upcoming){
    const when=new Date(`${m.date}T${m.time}:00`);
    if(when<=nowD)continue;
    const mins=Math.round((when-nowD)/60000);
    if(mins<60)return `Next in ${mins} min`;
    if(m.date===TODAY)return `Next in ${Math.floor(mins/60)} h`;
    const days=Math.round((new Date(`${m.date}T12:00:00`)-todayNoon)/86400000);
    return `Next in ${days} day${days===1?'':'s'}`;
  }
  return 'No more appointments today';
}

function renderDashboardStats(){
  const done=tasks.filter(t=>t.status==='Completed').length;
  /* the board is the only source: no seeded offsets, so the pair always
     reads as "this account, this board" rather than demo arithmetic */
  const completed=done;
  const total=tasks.length;
  const setText=(sel,value)=>{const el=document.querySelector(sel);if(el)el.textContent=value;};
  setText('#completed-metric',completed);
  setText('#completed-total',` / ${total}`);
  const productivity=total?Math.round(completed/total*100):0;
  setText('#productivity-metric',productivity);
  setText('#productivity-ring',productivity);
  renderFocusMetric();
  const upcoming=meetings.filter(m=>m.date>=TODAY).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  setText('#appointments-metric',upcoming.length);
  setText('#appointments-next',nextAppointmentLabel(upcoming));
}

/* metric values roll up from zero each time the dashboard opens,
   landing with the card stagger. One authoritative target per element:
   a re-trigger adopts the in-flight count's target (never a mid-flight
   eased value), a token kills the older loop, and a live setText()
   that lands mid-flight wins the race. */
function countUpMetrics(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  ['#completed-metric','#focus-metric','#productivity-metric','#productivity-ring','#appointments-metric'].forEach(sel=>{
    const el=document.querySelector(sel);
    if(!el)return;
    const card=el.closest('.metric-card');
    const idx=card&&card.parentElement?[...card.parentElement.children].indexOf(card):0;
    setTimeout(()=>{
      let target,decimals;
      if(el._counting&&el._countLast===el.textContent){
        target=el._countTarget;
        decimals=el._countDecimals;
      }else{
        const raw=el.textContent.trim();
        target=parseFloat(raw);
        if(!Number.isFinite(target))return;
        decimals=raw.includes('.')?1:0;
      }
      const token=(el._countToken=(el._countToken||0)+1);
      el._counting=true;el._countTarget=target;el._countDecimals=decimals;
      const start=performance.now(),duration=700;
      let prev='';
      (function tick(now){
        if(el._countToken!==token)return;
        if(prev&&el.textContent!==prev){
          el._counting=false;delete el._countTarget;delete el._countDecimals;delete el._countLast;
          return;
        }
        const p=Math.min(1,(now-start)/duration);
        const eased=1-Math.pow(1-p,3);
        el.textContent=(target*eased).toFixed(decimals);
        prev=el.textContent;el._countLast=prev;
        if(p<1)requestAnimationFrame(tick);
        else{
          el.textContent=target.toFixed(decimals);
          el._counting=false;delete el._countTarget;delete el._countDecimals;delete el._countLast;
        }
      })(start);
    },[90,150,210,270][Math.min(idx,3)]||90);
  });
}

/* ---- Insights page: focus statistics + week in review ---- */
function renderInsights(){
  const set=(sel,v)=>{const el=document.querySelector(sel);if(el)el.textContent=v;};
  const stats=CORE.focusStats(focusDays(),focusSessionCount(),TODAY);
  set('#focus-streak',stats.streak);
  set('#focus-best',stats.best);
  set('#focus-sessions',stats.sessions);
  set('#focus-week-hrs',(stats.weekMins/60).toFixed(1));
  set('#focus-total-chip',stats.last14>=60?`${(stats.last14/60).toFixed(1)} h`:`${stats.last14} min`);
  const chart=document.querySelector('#focus-chart');
  const axis=document.querySelector('#focus-chart-axis');
  if(chart){
    const max=Math.max(1,...stats.chart.map(c=>c.mins));
    chart.innerHTML=stats.chart.map(c=>{
      const h=c.mins>0?Math.max(6,Math.round(c.mins/max*130)):2;
      const today=c.iso===TODAY?' today':'';
      return `<i class="${today.trim()}" data-mins="${c.mins} min" style="height:${h}px" title="${CORE.formatShort(c.iso)}: ${c.mins} min"></i>`;
    }).join('');
    if(axis)axis.innerHTML=stats.chart.map(c=>{
      const d=CORE.parseIso(c.iso);
      const label=c.iso===TODAY?'Now':String(d.getDate());
      return `<span class="${c.iso===TODAY?'today':''}">${label}</span>`;
    }).join('');
  }
  const note=document.querySelector('#focus-chart-note');
  if(note){
    const parts=[`Averaging ${stats.avg14} min a day`,`${stats.activeDays} active day${stats.activeDays===1?'':'s'} of 14`];
    if(stats.best)parts.push(`best streak ${stats.best} day${stats.best===1?'':'s'}`);
    note.textContent=`${parts.join(' · ')}. Every finished focus block lands here.`;
  }

  const review=CORE.weekReview({tasks,meetings,focusDays:focusDays(),today:TODAY});
  set('#review-range',`${CORE.formatShort(review.start)} – ${CORE.formatShort(review.end)}`);
  set('#review-planned',review.planned);
  set('#review-done',review.completed);
  set('#review-focus',`${(review.focusMins/60).toFixed(1)} h`);
  set('#review-meetings',review.meetings);
  const bar=(id,pct)=>{const el=document.querySelector(id);if(el)el.style.width=`${Math.max(0,Math.min(100,pct))}%`;};
  const scale=Math.max(review.planned,review.completed,1);
  bar('#review-planned-bar',review.planned/scale*100);
  bar('#review-done-bar',review.completed/scale*100);
  bar('#review-focus-bar',review.focusMins/600*100);   // 10 h = a full week of focus
  bar('#review-meetings-bar',review.meetings/5*100);   // 5 = meetings every workday
  set('#review-ring',`${review.pct}%`);
  const focusH=(review.focusMins/60).toFixed(1);
  let verdict,summary;
  if(!review.planned){
    verdict='Quiet week';
    summary='Nothing was planned with a deadline this week — plan the next one.';
  }else if(review.pct===100){
    verdict='Week cleared';
    summary=`All ${review.planned} planned task${review.planned===1?'':'s'} done, ${focusH} h of focus.`;
  }else if(review.pct>=60){
    verdict='Solid week';
    summary=`${review.completed} of ${review.planned} planned done, ${focusH} h of focus.`;
  }else{
    verdict='Room to recover';
    summary=`${review.completed} of ${review.planned} planned done so far, ${focusH} h of focus.`;
  }
  set('#review-verdict',verdict);
  set('#review-summary',summary);
  const slippedList=document.querySelector('#review-slipped-list');
  if(slippedList){
    slippedList.innerHTML=review.slipped.length
      ? review.slipped.slice(0,6).map(s=>`<li><strong>${escapeHTML(s.title)}</strong><small>${s.daysOverdue}d overdue</small></li>`).join('')
      : '<li class="slip-empty">Nothing overdue — nice week.</li>';
  }
  renderSidebarCard(review);
}

/* The sidebar card reads the same weekly review as the Insights ring, so the
   headline percentage and the bar can never drift from the real numbers. */
function sidebarCustomMessage(){
  /* a custom line from Profile & Settings → Appearance wins; {pct} fills in
     the weekly percentage. The literal key keeps this safe to call from the
     early renderInsights() pass, before any later consts are initialised. */
  const saved=(localStorage.getItem('planify.sidebar.message')||'').trim();
  return saved;
}
function renderSidebarCard(review){
  const text=document.querySelector('#sidebar-track-text');
  const bar=document.querySelector('#sidebar-track-bar');
  if(!text||!bar)return;
  const custom=sidebarCustomMessage();
  if(custom){
    /* {pct} fills in "40%" — a literal % right after it does not stack */
    text.textContent=custom.replace(/\{pct\}%?/g,`${review.pct}%`);
  }else if(!review.planned){
    text.textContent='Nothing due this week — plan a task to start tracking.';
  }else{
    text.textContent=`You completed ${review.pct}% of your weekly plan (${review.completed}/${review.planned}).`;
  }
  bar.style.width=`${Math.max(0,Math.min(100,review.pct))}%`;
}
/* the Appearance input rewrites the card live and remembers the choice */
const sidebarMessageInput=document.querySelector('#sidebar-message-input');
if(sidebarMessageInput){
  sidebarMessageInput.value=sidebarCustomMessage();
  sidebarMessageInput.addEventListener('input',()=>{
    const v=sidebarMessageInput.value.trim();
    if(v)localStorage.setItem('planify.sidebar.message',v);
    else localStorage.removeItem('planify.sidebar.message');
    renderInsights();
  });
}
/* The Stay on track card gives the sidebar back after 40 seconds of use —
   remembered per tab, so a reload in the same tab doesn't pop it back.
   The fade is a transition (neutralised by the reduced-motion rule below);
   the hide itself is behaviour, so it runs either way. */
(function(){
  const card=document.querySelector('.sidebar-card');
  if(!card)return;
  const hidden=()=>{try{return sessionStorage.getItem('planify.track.hidden')==='1';}catch(e){return false;}};
  if(hidden()){card.hidden=true;return;}
  setTimeout(()=>{
    if(hidden()){card.hidden=true;return;}
    card.classList.add('track-away');
    try{sessionStorage.setItem('planify.track.hidden','1');}catch(e){/* private mode: it simply returns next load */}
    setTimeout(()=>{card.hidden=true;},550);
  },40000);
})();
renderInsights();
document.querySelector('#insights-refresh')?.addEventListener('click',()=>{
  renderInsights();
  showToast('Insights refreshed');
});

/* ---- Your agenda: next 5 days from today + that day's timeline ---- */
let dashSelectedDate=null;
function dayHasEvents(day){return tasks.some(t=>t.deadline===day&&t.status!=='Completed')||meetings.some(m=>m.date===day);}
function renderDashboardAgenda(){
  const strip=document.querySelector('#dash-date-strip');
  const timeline=document.querySelector('#dash-timeline');
  if(!strip||!timeline)return;
  const days=[];
  for(let i=0;i<5;i++){const d=new Date();d.setDate(d.getDate()+i);days.push(isoDate(d));}
  if(!dashSelectedDate||!days.includes(dashSelectedDate))dashSelectedDate=days.find(dayHasEvents)||days[0];
  strip.innerHTML=days.map(day=>{
    const d=new Date(`${day}T12:00:00`);
    return `<button type="button" data-agenda-date="${day}" class="${day===dashSelectedDate?'selected':''}"><small>${d.toLocaleDateString('en-GB',{weekday:'short'}).toUpperCase()}</small><strong>${d.getDate()}</strong></button>`;
  }).join('');
  renderDashboardTimeline();
}
function renderDashboardTimeline(){
  const timeline=document.querySelector('#dash-timeline');
  if(!timeline)return;
  const day=dashSelectedDate||TODAY;
  const rows=[];
  meetings.filter(m=>m.date===day).sort((a,b)=>a.time.localeCompare(b.time)).forEach(m=>{
    const [h,mi]=m.time.split(':').map(Number);
    const end=new Date(2000,0,1,h,mi+45);
    const endLabel=`${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`;
    rows.push(`<div class="time-row"><time>${escapeHTML(m.time)}</time><div class="event ${m.tone==='orange'?'orange-event':'violet-event'}"><small>${escapeHTML(m.time)} — ${escapeHTML(endLabel)}</small><strong>${escapeHTML(m.title)}</strong><span>with ${escapeHTML(m.with)}</span></div></div>`);
  });
  tasks.filter(t=>t.deadline===day&&t.status!=='Completed').forEach(t=>{
    rows.push(`<div class="time-row allday"><time></time><div class="event green-event"><small>All day · deadline</small><strong>${escapeHTML(t.title)}</strong><span>${escapeHTML(t.priority)} priority · ${escapeHTML(t.category)}</span></div></div>`);
  });
  if(rows.length){timeline.innerHTML=rows.join('');return;}
  // empty day — say so for the selected date and offer to fill it
  const d=new Date(`${day}T12:00:00`);
  const label=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  timeline.innerHTML=`<div class="agenda-empty"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg><strong>Nothing scheduled on ${label}</strong><p>This day is free — want to add a task?</p><button type="button" class="primary-button empty-cta" data-agenda-add-task><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> Add a task</button></div>`;
}
document.querySelector('#dash-date-strip').addEventListener('click',e=>{
  const btn=e.target.closest('[data-agenda-date]');
  if(!btn)return;
  dashSelectedDate=btn.dataset.agendaDate;
  document.querySelectorAll('#dash-date-strip button').forEach(b=>b.classList.toggle('selected',b===btn));
  renderDashboardTimeline();
});
// empty-day CTA (rendered dynamically, so delegate) — opens New task with this day pre-filled
document.querySelector('#dash-timeline').addEventListener('click',e=>{
  if(!e.target.closest('[data-agenda-add-task]'))return;
  const dl=document.querySelector('#new-task-deadline');
  if(dl)dl.value=dashSelectedDate||TODAY;
  openModal('#task-modal');
  const title=document.querySelector('#new-task-title');
  if(title)setTimeout(()=>title.focus(),0);
});

/* ---- Notifications: real overdue / due-soon tasks + the next meetings ---- */
/* fired reminders live here (newest first) — they surface in the same
   panel and toast as everything else, never as a browser-branded popup */
let reminderFeed=(()=>{
  try{
    const raw=JSON.parse(localStorage.getItem('planify.reminder.feed'));
    if(Array.isArray(raw))return raw.filter(i=>i&&i.title);
  }catch{}
  return [];
})();
function saveReminderFeed(){
  try{localStorage.setItem('planify.reminder.feed',JSON.stringify(reminderFeed.slice(0,20)));}catch{}
}
function notificationItems(){
  const items=reminderFeed.slice();
  const nowD=new Date();
  tasks.filter(t=>t.status!=='Completed').forEach(t=>{
    const due=new Date(`${t.deadline}T23:59:59`);
    if(t.deadline<TODAY){
      items.push({icon:'#i-alert',tone:'red',title:`Overdue — ${t.title}`,sub:`Was due ${formatDate(t.deadline)} · ${t.priority} priority`});
    }else if(due-nowD<2*86400000){
      items.push({icon:'#i-clock',tone:'orange',title:`Due soon — ${t.title}`,sub:`Due ${formatDate(t.deadline)} · ${t.category}`});
    }
  });
  meetings.filter(m=>m.date>=TODAY).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)).slice(0,3).forEach(m=>{
    items.push({icon:'#i-calendar',tone:'violet',title:m.title,sub:`${new Date(`${m.date}T12:00:00`).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})} at ${m.time} · with ${m.with}`});
  });
  return items;
}
let notifUnread=true;
function syncNotifDot(){
  const dot=document.querySelector('.notification-dot');
  if(!dot)return;
  dot.hidden=!notifUnread||!notificationItems().length||!notifPanel.hidden;
}
function renderNotifications(){
  const list=document.querySelector('#notification-list');
  if(!list)return;
  const items=notificationItems();
  if(items.length){
    list.innerHTML=items.map(i=>`<div class="notif-item"><span class="notif-ico ${escapeHTML(i.tone)}"><svg class="ico" aria-hidden="true"><use href="${escapeHTML(i.icon)}"/></svg></span><div><strong>${escapeHTML(i.title)}</strong><small>${escapeHTML(i.sub)}</small></div></div>`).join('');
  }else{
    list.innerHTML='<div class="notif-empty"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><strong>You’re all caught up</strong><p>Nothing needs your attention right now.</p></div>';
  }
  syncNotifDot();
  return items;
}
const notifPanel=document.querySelector('#notification-panel');
const notifButton=document.querySelector('#notification-button');
function closeNotifications(){
  notifPanel.hidden=true;
  notifButton.setAttribute('aria-expanded','false');
  syncNotifDot();
}
notifButton.addEventListener('click',()=>{
  const opening=notifPanel.hidden;
  notifPanel.hidden=!opening;
  notifButton.setAttribute('aria-expanded',String(opening));
  syncNotifDot();
});
notifPanel.addEventListener('click',e=>{
  if(e.target.closest('[data-page-link]'))closeNotifications();
});
document.addEventListener('click',e=>{
  if(notifPanel.hidden)return;
  if(e.target.closest('#notification-button')||e.target.closest('#notification-panel'))return;
  closeNotifications();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!notifPanel.hidden)closeNotifications();});
document.querySelector('#notif-mark-read').addEventListener('click',()=>{
  notifUnread=false;
  syncNotifDot();
  showToast('All notifications marked as read');
});

/* ---- reminders: delivered in-app (notification panel + toast) — never
   as browser-branded desktop popups ---- */
const REMINDER_SEEN_KEY='planify.reminder.seen';
function reminderSeen(){
  try{const raw=JSON.parse(localStorage.getItem(REMINDER_SEEN_KEY));if(Array.isArray(raw))return raw;}catch{}
  return [];
}
function markReminderSeen(key){
  const seen=reminderSeen();
  seen.push(key);
  try{localStorage.setItem(REMINDER_SEEN_KEY,JSON.stringify(seen));}catch{}
}
function checkReminders(){
  const due=CORE.planReminders({tasks,meetings,now:new Date(),seen:reminderSeen()});
  due.forEach(r=>{
    reminderFeed.unshift({icon:'#i-bell',tone:'violet',title:r.title,sub:r.body});
    markReminderSeen(r.key);
  });
  if(reminderFeed.length>20)reminderFeed.length=20;
  if(due.length){
    saveReminderFeed();
    notifUnread=true;
    renderNotifications();
    showToast(due.length===1?due[0].title:`${due.length} reminders — see your notifications`);
  }
  return due.length;
}
window.__reminders={
  check:()=>checkReminders(),
  state:()=>({channel:'in-app',seen:reminderSeen().length,feed:reminderFeed.length})
};
setInterval(()=>checkReminders(),60000);

/* ============================================================
   TASK PERSISTENCE — the kanban posts every change to tasks.php
   Guests skip all of it and keep the demo board above.
   ============================================================ */
async function loadTasks(){
  if(!isSignedIn())return;
  try{
    const res=await fetch('tasks.php',{credentials:'same-origin'});
    if(res.status===401)return;
    const data=await res.json();
    if(!data.success)return;
    tasks.splice(0,tasks.length,...(data.tasks||[]));
    renderTasks();
    buildCalendar();
  }catch(err){/* offline — the demo board stays up */}
}

/* Adds a locally-built task (create form, delete undo, weekly copy) and gives
   it a real id. On failure the task is dropped again so the board never shows
   something the server refused to store. */
function createTaskOnServer(task){
  if(!isSignedIn())return Promise.resolve(null);
  const sentStatus=task.status;
  task.serverPending=true;
  task._create=fetch('tasks.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({
    action:'create',title:task.title,description:task.description,deadline:task.deadline,
    priority:task.priority,status:sentStatus,category:task.category,repeat:!!task.repeat
  })}).then(async res=>{
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success){
      const i=tasks.indexOf(task);
      if(i>-1)tasks.splice(i,1);
      task.serverPending=false;
      renderTasks();
      showToast(data.message||'Could not save the task');
      return null;
    }
    task.id=data.task.id;
    task.serverPending=false;
    // the status may have moved while the create was still in flight
    if(task.status!==sentStatus)saveTaskStatus(task,task.status);
    renderTasks();
    return task.id;
  }).catch(()=>{
    task.serverPending=false;
    const i=tasks.indexOf(task);
    if(i>-1)tasks.splice(i,1);
    renderTasks();
    showToast('Could not reach the server');
    return null;
  });
  return task._create;
}

/* Drag & drop, the list dropdown, the check buttons and zen mode all land
   here, so this is the single place a status change reaches the server. */
async function saveTaskStatus(task,status){
  if(!isSignedIn()||task.serverPending)return;
  try{
    const res=await fetch('tasks.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'status',id:task.id,status})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success)throw new Error(data.message||'save failed');
  }catch(err){
    // the board is ahead of the database — put it back in step
    showToast('Could not save that change');
    loadTasks();
  }
}

async function deleteTaskOnServer(task){
  if(!isSignedIn())return;
  let id=task.id;
  if(task.serverPending&&task._create){
    // wait for the create to land so we delete the row it actually made
    id=await task._create;
    if(!id)return;
  }
  try{
    await fetch('tasks.php',{method:'DELETE',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({id})});
  }catch(err){/* the next loadTasks() re-syncs the board */}
}

function filteredTasks(){
  const search=(document.querySelector('#task-search')?.value||'').toLowerCase();
  const priority=document.querySelector('#priority-filter')?.value||'all';
  const sort=document.querySelector('#task-sort')?.value||'smart';
  const list=tasks.filter(t=>(t.title.toLowerCase().includes(search)||t.description.toLowerCase().includes(search))&&(priority==='all'||t.priority===priority)&&(sharedFilter===null||Number(t.groupId)===sharedFilter));
  return CORE.sortTasks(list,sort);
}

function renderTasks(){
  const statuses=['To do','In progress','Completed'];
  const data=filteredTasks();
  // FLIP: remember card positions so status changes glide instead of teleporting
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const prevRects=new Map();
  if(!reduceMotion)document.querySelectorAll('#kanban .kanban-card[data-task-id]').forEach(c=>prevRects.set(c.dataset.taskId,c.getBoundingClientRect()));
  const board=document.querySelector('#kanban');
  if(!data.length){
    /* designed empty state — one ruled coupon instead of four bare columns */
    board.innerHTML=`<div class="board-empty"><span class="be-mark" aria-hidden="true"><svg class="ico"><use href="#i-check"/></svg></span><div class="be-copy"><h2>Nothing planned yet.</h2><p>Your board fills up the moment you add something. Start with one task — you can drag it between columns after that.</p></div><button type="button" class="primary-button" data-new-task><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg> New task</button></div>`;
    const beBtn=board.querySelector('[data-new-task]');
    if(beBtn)beBtn.addEventListener('click',()=>openModal('#task-modal'));
  }else board.innerHTML=statuses.map(status=>`<section class="kanban-column" data-status="${status}"><div class="column-head"><div><i></i><strong>${status}</strong><span>${data.filter(t=>t.status===status).length}</span></div><button class="card-menu card-menu-add" data-column-menu="${status}" aria-label="Add a task to ${status}"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg></button></div>${data.filter(t=>t.status===status).map(task=>`<article class="kanban-card" draggable="true" tabindex="0" data-task-id="${task.id}" aria-label="${task.title}, ${task.priority} priority, due ${formatDate(task.deadline)}. Arrow keys move it between columns."><span class="category">${task.category}${task.repeat?' · <svg class="ico" aria-hidden="true" style="width:11px;height:11px;vertical-align:-1px"><use href="#i-repeat"/></svg>':''}</span><h3>${task.title}</h3><p>${task.description}</p><div class="kanban-foot"><time><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg> ${formatDate(task.deadline)}</time><button type="button" class="card-menu task-dots" data-task-menu="${task.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Options for ${task.title}"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button><span class="priority-pill ${priorityClass(task.priority)}" title="${task.priority} priority">${CORE.priorityChip(task.priority)}</span></div></article>`).join('')||'<p class="column-empty">No tasks here</p>'}</section>`).join('');
  document.querySelector('#task-table-body').innerHTML=data.length?data.map(task=>`<tr><td><strong>${task.title}</strong>${task.repeat?' <svg class="ico" aria-hidden="true" style="width:12px;height:12px;color:var(--green)"><use href="#i-repeat"/></svg>':''}</td><td><select class="row-status" data-status-for="${task.id}" name="row-status-${task.id}" aria-label="Status for ${task.title}">${statuses.map(s=>`<option value="${s}"${s===task.status?' selected':''}>${s}</option>`).join('')}</select></td><td><span class="priority-pill ${priorityClass(task.priority)}" title="${task.priority} priority">${CORE.priorityChip(task.priority)}</span></td><td>${formatDate(task.deadline)}</td><td><button type="button" class="card-menu task-dots" data-task-menu="${task.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Options for ${task.title}"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button></td></tr>`).join(''):`<tr><td colspan="5" class="table-empty">${tasks.length?'No tasks match this view.':'No tasks yet — create your first one.'}</td></tr>`;
  // FLIP: play the position changes captured before the re-render
  if(!reduceMotion)document.querySelectorAll('#kanban .kanban-card[data-task-id]').forEach(c=>{
    if(!c.animate)return;
    c.getAnimations().forEach(a=>a.cancel());
    const old=prevRects.get(c.dataset.taskId);
    const now=c.getBoundingClientRect();
    if(old){
      const dx=old.left-now.left,dy=old.top-now.top;
      if(dx||dy)c.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'translate(0,0)'}],{duration:300,easing:'cubic-bezier(.2,.7,.3,1)'});
    }else{
      c.animate([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}],{duration:240,easing:'ease-out'});
    }
  });
  renderDashboardTasks();
  firstRun.render();
}

/* ---- recurring tasks: completing a weekly task schedules next week's copy ---- */
let recurringSeq=0;
function refreshTaskViews(){
  renderTasks();
  buildCalendar();
  renderInsights();
}
function persistTaskUpdate(task, status){
  return taskApi('update', {
    id: String(task.id),
    title: task.title,
    description: (task.description || '').trim() || 'No description added.',
    status: toDatabaseStatus(status),
    priority: toDatabasePriority(task.priority),
    due_date: task.deadline,
    category: task.category || 'Study',
    repeat: task.repeat ? '1' : '0'
  });
}
function spawnRecurring(task){
  if(!task||!task.repeat)return null;
  const spawned=CORE.recurringCopy(task,Date.now()+(recurringSeq++));
  spawned.description=(spawned.description||'').trim()||'No description added.';
  spawned.repeat=Boolean(spawned.repeat);
  if(tasks.some(t=>t.spawnedBy===task.id&&t.deadline===spawned.deadline&&t.title===spawned.title)){
    return null;
  }
  tasks.push(spawned);
  if(tasksAreRemote){
    const sentStatus=spawned.status;
    spawned.serverPending=true;
    spawned._tempId=true;
    spawned._create=taskApi('create',{
      title:spawned.title,
      description:spawned.description,
      due_date:spawned.deadline,
      priority:toDatabasePriority(spawned.priority),
      status:toDatabaseStatus(sentStatus),
      category:spawned.category||'Study',
      repeat:spawned.repeat?'1':'0'
    }).then(data=>{
      const realId=Number(data&&data.id);
      if(!realId||realId<1){
        throw new Error('Server did not return a valid task ID.');
      }
      spawned.id=realId;
      spawned._tempId=false;
      spawned.serverPending=false;
      if(!spawned._cancelled){
        refreshTaskViews();
        if(spawned.status!==sentStatus){
          persistTaskUpdate(spawned,spawned.status).catch(error=>{
            spawned.status=sentStatus;
            refreshTaskViews();
            showToast('Could not save task status: '+error.message);
          });
        }
      }
      return realId;
    }).catch(error=>{
      spawned.serverPending=false;
      const i=tasks.indexOf(spawned);
      if(i>-1)tasks.splice(i,1);
      refreshTaskViews();
      if(!spawned._cancelled){
        showToast('Could not schedule recurring task: '+error.message);
      }
      return null;
    });
  }
  return spawned;
}
async function unspawnRecurring(spawned){
  if(!spawned||spawned._unspawning)return;
  spawned._unspawning=true;
  spawned._cancelled=true;
  const i=tasks.indexOf(spawned);
  if(i>-1)tasks.splice(i,1);
  if(!tasksAreRemote)return;
  let id=spawned._tempId?null:spawned.id;
  if(spawned.serverPending&&spawned._create){
    id=await spawned._create;
  }
  if(!id||spawned._tempId)return;
  try{
    await taskApi('delete',{id:String(id)});
  }catch(error){
    if(!tasks.includes(spawned))tasks.push(spawned);
    spawned._unspawning=false;
    spawned._cancelled=false;
    refreshTaskViews();
    showToast('Could not remove recurring copy: '+error.message);
  }
}

/* Task transition function (Updated By Gusnam)*/
function transitionTask(task, nextStatus, message) {
  const prev = task.status;

  if (prev === nextStatus) {
    return { undo: null, changed: false };
  }

  task.status = nextStatus;

  const spawned = nextStatus === 'Completed'
    ? spawnRecurring(task)
    : null;

  let undone = false;

  // Save the new status in the database for logged-in users (never with a temp ID).
  if (tasksAreRemote && !task.serverPending && !task._tempId) {
    persistTaskUpdate(task, nextStatus).catch(error => {
      if (undone) return;
      undone = true;
      task.status = prev;
      unspawnRecurring(spawned);
      refreshTaskViews();
      showToast('Could not save task status: ' + error.message);
    }).then(() => {
      /* the board-cleared badge re-derives server-side, so a claim that
         lands after the save can only confirm what is already true */
      if (!undone && nextStatus === 'Completed') syncBadges();
    });
  }

  refreshTaskViews();

  if (nextStatus === 'Completed') {
    playTaskSound();
    celebrateConfetti();
    firstRun.step('complete');
  }

  const finalMessage = spawned
    ? 'Task completed — next week’s copy is scheduled'
    : message;

  return {
    changed: true,
    message: finalMessage,
    undo: () => {
      if (undone) return;
      undone = true;
      task.status = prev;
      unspawnRecurring(spawned);
      refreshTaskViews();

      if (tasksAreRemote && !task.serverPending && !task._tempId) {
        persistTaskUpdate(task, prev).catch(error => {
          undone = false;
          task.status = nextStatus;
          refreshTaskViews();
          showToast('Could not undo task status: ' + error.message);
        });
      }
    }
  };
}

/* Removes a task from the board — the row's Delete button and the drag
   zone below the kanban both land here, so guests get an undoable local
   delete and signed-in users get the server round-trip. */
async function removeTaskById(id){
  const index = tasks.findIndex(t => t.id === Number(id));

  if (index === -1) return;

  const removed = tasks[index];

  if (tasksAreRemote) {
    let targetId = removed._tempId ? null : removed.id;
    if (removed.serverPending && removed._create) {
      targetId = await removed._create;
    }
    if (!targetId || removed._tempId) return;

    taskApi('delete', { id: String(targetId) })
      .then(async () => {
        await loadTasksFromDatabase();
        /* Undo = re-create through the same wire path duplicateTask uses:
           the row is already gone server-side, so the toast re-posts the
           same fields and reloads the board. */
        showToast('Task deleted', () => {
          taskApi('create', {
            title: removed.title,
            description: removed.description,
            due_date: removed.deadline,
            priority: toDatabasePriority(removed.priority),
            status: toDatabaseStatus(removed.status),
            category: removed.category,
            repeat: String(removed.repeat)
          })
            .then(() => loadTasksFromDatabase())
            .then(() => showToast('Task restored'))
            .catch(err => showToast(err.message));
        });
      })
      .catch(error => showToast(error.message));
  } else {
    tasks.splice(index, 1);
    refreshTaskViews();

    showToast('Task deleted', () => {
      tasks.splice(index, 0, removed);
      refreshTaskViews();
    });
  }
}

document.addEventListener('click',e=>{
  /* the shared three-dots menu: open on the trigger, act on the item,
     collapse again on any click outside it */
  const tmTrigger=e.target.closest('[data-task-menu]');
  if(tmTrigger){
    e.preventDefault();
    if(taskMenuBtn===tmTrigger)closeTaskMenu(false);
    else openTaskMenu(tmTrigger);
    return;
  }

  const tmItem=e.target.closest('#task-menu [data-tm]');
  if(tmItem){
    const task=tasks.find(t=>t.id===taskMenuId);
    const kind=tmItem.dataset.tm;
    closeTaskMenu(false);
    if(!task||tmItem.disabled)return;
    if(kind==='edit'){openEditTaskModal(task.id);return;}
    if(kind==='complete'){
      const next=task.status==='Completed'?'To do':'Completed';
      const t=transitionTask(task,next,next==='Completed'?'Task completed — nice work!':'Task moved back to your list');
      if(t.changed)showToast(t.message,t.undo);
      return;
    }
    if(kind==='duplicate'){duplicateTask(task);return;}
    if(kind==='comments'){openComments(task);return;}
    if(kind==='move'){
      const status=tmItem.dataset.status;
      if(status&&status!==task.status){
        const t=transitionTask(task,status,status==='Completed'?'Task completed — nice work!':`“${task.title}” moved to ${status}`);
        if(t.changed)showToast(t.message,t.undo);
      }
      return;
    }
    if(kind==='delete'){removeTaskById(task.id);return;}
  }

  /* the column's plus button opens the new-task form with that status set */
  const colAdd=e.target.closest('[data-column-menu]');
  if(colAdd){
    const sel=document.querySelector('#new-task-status');
    if(sel)sel.value=colAdd.dataset.columnMenu;
    openModal('#task-modal');
    return;
  }

  if(taskMenuBtn&&!taskMenuEl.hidden&&!taskMenuEl.contains(e.target))closeTaskMenu(false);

  const complete=e.target.closest('[data-complete]');
  if(complete){const task=tasks.find(t=>t.id===Number(complete.dataset.complete));if(task){const next=task.status==='Completed'?'To do':'Completed';const t=transitionTask(task,next,next==='Completed'?'Task completed — nice work!':'Task moved back to your list');if(t.changed)showToast(t.message,t.undo);}}

  const edit = e.target.closest('[data-edit-task]');
  if (edit) {
    openEditTaskModal(edit.dataset.editTask);
  }

  // delete task (Updated By Gusnam)
  const del = e.target.closest('[data-delete-task]');

  if (del) {
    removeTaskById(del.dataset.deleteTask);
  }

});

// Kanban drag & drop — dropping a card into another column changes its status
let draggedId=null;
const kanbanEl=document.querySelector('#kanban');
kanbanEl.addEventListener('dragstart',e=>{
  const card=e.target.closest('.kanban-card');if(!card)return;
  draggedId=Number(card.dataset.taskId);
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('text/plain',card.dataset.taskId);
  requestAnimationFrame(()=>card.classList.add('dragging'));
  if(deleteZone)deleteZone.hidden=false;
});
kanbanEl.addEventListener('dragend',e=>{
  e.target.closest('.kanban-card')?.classList.remove('dragging');
  kanbanEl.querySelectorAll('.kanban-column.drop-target').forEach(c=>c.classList.remove('drop-target'));
  draggedId=null;
  if(deleteZone)deleteZone.hidden=true;
});
kanbanEl.addEventListener('dragover',e=>{
  const col=e.target.closest('.kanban-column');if(!col||draggedId===null)return;
  e.preventDefault();
  e.dataTransfer.dropEffect='move';
  if(!col.classList.contains('drop-target')){
    kanbanEl.querySelectorAll('.kanban-column.drop-target').forEach(c=>c.classList.remove('drop-target'));
    col.classList.add('drop-target');
  }
});
kanbanEl.addEventListener('dragleave',e=>{
  const col=e.target.closest('.kanban-column');
  if(col&&!col.contains(e.relatedTarget))col.classList.remove('drop-target');
});
kanbanEl.addEventListener('drop',e=>{
  const col=e.target.closest('.kanban-column');if(!col)return;
  e.preventDefault();
  col.classList.remove('drop-target');
  const id=draggedId??Number(e.dataTransfer.getData('text/plain'));
  draggedId=null;
  const task=tasks.find(t=>t.id===id);
  if(!task)return;
  const status=col.dataset.status;
  if(task.status===status)return;
  const t=transitionTask(task,status,status==='Completed'?'Task completed — nice work!':`“${task.title}” moved to ${status}`);
  if(t.changed)showToast(t.message,t.undo);
});

/* The delete zone under the board: a card dropped here is removed through
   the same path as the row's Delete button (undoable for guests, a server
   round-trip for signed-in users). */
const deleteZone=document.querySelector('#kanban-delete');
if(deleteZone){
  deleteZone.addEventListener('dragover',e=>{
    if(draggedId===null)return;
    e.preventDefault();
    e.dataTransfer.dropEffect='move';
    deleteZone.classList.add('over');
  });
  deleteZone.addEventListener('dragleave',()=>deleteZone.classList.remove('over'));
  deleteZone.addEventListener('drop',e=>{
    e.preventDefault();
    deleteZone.classList.remove('over');
    deleteZone.hidden=true;
    const id=draggedId??Number(e.dataTransfer.getData('text/plain'));
    draggedId=null;
    if(id)removeTaskById(id);
  });
}

/* ---- the shared three-dots menu (board cards + table rows) ---- */
const taskMenuEl=document.querySelector('#task-menu');
let taskMenuBtn=null,taskMenuId=null;

function openTaskMenu(btn){
  const id=Number(btn.dataset.taskMenu);
  const task=tasks.find(t=>t.id===id);
  if(!task||!taskMenuEl)return;
  closeTaskMenu(false);
  taskMenuBtn=btn;
  taskMenuId=id;
  /* the labels follow the task's own state */
  const completeLabel=taskMenuEl.querySelector('[data-tm-label]');
  if(completeLabel)completeLabel.textContent=task.status==='Completed'?'Move back to To do':'Mark complete';
  const completeUse=taskMenuEl.querySelector('[data-tm="complete"] use');
  if(completeUse)completeUse.setAttribute('href',task.status==='Completed'?'#i-refresh':'#i-check');
  taskMenuEl.querySelectorAll('[data-tm="move"]').forEach(b=>{
    const on=b.dataset.status===task.status;
    b.disabled=on;
    b.setAttribute('aria-checked',on?'true':'false');
  });
  /* the Comments item wears the thread's size, so the count is known
     before the drawer even opens */
  const countBadge=taskMenuEl.querySelector('[data-tm-comments]');
  if(countBadge){
    const n=Number(task.comments||0);
    countBadge.hidden=!n;
    countBadge.textContent=n||'';
  }
  taskMenuEl.hidden=false;
  /* measure collapsed at the origin, then place: below the button unless
     the viewport has no room, clamped to stay fully on screen */
  taskMenuEl.style.left='0px';
  taskMenuEl.style.top='0px';
  const w=taskMenuEl.offsetWidth,h=taskMenuEl.offsetHeight;
  const r=btn.getBoundingClientRect();
  const left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8));
  let top=r.bottom+6;
  let origin='top right';
  if(top+h>window.innerHeight-8){top=Math.max(8,r.top-6-h);origin='bottom right';}
  taskMenuEl.style.left=left+'px';
  taskMenuEl.style.top=top+'px';
  taskMenuEl.style.transformOrigin=origin;
  btn.setAttribute('aria-expanded','true');
  const first=taskMenuEl.querySelector('[role^="menuitem"]:not([disabled])');
  if(first)first.focus();
}

function closeTaskMenu(restore){
  if(!taskMenuEl)return;
  const wasOpen=!taskMenuEl.hidden;
  taskMenuEl.hidden=true;
  if(taskMenuBtn){
    taskMenuBtn.setAttribute('aria-expanded','false');
    if(restore&&wasOpen)taskMenuBtn.focus();
  }
  taskMenuBtn=null;
  taskMenuId=null;
}

/* Escape closes and hands focus back; the arrows walk the items */
document.addEventListener('keydown',e=>{
  if(!taskMenuEl||taskMenuEl.hidden)return;
  if(e.key==='Escape'){e.preventDefault();closeTaskMenu(true);return;}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const items=[...taskMenuEl.querySelectorAll('[role^="menuitem"]:not([disabled])')];
    if(!items.length)return;
    const i=items.indexOf(document.activeElement);
    items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
    return;
  }
  if(e.key==='Tab'){closeTaskMenu(false);}
});

/* focus leaving the popover (Tab, click elsewhere) collapses it */
if(taskMenuEl)taskMenuEl.addEventListener('focusout',e=>{
  if(taskMenuEl.hidden)return;
  const next=e.relatedTarget;
  if(next&&taskMenuEl.contains(next))return;
  if(next===taskMenuBtn)return;
  closeTaskMenu(false);
});

/* ---- duplicate: the same save path the new-task form uses (server
   round-trip for members, local insert on the demo board) ---- */
function duplicateTask(task){
  if(!tasksAreRemote){
    let id=Date.now();
    while(tasks.some(t=>t.id===id))id++;
    tasks.unshift({...task,id,title:`${task.title} (copy)`});
    renderTasks();
    showToast('Task duplicated');
    return;
  }
  if(task.serverPending||task._tempId){
    showToast('Task is still saving — please try again in a moment');
    return;
  }
  taskApi('create',{
    title:`${task.title} (copy)`,
    description:task.description,
    due_date:task.deadline,
    priority:toDatabasePriority(task.priority),
    status:toDatabaseStatus(task.status),
    category:task.category,
    repeat:String(task.repeat)
  }).then(()=>loadTasksFromDatabase())
    .then(()=>showToast('Task duplicated'))
    .catch(err=>showToast(err.message));
}

// list view: status dropdown keeps parity with board drag & drop
document.addEventListener('change',e=>{
  const sel=e.target.closest('.row-status');if(!sel)return;
  const task=tasks.find(t=>t.id===Number(sel.dataset.statusFor));
  if(!task||task.status===sel.value)return;
  const t=transitionTask(task,sel.value,sel.value==='Completed'?'Task completed — nice work!':`“${task.title}” moved to ${sel.value}`);
  if(t.changed)showToast(t.message,t.undo);
});

// keyboard-operable kanban (a11y): ← / → move the focused card between columns
const KANBAN_STATUSES=['To do','In progress','Completed'];
kanbanEl.addEventListener('keydown',e=>{
  const card=e.target.closest('.kanban-card');
  if(!card)return;
  const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
  if(!dir)return;
  e.preventDefault();
  const task=tasks.find(t=>t.id===Number(card.dataset.taskId));
  if(!task)return;
  const next=KANBAN_STATUSES[KANBAN_STATUSES.indexOf(task.status)+dir];
  if(!next)return;
  const t=transitionTask(task,next,next==='Completed'?'Task completed — nice work!':`“${task.title}” moved to ${next}`);
  if(!t.changed)return;
  showToast(t.message,t.undo);
  // the board re-renders — put focus back on the same card
  requestAnimationFrame(()=>{
    const fresh=kanbanEl.querySelector(`.kanban-card[data-task-id="${task.id}"]`);
    if(fresh)fresh.focus();
  });
});

document.querySelector('#task-search').addEventListener('input',renderTasks);
document.querySelector('#priority-filter').addEventListener('change',renderTasks);
document.querySelector('#task-sort')?.addEventListener('change',renderTasks);
document.querySelectorAll('[data-task-view]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-task-view]').forEach(b=>b.classList.toggle('active',b===btn));document.querySelector('#kanban').hidden=btn.dataset.taskView==='list';document.querySelector('#task-table-wrap').hidden=btn.dataset.taskView!=='list';}));

let editingTaskId=null;
function resetTaskModal(){
  editingTaskId=null;
  const form=document.querySelector('#task-form');
  if(form)form.reset();
  /* back to create mode: the shared-list select is a members-only control */
  const groupField=document.querySelector('#new-task-group-field');
  if(groupField)groupField.hidden=!AUTH.authenticated;
  const eyebrow=document.querySelector('#task-modal .modal-head .eyebrow');
  if(eyebrow)eyebrow.textContent='Create';
  const heading=document.querySelector('#task-modal-title');
  if(heading)heading.textContent='New task';
  const submitBtn=document.querySelector('#task-form .modal-actions .primary-button');
  if(submitBtn)submitBtn.textContent='Create task';
}
function openEditTaskModal(id){
  const task=tasks.find(t=>t.id===Number(id));
  if(!task)return;
  if(task.serverPending||task._tempId){
    showToast('Task is still saving — please try again in a moment');
    return;
  }
  editingTaskId=task.id;
  document.querySelector('#new-task-title').value=task.title||'';
  document.querySelector('#new-task-description').value=task.description||'';
  document.querySelector('#new-task-deadline').value=task.deadline||'';
  document.querySelector('#new-task-priority').value=task.priority||'Medium';
  document.querySelector('#new-task-status').value=task.status||'To do';
  const catEl=document.querySelector('#new-task-category');
  if(catEl)catEl.value=task.category||'Study';
  const repEl=document.querySelector('#new-task-repeat');
  if(repEl)repEl.checked=Boolean(task.repeat);
  /* a card's list is chosen when it is created — editing keeps it where it is */
  const editGroupField=document.querySelector('#new-task-group-field');
  if(editGroupField)editGroupField.hidden=true;
  const eyebrow=document.querySelector('#task-modal .modal-head .eyebrow');
  if(eyebrow)eyebrow.textContent='Edit';
  const heading=document.querySelector('#task-modal-title');
  if(heading)heading.textContent='Edit task';
  const submitBtn=document.querySelector('#task-form .modal-actions .primary-button');
  if(submitBtn)submitBtn.textContent='Save changes';
  openModal('#task-modal');
}
function openModal(id){document.querySelector(id).hidden=false;document.body.style.overflow='hidden'}
function closeModals(){
  const taskModal=document.querySelector('#task-modal');
  const shouldResetTask=editingTaskId!==null||(taskModal&&!taskModal.hidden);
  document.querySelectorAll('.modal').forEach(m=>m.hidden=true);
  document.body.style.overflow='';
  if(shouldResetTask)resetTaskModal();
}

/* HoldToConfirm (lab) — destructive actions replace the native confirm()
   with a 1.6-second press-and-hold. Pointer and keyboard both work; the
   progress bar is real progress (reduced motion keeps it, drops the rest). */
function holdToConfirm({title,message,confirmLabel='Hold to confirm'}){
  return new Promise(resolve=>{
    const prevFocus=document.activeElement;
    const wrap=document.createElement('div');
    wrap.className='modal';
    wrap.id='hold-modal';
    wrap.innerHTML=`<div class="modal-backdrop"></div><section class="modal-card compact-modal" role="alertdialog" aria-modal="true" aria-labelledby="hold-modal-title"><div class="modal-head"><div><p class="eyebrow">Careful</p><h2 id="hold-modal-title">${escapeHTML(title)}</h2></div><button data-hold-cancel aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div><p class="hold-note">${escapeHTML(message)}</p><button type="button" class="hold-button" aria-label="${escapeHTML(confirmLabel)} — press and hold"><span class="hold-fill" aria-hidden="true"></span><span class="hold-label">${escapeHTML(confirmLabel)}</span></button><div class="modal-actions"><button type="button" class="secondary-button" data-hold-cancel>Cancel</button></div></section>`;
    document.body.appendChild(wrap);
    document.body.style.overflow='hidden';
    const fill=wrap.querySelector('.hold-fill');
    const holdBtn=wrap.querySelector('.hold-button');
    const label=holdBtn.querySelector('.hold-label');
    let raf=0,startAt=0,done=false;
    const DUR=1600;
    const close=val=>{
      if(done)return;done=true;
      cancelAnimationFrame(raf);
      wrap.hidden=true;wrap.remove();
      document.body.style.overflow='';
      if(prevFocus&&prevFocus.focus)prevFocus.focus();
      resolve(val);
    };
    const tick=now=>{
      const p=Math.min(1,(now-startAt)/DUR);
      fill.style.transform=`scaleX(${p})`;
      if(p>=1){close(true);return}
      raf=requestAnimationFrame(tick);
    };
    const begin=()=>{
      if(done||startAt)return;
      startAt=performance.now();
      holdBtn.classList.add('holding');
      label.textContent='Keep holding…';
      raf=requestAnimationFrame(tick);
    };
    const abort=()=>{
      if(done||!startAt)return;
      startAt=0;cancelAnimationFrame(raf);
      holdBtn.classList.remove('holding');
      label.textContent=confirmLabel;
      fill.style.transform='scaleX(0)';
    };
    holdBtn.addEventListener('pointerdown',e=>{e.preventDefault();holdBtn.focus();try{holdBtn.setPointerCapture(e.pointerId)}catch{}begin()});
    holdBtn.addEventListener('pointerup',abort);
    holdBtn.addEventListener('pointercancel',abort);
    holdBtn.addEventListener('lostpointercapture',abort);
    holdBtn.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();begin()}});
    holdBtn.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter')abort()});
    wrap.querySelectorAll('[data-hold-cancel]').forEach(b=>b.addEventListener('click',()=>close(false)));
    wrap.querySelector('.modal-backdrop').addEventListener('click',()=>close(false));
    wrap.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close(false)}});
    holdBtn.focus();
  });
}

/* askPrompt — every value the old native prompt() boxes used to collect,
   now in the same modal language as holdToConfirm (backdrop click, Escape,
   focus restore), so no interaction ever leaves the page for a
   Chrome-styled dialog. Resolves with the entered value, or null on
   cancel. */
function askPrompt({eyebrow='Planify',title,message='',hint='',onOpen=null,label='Value',field='text',value='',placeholder='',min=null,max=null,options=null,confirmLabel='Continue'}){
  return new Promise(resolve=>{
    const prevFocus=document.activeElement;
    const wrap=document.createElement('div');
    wrap.className='modal';
    wrap.id='ask-modal';
    const inputId='ask-input';
    let control;
    if(field==='select'){
      control=`<select id="${inputId}">${(options||[]).map(o=>`<option value="${escapeHTML(String(o.value))}"${String(o.value)===String(value)?' selected':''}>${escapeHTML(String(o.label))}</option>`).join('')}</select>`;
    }else{
      const type=field==='number'?'number':(field==='password'?'password':'text');
      const bounds=(min!==null?` min="${min}"`:'')+(max!==null?` max="${max}"`:'');
      const autoAttr=field==='password'?'current-password':'off';
      control=`<input id="${inputId}" type="${type}" value="${escapeHTML(String(value))}" placeholder="${escapeHTML(placeholder)}" autocomplete="${autoAttr}"${bounds}${field==='number'?' inputmode="numeric"':''}>`;
    }
    const hintHtml=(hint||typeof onOpen==='function')?`<p class="field-hint" data-ask-hint style="margin:0 0 14px;line-height:1.5"${hint?'':' hidden'}>${escapeHTML(hint)}</p>`:'';
    wrap.innerHTML=`<div class="modal-backdrop"></div><section class="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="ask-modal-title"><div class="modal-head"><div><p class="eyebrow">${escapeHTML(eyebrow)}</p><h2 id="ask-modal-title">${escapeHTML(title)}</h2></div><button type="button" data-ask-cancel aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>${message?`<p class="hold-note">${escapeHTML(message)}</p>`:''}${hintHtml}<form id="ask-form"><label>${escapeHTML(label)}${control}</label><div class="modal-actions"><button type="button" class="secondary-button" data-ask-cancel>Cancel</button><button type="submit" class="primary-button">${escapeHTML(confirmLabel)}</button></div></form></section>`;
    document.body.appendChild(wrap);
    document.body.style.overflow='hidden';
    const close=val=>{
      wrap.hidden=true;wrap.remove();
      document.body.style.overflow='';
      if(prevFocus&&prevFocus.focus)prevFocus.focus();
      resolve(val);
    };
    wrap.querySelector('#ask-form').addEventListener('submit',e=>{
      e.preventDefault();
      close(wrap.querySelector('#'+inputId).value);
    });
    wrap.querySelectorAll('[data-ask-cancel]').forEach(b=>b.addEventListener('click',()=>close(null)));
    wrap.querySelector('.modal-backdrop').addEventListener('click',()=>close(null));
    wrap.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close(null)}});
    if(typeof onOpen==='function'){
      try{onOpen(wrap);}catch(err){}
    }
    wrap.querySelector('#'+inputId).focus();
  });
}
document.querySelectorAll('[data-action="new-task"]').forEach(b=>b.addEventListener('click',()=>openModal('#task-modal')));
document.querySelectorAll('[data-action="new-slot"]').forEach(b=>b.addEventListener('click',()=>openModal('#slot-modal')));
document.querySelectorAll('[data-close-modal]').forEach(b=>b.addEventListener('click',closeModals));


// new task form: validate, send to API, refresh board, reset form, close modal, show toast (By Gusnam)
let savingTask = false;
document.querySelector('#task-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (savingTask) return;
  savingTask = true;
  const submitBtn = e.target.querySelector('.modal-actions .primary-button');
  if (submitBtn) submitBtn.disabled = true;

  const title = document.querySelector('#new-task-title').value.trim();
  const description =
    document.querySelector('#new-task-description').value.trim() ||
    'No description added.';

  const deadline = document.querySelector('#new-task-deadline').value;
  const priority = document.querySelector('#new-task-priority').value;
  const status = document.querySelector('#new-task-status').value;
  const category = document.querySelector('#new-task-category')?.value || 'Study';
  const repeat = document.querySelector('#new-task-repeat')?.checked ? 1 : 0;
  const groupId = document.querySelector('#new-task-group')?.value || '';


  try {
    if (editingTaskId !== null) {
      const existing = tasks.find(t => t.id === Number(editingTaskId));
      if (!existing) {
        closeModals();
        showToast('Task not found.');
        return;
      }

      const prevStatus = existing.status;
      const becameCompleted = prevStatus !== 'Completed' && status === 'Completed';

      if (!tasksAreRemote) {
        existing.title = title;
        existing.description = description;
        existing.deadline = deadline;
        existing.priority = priority;
        existing.status = status;
        existing.category = category;
        existing.repeat = Boolean(repeat);

        const spawned = becameCompleted && existing.repeat
          ? spawnRecurring(existing)
          : null;

        closeModals();
        refreshTaskViews();
        showToast(spawned
          ? 'Task updated — next week’s copy is scheduled'
          : 'Task updated in guest mode');
        return;
      }

      if (existing.serverPending || existing._tempId) {
        showToast('Task is still saving — please try again in a moment');
        return;
      }

      await taskApi('update', {
        id: String(existing.id),
        title,
        description,
        due_date: deadline,
        priority: toDatabasePriority(priority),
        status: toDatabaseStatus(status),
        category,
        repeat: String(repeat)
      });

      await loadTasksFromDatabase();

      let spawned = null;
      if (becameCompleted && Boolean(repeat)) {
        const reloaded = tasks.find(t => t.id === existing.id);
        if (reloaded) {
          spawned = spawnRecurring(reloaded);
          if (spawned) refreshTaskViews();
        }
      }

      closeModals();
      showToast(spawned
        ? 'Task updated — next week’s copy is scheduled'
        : 'Task updated successfully');
      return;
    }

    if (!tasksAreRemote) {
      tasks.unshift({
        id: Date.now(),
        title,
        description,
        deadline,
        priority,
        status,
        category,
        repeat: Boolean(repeat)
      });

      e.target.reset();
      closeModals();
      renderTasks();
      showToast('Task created in guest mode');
      return;
    }


    await taskApi('create', {
      title,
      description,
      due_date: deadline,
      priority: toDatabasePriority(priority),
      status: toDatabaseStatus(status),
      category,
      repeat: String(repeat),
      group_id: groupId
    });


    await loadTasksFromDatabase();

    e.target.reset();
    closeModals();
    showToast('Task created successfully');
  } catch (error) {
    showToast(error.message);
  } finally {
    savingTask = false;
    if (submitBtn) submitBtn.disabled = false;
  }
});


/* "Add time slot" writes real weekly hours. provider_availability is keyed
   by day of week, not by calendar date, so the day you pick sets the hours
   for that weekday — and when the weekday already has hours they move
   instead of stacking a second row, which would drop the day into the
   protected multi-block state and lock it out of single-row edits. */
document.querySelector('#slot-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const dateEl=document.querySelector('#slot-date');
  const startEl=document.querySelector('#slot-start');
  const endEl=document.querySelector('#slot-end');
  const date=dateEl?dateEl.value:'';
  const start=startEl?startEl.value:'';
  const end=endEl?endEl.value:'';
  if(!date||!start||!end){showToast('Pick a day and a start and end time');return;}
  if(end<=start){showToast('End time must be after the start time');return;}
  if(!canManageAvailability()){showToast('Only providers can publish hours');return;}
  const when=new Date(`${date}T12:00:00`);
  if(isNaN(when)){showToast('That date could not be read');return;}
  const dow=when.getDay();
  const dayLabel=when.toLocaleDateString('en-GB',{weekday:'long'});
  const existing=availability.find(a=>a.dow===dow);
  if(existing&&existing.multiBlock){
    showToast(`${dayLabel} has multiple saved blocks — edit them under Weekly hours`);
    return;
  }
  const payload=existing&&existing.id!==null
    ? {action:'update_availability',id:existing.id,day_of_week:dow,start_time:start,end_time:end,is_active:true}
    : {action:'create_availability',day_of_week:dow,start_time:start,end_time:end,is_active:true};
  const btn=e.target.querySelector('.primary-button');
  if(btn)btn.disabled=true;
  try{
    const {ok,data}=await availabilityApi('POST',payload);
    if(!ok){showToast(data.message||'Could not save those hours');return;}
    e.target.reset();
    closeModals();
    showToast(data.message||`${dayLabel} hours saved — ${start}–${end}`);
    await loadAvailability({silentError:true});
  }catch(err){
    showToast('Could not reach the server');
  }finally{
    if(btn)btn.disabled=false;
  }
});

function buildCalendar(){
  const grid=document.querySelector('#month-grid');
  const monthLabel=new Date(calYear,calMonth,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  document.querySelector('#cal-title').textContent=monthLabel;
  document.querySelector('#cal-eyebrow').textContent=monthLabel;

  // events keyed by ISO date: task deadlines + booked meetings.
  // A finished card is done — the calendar stops offering it as something
  // still ahead, exactly like the agenda, the reminders and the dashboard.
  const events={};
  tasks.filter(t=>t.status!=='Completed').forEach(t=>{(events[t.deadline]=events[t.deadline]||[]).push({kind:'task',label:t.title,time:'',sub:`${t.priority} priority · ${t.category}`})});
  meetings.forEach(m=>{(events[m.date]=events[m.date]||[]).push({kind:'meeting',label:m.title,time:m.time,sub:`with ${m.with}`,tone:m.tone})});

  const first=new Date(calYear,calMonth,1);
  const startOffset=(first.getDay()+6)%7; // Monday-first grid
  const daysInMonth=new Date(calYear,calMonth+1,0).getDate();
  const prevDays=new Date(calYear,calMonth,0).getDate();
  const cells=[];
  for(let i=startOffset-1;i>=0;i--)cells.push({n:prevDays-i,muted:true});
  for(let d=1;d<=daysInMonth;d++)cells.push({n:d,muted:false,iso:`${calYear}-${String(calMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`});
  let next=1;
  while(cells.length<42)cells.push({n:next++,muted:true});

  grid.innerHTML=cells.map(c=>{
    if(c.muted)return `<div class="month-day muted"><span class="day-number">${c.n}</span></div>`;
    const dayEvents=(events[c.iso]||[]).sort((a,b)=>(a.time||'zz').localeCompare(b.time||'zz'));
    const chips=dayEvents.slice(0,2).map(ev=>`<span class="calendar-event ${ev.kind}">${escapeHTML(ev.label)}</span>`).join('');
    const more=dayEvents.length>2?`<span class="calendar-event more">+${dayEvents.length-2} more</span>`:'';
    const longDate=new Date(`${c.iso}T12:00:00`).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
    return `<div class="month-day ${c.iso===TODAY?'today':''} ${c.iso===calSelected?'selected':''}" data-date="${c.iso}" role="button" tabindex="0"><span class="sr-only">${longDate}</span><span class="day-number">${c.n}</span>${chips}${more}</div>`;
  }).join('');

  renderAgenda();
  renderWeek();
  applyCalView();
}

function renderAgenda(){
  const d=new Date(`${calSelected}T12:00:00`);
  document.querySelector('#agenda-weekday').textContent=d.toLocaleDateString('en-GB',{weekday:'long'});
  document.querySelector('#agenda-date').textContent=d.toLocaleDateString('en-GB',{month:'long',day:'numeric'});
  document.querySelector('#agenda-daynum').textContent=d.getDate();

  const dayTasks=tasks.filter(t=>t.deadline===calSelected&&t.status!=='Completed').map(t=>({kind:'task',label:t.title,time:t.deadline===calSelected?'All day':'',sub:`${t.priority} priority · ${t.category}`}));
  const dayMeetings=meetings.filter(m=>m.date===calSelected).map(m=>({kind:'meeting',label:m.title,time:m.time,sub:`with ${m.with}`,tone:m.tone}));
  const items=[...dayMeetings.sort((a,b)=>a.time.localeCompare(b.time)),...dayTasks];

  const box=document.querySelector('#agenda-events');
  if(!items.length){
    box.innerHTML=`<div class="agenda-empty"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><strong>Nothing scheduled</strong><p>A clear day — enjoy it or plan something new.</p></div>`;
    return;
  }
  box.innerHTML=items.map(ev=>`<div class="agenda-item ${ev.kind==='task'?'task-agenda':(ev.tone==='orange'?'orange-event':'violet-event')}">${ev.time?`<time>${escapeHTML(ev.time)}</time>`:'<time>·</time>'}<div><strong>${escapeHTML(ev.label)}</strong><small>${escapeHTML(ev.sub)}</small></div></div>`).join('');
}

// delegated so the buttons exist in both the month panel and the week header
document.querySelector('#page-calendar').addEventListener('click',e=>{
  const btn=e.target.closest('[data-cal-nav]');
  if(!btn)return;
  if(calView==='week'){
    const d=weekStartOf(calSelected);
    d.setDate(d.getDate()+(btn.dataset.calNav==='next'?7:-7));
    setSelectedDate(isoDate(d));
  }else{
    calMonth+=btn.dataset.calNav==='next'?1:-1;
    if(calMonth<0){calMonth=11;calYear--}
    if(calMonth>11){calMonth=0;calYear++}
  }
  buildCalendar();
});

document.querySelector('#cal-today').addEventListener('click',()=>{
  const t=new Date();
  calYear=t.getFullYear();calMonth=t.getMonth();calSelected=TODAY;
  buildCalendar();
  showToast('Jumped to today');
});

document.querySelector('#month-grid').addEventListener('click',e=>{
  const cell=e.target.closest('[data-date]');
  if(!cell)return;
  calSelected=cell.dataset.date;
  buildCalendar();
});
document.querySelector('#month-grid').addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ')return;
  const cell=e.target.closest('[data-date]');
  if(!cell)return;
  e.preventDefault();
  calSelected=cell.dataset.date;
  buildCalendar();
});

/* ---- Week view: 7-day grid with hour rows, meetings and all-day task deadlines ---- */
function setSelectedDate(iso){
  calSelected=iso;
  const d=new Date(`${iso}T12:00:00`);
  calYear=d.getFullYear();
  calMonth=d.getMonth();
}
function weekStartOf(iso){
  const d=new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate()-((d.getDay()+6)%7)); // Monday-first
  return d;
}
function applyCalView(){
  const week=calView==='week';
  document.querySelector('#week-view').hidden=!week;
  document.querySelector('.calendar-layout').hidden=week;
  document.querySelectorAll('[data-cal-nav]').forEach(b=>{
    b.setAttribute('aria-label',`${b.dataset.calNav==='next'?'Next':'Previous'} ${week?'week':'month'}`);
  });
}
function renderWeek(){
  const start=weekStartOf(calSelected);
  const days=[];
  for(let i=0;i<7;i++){const d=new Date(start);d.setDate(start.getDate()+i);days.push(d)}
  const isos=days.map(isoDate);

  // events keyed by ISO date: task deadlines (all day) + meetings (timed)
  const byDate={};
  tasks.filter(t=>t.status!=='Completed').forEach(t=>{(byDate[t.deadline]=byDate[t.deadline]||[]).push({kind:'task',label:t.title})});
  meetings.forEach(m=>{(byDate[m.date]=byDate[m.date]||[]).push({kind:'meeting',label:m.title,time:m.time,tone:m.tone,with:m.with})});

  const H0=8,H1=21,HRS=46; // visible hours 08:00–20:00
  const rangeLabel=days[0].toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})+
    ' – '+days[6].toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  const nav=`<div class="calendar-head"><button aria-label="Previous week" data-cal-nav="prev"><svg class="ico" aria-hidden="true"><use href="#i-arrow-l"/></svg></button><h2 id="week-title">${rangeLabel}</h2><button aria-label="Next week" data-cal-nav="next"><svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></button></div>`;
  const head=`<div class="week-head"><div class="week-gutter">week</div>${days.map((d,i)=>{
    const iso=isos[i];
    return `<button type="button" class="week-day ${iso===TODAY?'today':''} ${iso===calSelected?'selected':''}" data-week-day="${iso}"><small>${d.toLocaleDateString('en-GB',{weekday:'short'})}</small><strong>${d.getDate()}</strong></button>`;
  }).join('')}</div>`;
  const allday=`<div class="week-allday"><div class="week-gutter">all day</div>${isos.map(iso=>{
    const items=(byDate[iso]||[]).filter(e=>e.kind==='task');
    return `<div class="week-allday-cell">${items.map(t=>`<span class="calendar-event task">${escapeHTML(t.label)}</span>`).join('')}</div>`;
  }).join('')}</div>`;
  const times=`<div class="week-times">${Array.from({length:H1-H0},(_,i)=>`<span style="top:${i*HRS}px">${String(H0+i).padStart(2,'0')}:00</span>`).join('')}</div>`;
  const cols=isos.map(iso=>{
    const evs=(byDate[iso]||[]).filter(e=>e.kind==='meeting').map(m=>{
      const [hh,mm]=m.time.split(':').map(Number);
      if(hh<H0||hh>=H1)return '';
      const top=(hh-H0)*HRS+Math.round(mm/60*HRS);
      return `<div class="week-event ${m.tone==='orange'?'orange':''}" style="top:${top}px"><strong>${escapeHTML(m.label)}</strong><small>${escapeHTML(m.time)} · with ${escapeHTML(m.with)}</small></div>`;
    }).join('');
    return `<div class="week-col ${iso===TODAY?'today-col':''}">${evs}</div>`;
  }).join('');
  document.querySelector('#week-view').innerHTML=nav+`<div class="week-scroll">${head}${allday}<div class="week-body">${times}${cols}</div></div>`;
}

document.querySelector('#week-view').addEventListener('click',e=>{
  const day=e.target.closest('[data-week-day]');
  if(!day)return;
  setSelectedDate(day.dataset.weekDay);
  buildCalendar();
});

document.querySelectorAll('[data-cal-view]').forEach(btn=>btn.addEventListener('click',()=>{
  calView=btn.dataset.calView;
  document.querySelectorAll('[data-cal-view]').forEach(b=>{
    const on=b===btn;
    b.classList.toggle('active',on);
    b.setAttribute('aria-pressed',String(on));
  });
  applyCalView();
}));

/* ---- ICS export: real .ics Blob built from meetings + task deadlines ---- */
function icsEscape(s){return String(s).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n')}
function buildICS(){
  const p=n=>String(n).padStart(2,'0');
  const fmtLocal=d=>`${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  const fmtDate=d=>`${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}`;
  const now=new Date();
  const stamp=`${now.getUTCFullYear()}${p(now.getUTCMonth()+1)}${p(now.getUTCDate())}T${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}Z`;
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Planify//Task and Appointment Management System//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Planify'];
  meetings.forEach(m=>{
    const start=new Date(`${m.date}T${m.time}:00`);
    const end=new Date(start.getTime()+60*60*1000);
    lines.push('BEGIN:VEVENT',`UID:planify-meeting-${m.id}@planify`,`DTSTAMP:${stamp}`,
      `DTSTART:${fmtLocal(start)}`,`DTEND:${fmtLocal(end)}`,
      `SUMMARY:${icsEscape(m.title)}`,`DESCRIPTION:${icsEscape('with '+m.with)}`,'END:VEVENT');
  });
  tasks.filter(t=>t.status!=='Completed').forEach(t=>{
    const start=new Date(`${t.deadline}T12:00:00`);
    const end=new Date(start);end.setDate(end.getDate()+1);
    lines.push('BEGIN:VEVENT',`UID:planify-task-${t.id}@planify`,`DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${fmtDate(start)}`,`DTEND;VALUE=DATE:${fmtDate(end)}`,
      `SUMMARY:${icsEscape('Task due: '+t.title)}`,
      `DESCRIPTION:${icsEscape(t.priority+' priority · '+t.category)}`,
      `CATEGORIES:${icsEscape(t.category)}`,'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n')+'\r\n';
}
function exportICS(){
  try{
    const blob=new Blob([buildICS()],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;
    a.download='planify-calendar.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
    showToast('Calendar exported as planify-calendar.ics');
  }catch(err){
    showToast('Could not export the calendar');
  }
}
document.querySelector('#cal-export').addEventListener('click',exportICS);

/* ---- ICS subscription: a secret per-user feed URL the phone calendar
   re-syncs on its own. First click mints the token (or reuses it) and
   copies the link; a long-press-free second path re-mints via prefs.php. */
async function subscribeICS(){
  if(!isSignedIn()){showToast('Sign in to subscribe your calendar');return;}
  try{
    let res=await fetch('prefs.php',{credentials:'same-origin'});
    if(res.status===401){showToast('Sign in to subscribe your calendar');return;}
    let data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success)throw new Error(data.message||'read failed');
    let url=data.ics&&data.ics.url;
    if(!url){
      res=await fetch('prefs.php',{method:'POST',headers:csrfHeaders({'Content-Type':'application/json'}),
        body:JSON.stringify({action:'ics',op:'create'}),credentials:'same-origin'});
      data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success)throw new Error(data.message||'create failed');
      url=data.ics&&data.ics.url;
    }
    if(!url)throw new Error('no url');
    try{await navigator.clipboard.writeText(url);}catch{}
    showToast('Subscription link copied — paste it into Google or Apple Calendar');
  }catch(err){
    showToast('Could not build the subscription link');
  }
}
document.querySelector('#cal-subscribe')?.addEventListener('click',subscribeICS);

/* ---- ICS import: pull a class schedule from Google/Outlook (.ics) ----
   timed events become meetings, all-day events become tasks, and anything
   already present (same title + day) is skipped. The Import button feeds
   the file input; MagneticDropZone feeds the same path from a drag. */
let importSeq=0;
const icsFileInput=document.querySelector('#ics-file');
document.querySelector('#cal-import')?.addEventListener('click',()=>icsFileInput?.click());
async function importIcsFile(file){
  if(!file)return;
  try{
    const text=await file.text();
    const events=CORE.parseICS(text);
    if(!events.length){showToast('No events found in that file');return;}
    let addedTasks=0,addedMeetings=0,skipped=0;
    events.forEach(ev=>{
      const iso=isoDate(ev.start);
      if(ev.allDay){
        if(tasks.some(t=>t.title===ev.summary&&t.deadline===iso)){skipped++;return;}
        tasks.push({id:Date.now()+(importSeq++),title:ev.summary,description:ev.description||'Imported from calendar.',deadline:iso,priority:'Medium',status:'To do',category:'Study',repeat:false});
        addedTasks++;
      }else{
        const time=`${String(ev.start.getHours()).padStart(2,'0')}:${String(ev.start.getMinutes()).padStart(2,'0')}`;
        if(meetings.some(m=>m.title===ev.summary&&m.date===iso&&m.time===time)){skipped++;return;}
        meetings.push({id:Date.now()+(importSeq++),title:ev.summary,date:iso,time,with:ev.description||'Imported'});
        addedMeetings++;
      }
    });
    renderTasks();
    buildCalendar();
    const parts=[];
    if(addedMeetings)parts.push(`${addedMeetings} appointment${addedMeetings>1?'s':''}`);
    if(addedTasks)parts.push(`${addedTasks} task${addedTasks>1?'s':''}`);
    if(!parts.length)showToast('Everything in that file is already on your calendar');
    else showToast(`Imported ${parts.join(' and ')}${skipped?` · ${skipped} skipped`:''}`);
  }catch{
    showToast('Could not read that .ics file');
  }finally{
    if(icsFileInput)icsFileInput.value='';
  }
}
if(icsFileInput)icsFileInput.addEventListener('change',()=>{
  const file=icsFileInput.files&&icsFileInput.files[0];
  if(file)importIcsFile(file);
});

/* MagneticDropZone (lab) — drag any file over the window and a card lifts
   toward the cursor; drop an .ics and it imports through the same path.
   Reduced motion keeps the card still (it is a target, not a decoration). */
const dzOverlay=document.createElement('div');
dzOverlay.className='dropzone-overlay';
dzOverlay.innerHTML=`<div class="dropzone-card"><svg class="ico" aria-hidden="true"><use href="#i-upload"/></svg><strong>Drop to import</strong><p>Release an .ics file and Planify drops its events onto the calendar.</p></div>`;
document.body.appendChild(dzOverlay);
const dzCard=dzOverlay.querySelector('.dropzone-card');
let dzOn=false,dzDepth=0;
function dzShow(on){
  if(on===dzOn)return;
  dzOn=on;
  dzOverlay.classList.toggle('on',on);
  if(!on){dzCard.style.setProperty('--mx','0px');dzCard.style.setProperty('--my','0px')}
}
const dzHasFiles=e=>!!(e.dataTransfer&&e.dataTransfer.types&&Array.prototype.indexOf.call(e.dataTransfer.types,'Files')>=0);
window.addEventListener('dragenter',e=>{if(!dzHasFiles(e))return;e.preventDefault();dzDepth++;dzShow(true)});
window.addEventListener('dragover',e=>{
  if(!dzOn)return;
  e.preventDefault();
  e.dataTransfer.dropEffect='copy';
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const r=dzCard.getBoundingClientRect();
  const dx=e.clientX-(r.left+r.width/2);
  const dy=e.clientY-(r.top+r.height/2);
  dzCard.style.setProperty('--mx',Math.max(-16,Math.min(16,dx*.12))+'px');
  dzCard.style.setProperty('--my',Math.max(-16,Math.min(16,dy*.12))+'px');
});
window.addEventListener('dragleave',e=>{
  if(!dzOn)return;
  dzDepth=Math.max(0,dzDepth-1);
  if(!dzDepth||e.relatedTarget===null)dzShow(false);
});
window.addEventListener('drop',e=>{
  if(!dzOn)return;
  e.preventDefault();
  dzDepth=0;
  dzShow(false);
  const file=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
  if(!file)return;
  if(!/\.ics$/i.test(file.name)&&file.type!=='text/calendar'){showToast('Only .ics calendar files can be imported');return;}
  importIcsFile(file);
});

function renderProviders(list){
  const grid=document.querySelector('#provider-grid');
  if(!grid)return;
  const shown=list||filteredProviders();
  if(!shown.length){
    if(!providersFromOffers().length){
      grid.innerHTML=`<div class="provider-empty"><strong>Nothing published yet</strong>Offers appear here the moment a provider publishes one — check back soon.</div>`;
    }else{
      grid.innerHTML=`<div class="provider-empty"><strong>No offers match</strong>Try a different search, or switch the filter back to All offers.</div>`;
    }
    return;
  }
  grid.innerHTML=shown.map(p=>`<article class="provider-card ${selectedProvider&&selectedProvider.id===p.id?'selected':''}" data-provider="${p.id}"><div class="provider-top"><div class="avatar" style="background:${p.color}">${escapeHTML(p.initials)}</div><div><h3>${escapeHTML(p.name)}</h3><p>${escapeHTML(p.role)}</p></div><span class="rating"><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg> ${escapeHTML(p.rating)}</span></div><p>${escapeHTML(p.bio)}</p><div class="skill-row">${p.skills.map(s=>`<span>${escapeHTML(s)}</span>`).join('')}</div><div class="provider-foot"><span class="available-now">● ${p.mode==='Auto-confirm'?'Instant confirm':'On approval'}</span><span>Pick a time <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span></div></article>`).join('');
}

function filteredProviders(){
  const search=document.querySelector('#provider-search');
  const q=(search?search.value:'').toLowerCase().trim();
  return providersFromOffers().filter(p=>{
    const chipOK=selectedChip==='all'
      || (selectedChip==='instant'?p.mode==='Auto-confirm':p.mode!=='Auto-confirm');
    const textOK=`${p.name} ${p.role} ${p.skills.join(' ')}`.toLowerCase().includes(q);
    return chipOK&&textOK;
  });
}

/* ReceiptPrinter (lab) — a confirmed booking prints its receipt out of a
   slot: processing → printing (stepped feed) → confirmed (stamp pops).
   One at a time, bottom-right, clear of the toast up top. */
function showReceipt(title,rows,stamp){
  document.querySelectorAll('.receipt-print').forEach(n=>n.remove());
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el=document.createElement('div');
  el.className='receipt-print';
  el.setAttribute('role','status');
  el.dataset.state='processing';
  el.innerHTML=`<div class="receipt-slot"><span>Planify printer</span><span class="receipt-status">Processing…</span></div>`
    +`<div class="receipt-window"><div class="receipt"><p class="receipt-brand">Planify · appointment slip</p>`
    +`<h4>${title}</h4>`
    +rows.map(r=>`<p class="receipt-row"><span>${r[0]}</span><strong>${r[1]}</strong></p>`).join('')
    +`<p class="receipt-stamp">${stamp}</p></div></div>`;
  document.body.appendChild(el);
  const status=el.querySelector('.receipt-status');
  requestAnimationFrame(()=>el.classList.add('in'));
  if(reduce){
    el.dataset.state='complete';
    status.textContent='Confirmed';
    setTimeout(()=>{el.classList.remove('in');setTimeout(()=>el.remove(),350)},2600);
    return;
  }
  setTimeout(()=>{el.dataset.state='printing';status.textContent='Printing…'},650);
  setTimeout(()=>{el.dataset.state='complete';status.textContent='Confirmed'},1550);
  setTimeout(()=>{el.classList.remove('in');setTimeout(()=>el.remove(),400)},3600);
}

/* Slots are stated in the provider's clock (the site runs on
   Africa/Casablanca). When the reader's own timezone differs, each slot
   also shows what that hour is where they are — the same shift the live
   GMT-offset labels use in Settings. */
const PROVIDER_TZ='Africa/Casablanca';
function tzOffsetMinutes(tz,date){
  try{
    const part=new Intl.DateTimeFormat('en-GB',{timeZone:tz,timeZoneName:'shortOffset'})
      .formatToParts(date).find(p=>p.type==='timeZoneName');
    const m=/GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part?part.value:'');
    if(!m)return 0;
    return (m[1]==='-'?-1:1)*(parseInt(m[2],10)*60+(m[3]?parseInt(m[3],10):0));
  }catch{return 0;}
}
function viewerTimezone(){
  try{return Intl.DateTimeFormat().resolvedOptions().timeZone||PROVIDER_TZ;}catch{return PROVIDER_TZ;}
}
/* '14:30' in the provider's zone -> the reader's local 'HH:MM', or null
   when the two clocks agree (nothing extra to say). */
function slotInViewerTz(slot,dateIso){
  const tz=viewerTimezone();
  if(!tz||tz===PROVIDER_TZ)return null;
  const at=new Date(`${dateIso}T${slot}:00`);
  if(isNaN(at))return null;
  const diff=tzOffsetMinutes(tz,at)-tzOffsetMinutes(PROVIDER_TZ,at);
  if(!diff)return null;
  const shifted=new Date(at.getTime()+diff*60000);
  const p=n=>String(n).padStart(2,'0');
  return `${p(shifted.getHours())}:${p(shifted.getMinutes())}`;
}

/* A slot is one hour. Anything of the member's that overlaps it — a local
   calendar meeting or a real appointment from the API — greys the slot out
   in the picker, and the offer dialog warns about the same clash live. Tasks
   are all-day (their deadline is a date, not an hour) so they never disable
   a slot; they surface as a note under the grid instead. */
const SLOT_MINUTES = 60;
function hhmmToMinutes(t){
  const m=/^(\d{1,2}):(\d{2})/.exec(String(t||''));
  return m?(Number(m[1])*60+Number(m[2])):null;
}
function busyBlocksOn(dateIso){
  const out=[];
  const own=AUTH.authenticated?MY_APPOINTMENTS:[];
  const push=(startMin,label,short)=>{
    if(startMin===null)return;
    out.push({start:startMin,end:startMin+SLOT_MINUTES,label,short});
  };
  meetings.forEach(m=>{
    if(m.date!==dateIso)return;
    push(hhmmToMinutes(m.time),`your meeting “${m.title||'appointment'}”${m.with?` with ${m.with}`:''}`,'busy · meeting');
  });
  own.forEach(a=>{
    if(a.date!==dateIso||a.status==='cancelled')return;
    push(hhmmToMinutes(a.time),`${a.status==='pending'?'your pending booking':'your appointment'} “${a.title||'meeting'}”`,'busy · booking');
  });
  return out;
}
function slotClashOn(dateIso,time){
  const s=hhmmToMinutes(time);
  if(s===null)return null;
  return busyBlocksOn(dateIso).find(b=>s<b.end&&b.start<s+SLOT_MINUTES)||null;
}
function dueTasksOn(dateIso){
  return tasks.filter(t=>t.deadline===dateIso&&t.status!=='Completed');
}
function dayIsBusy(dateIso){
  return dayHasEvents(dateIso)||(AUTH.authenticated&&MY_APPOINTMENTS.some(a=>a.date===dateIso&&a.status!=='cancelled'));
}
/* The typed datetime in the offer dialog gets the same treatment as the
   picker: a live line under the hint when the hour is already taken or the
   day carries a deadline. The server still has the final say. */
function watchBookingConflicts(wrap){
  const input=wrap.querySelector('#ask-input');
  const hint=wrap.querySelector('[data-ask-hint]');
  if(!input||!hint)return;
  const warn=document.createElement('p');
  warn.className='field-hint clash-hint';
  warn.hidden=true;
  hint.insertAdjacentElement('afterend',warn);
  input.addEventListener('input',()=>{
    const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})/.exec(input.value.trim());
    if(!m){warn.hidden=true;return;}
    const clash=slotClashOn(m[1],m[2]);
    const due=dueTasksOn(m[1]).length;
    const bits=[];
    if(clash)bits.push(`That hour is already taken — ${clash.label}.`);
    if(due)bits.push(`You have ${due} task${due>1?'s':''} due that day.`);
    if(!bits.length){warn.hidden=true;return;}
    warn.hidden=false;
    warn.textContent=bits.join(' ');
  });
}

function renderBookingSummary(){
  const box=document.querySelector('#booking-summary');
  if(!selectedProvider){box.innerHTML=emptyBookingHTML;return;}
  // next 7 bookable days starting today
  const days=[];
  for(let i=0;i<7;i++){const d=new Date();d.setDate(d.getDate()+i);days.push(isoDate(d));}
  if(!days.includes(bookDate))bookDate=days[0];
  // a slot that went busy while the picker was open cannot stay selected
  if(selectedSlot&&slotClashOn(bookDate,selectedSlot))selectedSlot=null;
  const dateLabel=new Date(`${bookDate}T12:00:00`).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  const due=dueTasksOn(bookDate);
  const daySlots=slotsForDate(bookDate);
  if(selectedSlot&&!daySlots.includes(selectedSlot))selectedSlot=null;
  const slots=daySlots.length?daySlots.map(s=>{
    const clash=slotClashOn(bookDate,s);
    const local=slotInViewerTz(s,bookDate);
    const note=clash
      ? `<small>${escapeHTML(clash.short)}</small>`
      : (local?`<small>${local} your time</small>`:'');
    return `<button class="slot ${clash?'busy':''} ${selectedSlot===s?'selected':''}" data-slot="${s}"${clash?` disabled title="${escapeHTML('Taken — '+clash.label)}"`:''}>${s}${note}</button>`;
  }).join(''):`<p class="slot-note">${providerAvailability===null?'Checking this provider’s open hours…':'No open hours on this day — try another date.'}</p>`;
  const dueNote=due.length?`<p class="slot-note">You have ${due.length} task${due.length>1?'s':''} due this day.</p>`:'';
  const guestPromptReady=!AUTH.authenticated&&!daySlots.length&&providerAvailability!==null;
  const confirmEnabled=Boolean(selectedSlot)||guestPromptReady;
  const confirmLabel=selectedSlot
    ? `Book ${selectedSlot} on ${dateLabel}`
    : (guestPromptReady?'Book this offer':'Pick a time to book');
  box.innerHTML=`<div class="selected-provider"><div class="avatar" style="background:${selectedProvider.color}">${escapeHTML(selectedProvider.initials)}</div><div><strong>${escapeHTML(selectedProvider.name)}</strong><small>${escapeHTML(selectedProvider.role)}</small></div></div><p class="slot-date">Choose a day</p><div class="date-strip">${days.map(d=>`<button type="button" class="date-day ${d===bookDate?'selected':''}" data-book-date="${d}">${dayIsBusy(d)?'<i class="day-dot" aria-hidden="true"></i>':''}<span>${new Date(`${d}T12:00:00`).toLocaleDateString('en-GB',{weekday:'short'})}</span><strong>${new Date(`${d}T12:00:00`).getDate()}</strong></button>`).join('')}</div><p class="slot-date">${dateLabel}</p><div class="slots">${slots}</div>${dueNote}<button class="primary-button full booking-confirm" id="confirm-booking" ${confirmEnabled?'':'disabled'}>${confirmLabel}</button>`;
}

document.querySelector('#provider-grid').addEventListener('click',e=>{
  const card=e.target.closest('[data-provider]');
  if(!card)return;
  selectedProvider=providersFromOffers().find(p=>p.id===Number(card.dataset.provider))||null;
  selectedSlot=null;
  providerAvailability=null;
  renderProviders(filteredProviders());
  renderBookingSummary();
  if(selectedProvider)loadProviderAvailability(selectedProvider.providerId);
});

/* the picked offer's real weekly hours — everything on the summary's
   date strip and slot row is derived from this, never from a canned list */
async function loadProviderAvailability(providerId){
  providerAvailability=null;
  if(!providerId){providerAvailability=[];renderBookingSummary();return;}
  if(!AUTH.authenticated){
    providerAvailability=(selectedProvider&&selectedProvider.providerId===providerId&&Array.isArray(selectedProvider.availability))
      ? selectedProvider.availability
      : [];
    renderBookingSummary();
    return;
  }
  try{
    const {ok,status,data}=await availabilityApi('GET',null,`?provider_id=${encodeURIComponent(providerId)}`);
    if(status===401)return;
    if(ok&&Array.isArray(data.availability))providerAvailability=data.availability;
  }catch(err){/* the summary still works: the server verifies the slot on submit */}
  if(selectedProvider&&selectedProvider.providerId===providerId)renderBookingSummary();
}

/* hourly slots inside the provider's published window for this date */
function slotsForDate(dateIso){
  const dow=new Date(`${dateIso}T12:00:00`).getDay();
  const rows=(providerAvailability||[]).filter(r=>Number(r.day_of_week)===dow&&r.is_active!==0&&r.is_active!==false);
  const out=[];
  for(const r of rows){
    const start=normalizeAvailabilityTime(r.start_time,'');
    const end=normalizeAvailabilityTime(r.end_time,'');
    if(!start||!end)continue;
    let [h,m]=start.split(':').map(Number);
    const [eh,em]=end.split(':').map(Number);
    let guard=0;
    while((h<eh||(h===eh&&m<em))&&guard++<48){
      out.push(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);
      m+=60;h+=Math.floor(m/60);m%=60;
    }
  }
  return [...new Set(out)].sort();
}
document.querySelector('#booking-summary').addEventListener('click',async e=>{
  const day=e.target.closest('[data-book-date]');
  if(day){bookDate=day.dataset.bookDate;selectedSlot=null;renderBookingSummary();return;}
  const slot=e.target.closest('[data-slot]');
  if(slot){selectedSlot=slot.dataset.slot;renderBookingSummary();return;}
  if(e.target.id==='confirm-booking'&&!AUTH.authenticated){
    openGuestAuthPrompt(selectedProvider?{title:selectedProvider.role,providerName:selectedProvider.name,price:selectedProvider.price}:null);
    return;
  }
  if(e.target.id==='confirm-booking'&&selectedSlot&&!bookingInFlight){
    const offerId=selectedProvider.id;
    const who=selectedProvider.name;
    const label=new Date(`${bookDate}T12:00:00`).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
    const localSlot=slotInViewerTz(selectedSlot,bookDate);
    const btn=e.target;
    btn.disabled=true;
    /* one real row through appointments.php — the receipt only prints
       once the server has actually accepted the booking */
    const booked=await bookOffer(offerId,`${bookDate} ${selectedSlot}`);
    btn.disabled=false;
    if(!booked)return;
    showReceipt('Appointment booked',[
      ['With',who],
      ['Offer',selectedProvider.role],
      ['Day',label],
      ['Time',localSlot?`${selectedSlot} · ${localSlot} your time`:selectedSlot]
    ],'Confirmed');
    selectedSlot=null;
    await loadBookings();          // pulls the real row back in, and with it
                                   // syncMeetingsFromAppointments() for the agenda
    buildCalendar();
    renderDashboardStats();
    renderDashboardAgenda();
    renderNotifications();
    renderBookingSummary();
  }
});
document.querySelector('#provider-search').addEventListener('input',()=>renderProviders(filteredProviders()));
document.querySelector('#provider-chips').addEventListener('click',e=>{
  const chip=e.target.closest('[data-chip]');
  if(!chip)return;
  selectedChip=chip.dataset.chip;
  document.querySelectorAll('#provider-chips button').forEach(b=>b.classList.toggle('active',b===chip));
  renderProviders(filteredProviders());
});

/* ============================================================
   AVAILABILITY PERSISTENCE — My Availability persists weekly
   provider schedules through controllers/AvailabilityController.php.
   ============================================================ */
const AVAILABILITY_API = '../controllers/AvailabilityController.php';
const availabilityInFlight = new Set();

function canManageAvailability(){
  return isSignedIn() && Boolean(AUTH.permissions && (AUTH.permissions.ownAvailability || AUTH.permissions.manageOffers));
}

function normalizeAvailabilityTime(value, fallback = '09:00'){
  if(typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const match = trimmed.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  return match ? `${match[1]}:${match[2]}` : fallback;
}

function resetAvailabilityToEmpty(){
  availability.forEach(slot => {
    slot.id = null;
    slot.enabled = false;
    slot.start = slot.defaultStart;
    slot.end = slot.defaultEnd;
    slot.multiBlock = false;
    slot.blockCount = 0;
    slot.blocks = [];
  });
}

function snapshotAvailabilitySlot(slot){
  return {
    id: slot.id,
    enabled: slot.enabled,
    start: slot.start,
    end: slot.end,
    multiBlock: slot.multiBlock,
    blockCount: slot.blockCount,
    blocks: Array.isArray(slot.blocks) ? slot.blocks.map(b => ({ ...b })) : []
  };
}

function restoreAvailabilitySlot(slot, prev){
  if(!slot || !prev) return;
  slot.id = prev.id;
  slot.enabled = prev.enabled;
  slot.start = prev.start;
  slot.end = prev.end;
  slot.multiBlock = prev.multiBlock;
  slot.blockCount = prev.blockCount;
  slot.blocks = prev.blocks;
}

async function availabilityApi(method = 'GET', payload = null, query = ''){
  const opts = { method, credentials: 'same-origin' };
  if(method !== 'GET'){
    opts.headers = csrfHeaders(payload !== null ? { 'Content-Type': 'application/json' } : {});
    if(payload !== null) opts.body = JSON.stringify(payload);
  }
  const res = await fetch(`${AVAILABILITY_API}${query}`, opts);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && Boolean(data.success), status: res.status, data };
}

function renderAvailability(){
  const container = document.querySelector('#availability-days');
  if(!container) return;
  const remoteMode = canManageAvailability();
  container.innerHTML = availability.map((d,i)=>{
    const busy = availabilityInFlight.has(d.dow);
    const locked = d.multiBlock || busy;
    const inputsDisabled = locked || !d.enabled;
    const removeDisabled = locked || (remoteMode ? d.id === null : !d.enabled);
    let warningHtml = '';
    if(d.multiBlock){
      const summary = d.blocks.map(b => `${b.start}–${b.end}${b.enabled ? '' : ' (inactive)'}`).join(', ');
      warningHtml = `<small class="field-hint" data-day-warning="${i}" style="grid-column:1 / -1;margin-top:0;color:var(--red,#b91c1c)">${d.blockCount} saved blocks (${escapeHTML(summary)}) — protected from single-row edits.</small>`;
    }
    return `<div class="availability-day" data-day-index="${i}"${d.id !== null ? ` data-availability-id="${d.id}"` : ''}${d.multiBlock ? ' data-multi-block="true"' : ''}><strong>${d.day}</strong><label class="switch-row"><input data-day-toggle="${i}" type="checkbox" name="day-enabled-${i}" ${d.enabled?'checked':''} ${locked?'disabled':''} aria-label="Enable ${d.day}"><span></span></label><div class="hours"><input type="time" data-day-time="${i}" data-part="start" name="day-${i}-start" value="${d.start}" aria-label="${d.day} start time" ${inputsDisabled?'disabled style="opacity:.4"':''}><span>to</span><input type="time" data-day-time="${i}" data-part="end" name="day-${i}-end" value="${d.end}" aria-label="${d.day} end time" ${inputsDisabled?'disabled style="opacity:.4"':''}></div><button type="button" class="remove-hour" data-day-remove="${i}" aria-label="Remove ${d.day} hours" ${removeDisabled?'disabled style="opacity:.35"':''}><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>${warningHtml}</div>`;
  }).join('');
}

/* Hydrates the seven weekday rows from MariaDB via AvailabilityController.php.
   Signed-in providers with zero saved records start with all seven days
   inactive (never presenting demo defaults as persisted database rows). */
async function loadAvailability(options = {}){
  if(!canManageAvailability()) return;
  const silentError = Boolean(options && options.silentError);
  try{
    const { ok, status, data } = await availabilityApi('GET');
    if(!ok || !Array.isArray(data.availability)){
      resetAvailabilityToEmpty();
      unavailabilityPeriods = [];
      unavailabilityLoadError = data.message || 'Could not load your availability.';
      renderAvailability();
      renderUnavailability();
      if(!silentError && status !== 401){
        showToast(data.message || 'Could not load your availability');
      }
      return;
    }
    resetAvailabilityToEmpty();
    const byDow = new Map();
    data.availability.forEach(row => {
      const dow = Number(row.day_of_week);
      if(!Number.isInteger(dow) || dow < 0 || dow > 6) return;
      if(!byDow.has(dow)) byDow.set(dow, []);
      byDow.get(dow).push(row);
    });
    availability.forEach(slot => {
      const rows = byDow.get(slot.dow) || [];
      if(rows.length === 1){
        const row = rows[0];
        slot.id = Number(row.id);
        slot.enabled = Boolean(row.is_active);
        slot.start = normalizeAvailabilityTime(row.start_time, slot.defaultStart);
        slot.end = normalizeAvailabilityTime(row.end_time, slot.defaultEnd);
        slot.multiBlock = false;
        slot.blockCount = 1;
        slot.blocks = [{ id: slot.id, start: slot.start, end: slot.end, enabled: slot.enabled }];
      } else if(rows.length > 1){
        slot.id = null;
        slot.multiBlock = true;
        slot.blockCount = rows.length;
        slot.blocks = rows.map(row => ({
          id: Number(row.id),
          start: normalizeAvailabilityTime(row.start_time, slot.defaultStart),
          end: normalizeAvailabilityTime(row.end_time, slot.defaultEnd),
          enabled: Boolean(row.is_active)
        }));
        slot.enabled = slot.blocks.some(b => b.enabled);
        slot.start = slot.blocks[0].start;
        slot.end = slot.blocks[0].end;
      }
    });
    if(Array.isArray(data.unavailability)){
      unavailabilityPeriods = data.unavailability.map(normalizeUnavailabilityRow);
      unavailabilityLoadError = '';
    }
    renderAvailability();
    renderUnavailability();
  }catch(err){
    resetAvailabilityToEmpty();
    unavailabilityPeriods = [];
    unavailabilityLoadError = 'Could not reach the server to load availability.';
    renderAvailability();
    renderUnavailability();
    if(!silentError){
      showToast('Could not reach the server to load availability');
    }
  }
}

async function saveAvailability(index, prevState){
  const slot = availability[index];
  if(!slot) return;

  /* Guest mode keeps the local demo week without calling backend APIs. */
  if(!canManageAvailability()){
    showToast('Availability updated');
    return;
  }

  if(slot.multiBlock){
    restoreAvailabilitySlot(slot, prevState);
    renderAvailability();
    showToast('This weekday has multiple saved blocks and is protected from single-row edits');
    return;
  }

  if(slot.start >= slot.end){
    restoreAvailabilitySlot(slot, prevState);
    renderAvailability();
    showToast('End time must be after the start time');
    return;
  }

  if(availabilityInFlight.has(slot.dow)){
    restoreAvailabilitySlot(slot, prevState);
    renderAvailability();
    return;
  }

  availabilityInFlight.add(slot.dow);
  renderAvailability();
  let shouldReload = false;
  try{
    const isCreate = slot.id === null;
    const payload = isCreate
      ? {
          action: 'create_availability',
          day_of_week: slot.dow,
          start_time: slot.start,
          end_time: slot.end,
          is_active: Boolean(slot.enabled)
        }
      : {
          action: 'update_availability',
          id: slot.id,
          day_of_week: slot.dow,
          start_time: slot.start,
          end_time: slot.end,
          is_active: Boolean(slot.enabled)
        };

    const { ok, status, data } = await availabilityApi('POST', payload);
    if(!ok){
      restoreAvailabilitySlot(slot, prevState);
      showToast(data.message || 'Could not save your availability');
      if(status === 404 || status === 409){
        shouldReload = true;
      }
    } else {
      const saved = data.availability || null;
      const savedId = saved && saved.id !== undefined ? Number(saved.id) : Number(data.id);
      if(Number.isInteger(savedId) && savedId > 0){
        slot.id = savedId;
      }
      if(saved){
        slot.enabled = Boolean(saved.is_active);
        slot.start = normalizeAvailabilityTime(saved.start_time, slot.start);
        slot.end = normalizeAvailabilityTime(saved.end_time, slot.end);
      }
      slot.multiBlock = false;
      slot.blockCount = slot.id !== null ? 1 : 0;
      slot.blocks = slot.id !== null ? [{ id: slot.id, start: slot.start, end: slot.end, enabled: slot.enabled }] : [];
      showToast(data.message || (isCreate ? 'Availability saved' : 'Availability updated'));
    }
  }catch(err){
    restoreAvailabilitySlot(slot, prevState);
    showToast('Could not reach the server');
  }finally{
    availabilityInFlight.delete(slot.dow);
    renderAvailability();
  }
  if(shouldReload){
    await loadAvailability({ silentError: true });
  }
}

async function deleteAvailabilityDay(index){
  const slot = availability[index];
  if(!slot) return;

  if(!canManageAvailability()){
    if(!slot.enabled) return;
    slot.enabled = false;
    renderAvailability();
    showToast('Availability removed');
    return;
  }

  if(slot.multiBlock){
    showToast('This weekday has multiple saved blocks and is protected from single-row edits');
    return;
  }

  if(slot.id === null) return;
  if(availabilityInFlight.has(slot.dow)) return;

  const prevState = snapshotAvailabilitySlot(slot);
  availabilityInFlight.add(slot.dow);
  renderAvailability();
  let shouldReload = false;
  try{
    const { ok, status, data } = await availabilityApi('POST', {
      action: 'delete_availability',
      id: slot.id
    });
    if(!ok){
      restoreAvailabilitySlot(slot, prevState);
      showToast(data.message || 'Could not delete availability schedule');
      if(status === 404 || status === 409){
        shouldReload = true;
      }
    } else {
      slot.id = null;
      slot.enabled = false;
      slot.start = slot.defaultStart;
      slot.end = slot.defaultEnd;
      slot.multiBlock = false;
      slot.blockCount = 0;
      slot.blocks = [];
      showToast(data.message || 'Availability schedule deleted');
    }
  }catch(err){
    restoreAvailabilitySlot(slot, prevState);
    showToast('Could not reach the server');
  }finally{
    availabilityInFlight.delete(slot.dow);
    renderAvailability();
  }
  if(shouldReload){
    await loadAvailability({ silentError: true });
  }
}

document.querySelector('#availability-days').addEventListener('change',e=>{
  const toggle=e.target.closest('[data-day-toggle]');
  if(toggle){
    const idx=Number(toggle.dataset.dayToggle);
    const day=availability[idx];
    if(!day)return;
    if(day.multiBlock){
      renderAvailability();
      showToast('This weekday has multiple saved blocks and is protected from single-row edits');
      return;
    }
    if(availabilityInFlight.has(day.dow)){
      renderAvailability();
      return;
    }
    const prevState=snapshotAvailabilitySlot(day);
    day.enabled=toggle.checked;
    renderAvailability();
    saveAvailability(idx,prevState);
    return;
  }
  const time=e.target.closest('[data-day-time]');
  if(!time)return;
  const idx=Number(time.dataset.dayTime);
  const day=availability[idx];
  if(!day||!time.value)return;
  if(day.multiBlock){
    renderAvailability();
    showToast('This weekday has multiple saved blocks and is protected from single-row edits');
    return;
  }
  if(availabilityInFlight.has(day.dow)){
    renderAvailability();
    return;
  }
  const part=time.dataset.part==='end'?'end':'start';
  const prevState=snapshotAvailabilitySlot(day);
  day[part]=time.value;
  if(day.start>=day.end){
    // reject it the way the slot form does, and put the old hours back
    restoreAvailabilitySlot(day,prevState);
    showToast('End time must be after the start time');
    renderAvailability();
    return;
  }
  saveAvailability(idx,prevState);
});

document.querySelector('#availability-days').addEventListener('click',e=>{
  const removeBtn=e.target.closest('[data-day-remove]');
  if(!removeBtn||removeBtn.disabled)return;
  deleteAvailabilityDay(Number(removeBtn.dataset.dayRemove));
});

/* ============================================================
   UNAVAILABILITY PERSISTENCE — Provider time-off exceptions
   managed through controllers/AvailabilityController.php.
   ============================================================ */
let unavailabilityPeriods = [];
let unavailabilityCreating = false;
const unavailabilityDeleting = new Set();
let unavailabilityLoadError = '';

function normalizeUnavailabilityRow(row){
  return {
    id: Number(row.id),
    providerId: Number(row.provider_id || 0),
    start: String(row.start_datetime || ''),
    end: String(row.end_datetime || ''),
    reason: row.reason === null || row.reason === undefined ? '' : String(row.reason)
  };
}

function formatUnavailabilityDatetime(value){
  if(typeof value !== 'string') return '';
  const trimmed = value.trim().replace('T', ' ');
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed) ? trimmed.slice(0, 16) : trimmed;
}

function parseUnavailabilityInput(raw){
  if(typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if(!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const dt = new Date(year, month - 1, day, hour, minute, second, 0);
  if(
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day ||
    dt.getHours() !== hour ||
    dt.getMinutes() !== minute
  ){
    return null;
  }
  return {
    api: `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}`,
    ms: dt.getTime()
  };
}

function renderUnavailability(){
  const list = document.querySelector('#unavailability-list');
  const statusEl = document.querySelector('#unavail-status');
  if(!list) return;

  if(statusEl){
    if(unavailabilityLoadError && canManageAvailability()){
      statusEl.textContent = unavailabilityLoadError;
      statusEl.hidden = false;
    } else {
      statusEl.textContent = '';
      statusEl.hidden = true;
    }
  }

  if(!canManageAvailability()){
    list.innerHTML = '<p class="field-hint">Sign in as a service provider to manage unavailable periods.</p>';
    return;
  }

  if(!unavailabilityPeriods.length){
    list.innerHTML = '<p class="field-hint">No unavailable periods scheduled.</p>';
    return;
  }

  list.innerHTML = unavailabilityPeriods.map(p => {
    const busy = unavailabilityDeleting.has(p.id);
    const range = `${formatUnavailabilityDatetime(p.start)} to ${formatUnavailabilityDatetime(p.end)}`;
    const reasonHtml = p.reason
      ? `<small class="field-hint" style="margin-top:2px">${escapeHTML(p.reason)}</small>`
      : '<small class="field-hint" style="margin-top:2px">No reason provided</small>';
    return `<div data-unavailability-id="${p.id}" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid var(--rule)"><div><strong style="font-size:.82rem">${escapeHTML(range)}</strong>${reasonHtml}</div><button type="button" class="remove-hour" data-unavail-delete="${p.id}" aria-label="Delete unavailable period ${escapeHTML(range)}" ${busy ? 'disabled style="opacity:.35"' : ''}><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>`;
  }).join('');
}

async function loadUnavailability(options = {}){
  if(!canManageAvailability()) return;
  const silentError = Boolean(options && options.silentError);
  try{
    const { ok, status, data } = await availabilityApi('GET', null, '?type=unavailability');
    if(!ok || !Array.isArray(data.unavailability)){
      unavailabilityLoadError = data.message || 'Could not load unavailable periods.';
      renderUnavailability();
      if(!silentError && status !== 401){
        showToast(data.message || 'Could not load unavailable periods');
      }
      return;
    }
    unavailabilityPeriods = data.unavailability.map(normalizeUnavailabilityRow);
    unavailabilityLoadError = '';
    renderUnavailability();
  }catch(err){
    unavailabilityLoadError = 'Could not reach the server to load unavailable periods.';
    renderUnavailability();
    if(!silentError){
      showToast('Could not reach the server to load unavailable periods');
    }
  }
}

const unavailForm = document.querySelector('#unavailability-form');
if(unavailForm){
  unavailForm.addEventListener('submit', async e => {
    e.preventDefault();
    if(!canManageAvailability()){
      showToast('Sign in as a service provider to save unavailable periods');
      return;
    }
    if(unavailabilityCreating) return;

    const startInput = document.querySelector('#unavail-start');
    const endInput = document.querySelector('#unavail-end');
    const reasonInput = document.querySelector('#unavail-reason');
    const submitBtn = document.querySelector('#unavail-submit');

    const startParsed = parseUnavailabilityInput(startInput ? startInput.value : '');
    const endParsed = parseUnavailabilityInput(endInput ? endInput.value : '');
    const reason = reasonInput ? reasonInput.value.trim() : '';

    if(!startParsed || !endParsed){
      showToast('Enter valid start and end dates and times');
      return;
    }
    if(startParsed.ms >= endParsed.ms){
      showToast('End date and time must be after the start date and time');
      return;
    }
    if(endParsed.ms <= Date.now()){
      showToast('Unavailability end date and time must be in the future');
      return;
    }
    if(reason.length > 255){
      showToast('Reason must be 255 characters or fewer');
      return;
    }

    unavailabilityCreating = true;
    if(submitBtn) submitBtn.disabled = true;
    let shouldReload = false;
    try{
      const { ok, status, data } = await availabilityApi('POST', {
        action: 'create_unavailability',
        start_datetime: startParsed.api,
        end_datetime: endParsed.api,
        reason: reason || null
      });
      if(!ok){
        showToast(data.message || 'Could not save unavailable period');
        if(status === 404 || status === 409){
          shouldReload = true;
        }
      } else {
        unavailForm.reset();
        showToast(data.message || 'Unavailability period created successfully.');
        shouldReload = true;
      }
    }catch(err){
      showToast('Could not reach the server');
    }finally{
      unavailabilityCreating = false;
      if(submitBtn) submitBtn.disabled = false;
    }
    if(shouldReload){
      await loadUnavailability({ silentError: true });
    }
  });
}

const unavailListEl = document.querySelector('#unavailability-list');
if(unavailListEl){
  unavailListEl.addEventListener('click', async e => {
    const btn = e.target.closest('[data-unavail-delete]');
    if(!btn || btn.disabled) return;
    if(!canManageAvailability()) return;

    const id = Number(btn.dataset.unavailDelete);
    if(!Number.isInteger(id) || id < 1) return;
    if(unavailabilityDeleting.has(id)) return;

    const period = unavailabilityPeriods.find(p => p.id === id);
    const rangeLabel = period
      ? `${formatUnavailabilityDatetime(period.start)} to ${formatUnavailabilityDatetime(period.end)}`
      : `#${id}`;
    const reasonSuffix = period && period.reason ? ` (${period.reason})` : '';
    const confirmed = await holdToConfirm({
      title: 'Delete unavailable period?',
      message: `Remove ${escapeHTML(rangeLabel)}${escapeHTML(reasonSuffix)} from your blocked times?`,
      confirmLabel: 'Hold to delete'
    });
    if(!confirmed) return;
    if(unavailabilityDeleting.has(id)) return;

    unavailabilityDeleting.add(id);
    renderUnavailability();
    let shouldReload = false;
    try{
      const { ok, status, data } = await availabilityApi('POST', {
        action: 'delete_unavailability',
        id
      });
      if(!ok){
        showToast(data.message || 'Could not delete unavailable period');
        if(status === 404 || status === 409){
          shouldReload = true;
        }
      } else {
        showToast(data.message || 'Unavailability period deleted successfully.');
        shouldReload = true;
      }
    }catch(err){
      showToast('Could not reach the server');
    }finally{
      unavailabilityDeleting.delete(id);
      renderUnavailability();
    }
    if(shouldReload){
      await loadUnavailability({ silentError: true });
    }
  });
}
/* The public booking link is this account's own handle — never a placeholder
   name left over from an earlier draft. */
function bookingHandle(){
  return (AUTH.user&&AUTH.user.username)||(AUTH.profile&&AUTH.profile.username)||'';
}
function bookingUrl(){
  const who=bookingHandle();
  return who?`https://planify.ma/${encodeURIComponent(who)}`:'https://planify.ma/';
}

/* share card + month stats, all read from appointments this account really has */
function renderShareCard(){
  const link=document.querySelector('#share-link-text');
  const who=bookingHandle();
  if(link)link.textContent=who?`planify.ma/${who}`:'Sign in to get your link';
  const month=TODAY.slice(0,7);
  const mine=MY_APPOINTMENTS.filter(a=>String(a.date||'').slice(0,7)===month&&a.status!=='cancelled');
  const confirmed=mine.filter(a=>a.status==='confirmed').length;
  const set=(sel,v)=>{const el=document.querySelector(sel);if(el)el.textContent=v;};
  set('#stat-bookings',mine.length);
  set('#stat-hours',`${mine.length}h`);   // one appointment = one hour slot
  set('#stat-confirmed',confirmed);
}

document.querySelector('#copy-link').addEventListener('click',async()=>{
  const who=bookingHandle();
  if(!who){showToast('Sign in to get your booking link');return;}
  try{await navigator.clipboard.writeText(bookingUrl());}catch{}
  showToast('Booking link copied');
});

// ---- Settings: tab switching ----
document.querySelector('.settings-nav').addEventListener('click',e=>{
  const tab=e.target.closest('[data-settings-tab]');
  if(!tab)return;
  document.querySelectorAll('.settings-nav button').forEach(b=>b.classList.toggle('active',b===tab));
  document.querySelectorAll('[data-settings-panel]').forEach(panel=>{
    panel.hidden=panel.dataset.settingsPanel!==tab.dataset.settingsTab;
  });
  if(tab.dataset.settingsTab==='notifications')loadEmailPrefs();
});

// ---- Settings: profile form ----
const settingsForm=document.querySelector('#settings-form');
const profileUniversity=settingsForm.elements.namedItem('university');
const profileEmail=settingsForm.elements.namedItem('email');
const profileEmailHint=document.querySelector('#profile-email-hint');
/* the University select is fed from the shared university list — no
   preselection: nobody has a university until they (or the row) say so */
if(profileUniversity&&window.planifyUniversityOptions){
  profileUniversity.innerHTML=window.planifyUniversityOptions('');
}
/* The account type drives the e-mail rules: a university account is locked
   to its own domain (and cannot edit the address at all), while a normal
   account carries no university format whatsoever. The rules only apply
   once the account actually carries a university — a sign-up that never
   picked one stays a plain account. AUTH is declared just below, so the
   accessor must survive being called before it exists. */
function profileIsUniversity(){
  try{return !!(AUTH.profile&&AUTH.profile.registration_type==='university'&&AUTH.profile.university);}
  catch(err){return false;}
}
function syncProfileEmail(){
  const uni=profileIsUniversity();
  const id=uni&&profileUniversity?profileUniversity.value:'';
  const info=uni&&window.planifyUniversityHint?window.planifyUniversityHint(id):{placeholder:'you@example.com',hint:'Any valid e-mail address.'};
  if(profileEmail){
    profileEmail.placeholder=info.placeholder;
    profileEmail.setCustomValidity('');
    const label=profileEmail.closest('label');
    if(label&&label.firstChild)label.firstChild.nodeValue=uni?'University email':'Email address';
  }
  if(profileEmailHint)profileEmailHint.textContent=info.hint;
  /* a university selection is fixed at registration — say so under the label */
  const uniLabel=profileUniversity?profileUniversity.closest('label'):null;
  if(uniLabel){
    let hint=uniLabel.querySelector('.field-hint');
    if(uni&&!hint){
      hint=document.createElement('small');
      hint.className='field-hint';
      hint.textContent='Fixed when you registered — it cannot be changed here.';
      uniLabel.appendChild(hint);
    }else if(!uni&&hint){hint.remove();}
  }
}
function validateProfileEmail(){
  if(!profileEmail||!window.planifyEmailError)return;
  /* normal accounts skip the university format entirely */
  profileEmail.setCustomValidity(profileIsUniversity()?window.planifyEmailError(profileUniversity?profileUniversity.value:'',profileEmail.value):'');
}
if(profileUniversity)profileUniversity.addEventListener('change',()=>{syncProfileEmail();validateProfileEmail();});
if(profileEmail)profileEmail.addEventListener('input',()=>{if(profileIsUniversity())validateProfileEmail();else if(profileEmail)profileEmail.setCustomValidity('');});
syncProfileEmail();
/* ===== Account: session state, profile API, three-dots menu ===== */
const AUTH={authenticated:false,user:null,profile:null,role:null,roleKey:'guest',permissions:{}};

/* ---- timezone list: labels carry the live GMT offset for right now ---- */
const TIMEZONES=['Africa/Casablanca','Africa/Algiers','Africa/Tunis','Africa/Cairo','Africa/Lagos','Africa/Nairobi','Africa/Johannesburg','Europe/London','Europe/Lisbon','Europe/Dublin','Europe/Paris','Europe/Brussels','Europe/Madrid','Europe/Berlin','Europe/Zurich','Europe/Rome','Europe/Amsterdam','Europe/Vienna','Europe/Stockholm','Europe/Warsaw','Europe/Prague','Europe/Athens','Europe/Istanbul','Europe/Kyiv','Europe/Moscow','America/Toronto','America/New_York','America/Chicago','America/Denver','America/Los_Angeles','America/Mexico_City','America/Sao_Paulo','Asia/Dubai','Asia/Karachi','Asia/Kolkata','Asia/Dhaka','Asia/Bangkok','Asia/Jakarta','Asia/Singapore','Asia/Shanghai','Asia/Hong_Kong','Asia/Seoul','Asia/Tokyo','Australia/Sydney','Australia/Perth','Pacific/Auckland','UTC'];
function tzLabel(tz){
  try{
    const part=new Intl.DateTimeFormat('en-GB',{timeZone:tz,timeZoneName:'shortOffset'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName');
    return `${tz} (${part?part.value:tz})`;
  }catch(e){return tz}
}
function buildTimezones(selected){
  const select=document.querySelector('#profile-timezone');
  if(!select)return;
  const keep=selected||select.value||'Africa/Casablanca';
  select.innerHTML=TIMEZONES.map(tz=>`<option value="${tz}"${tz===keep?' selected':''}>${tzLabel(tz)}</option>`).join('');
}
buildTimezones('Africa/Casablanca');

/* ---- full-name preview (first + last combined) + bio counter ---- */
const fullNamePreview=document.querySelector('#full-name-preview');
const bioField=settingsForm.elements.namedItem('bio');
const bioCount=document.querySelector('#bio-count');
function syncFullName(){
  const first=(settingsForm.elements.namedItem('first_name').value||'').trim();
  const last=(settingsForm.elements.namedItem('last_name').value||'').trim();
  if(fullNamePreview)fullNamePreview.textContent=[first,last].filter(Boolean).join(' ')||'—';
}
function syncBioCount(){if(bioCount&&bioField)bioCount.textContent=bioField.value.length;}
settingsForm.addEventListener('input',e=>{
  if(e.target.name==='first_name'||e.target.name==='last_name')syncFullName();
  if(e.target===bioField)syncBioCount();
});
syncFullName();
syncBioCount();

function snapshotForm(){return new FormData(settingsForm)}
let settingsInitial=snapshotForm();
let settingsInitialBanner=document.querySelector('#banner-choices .banner-swatch.active')?.dataset.banner||'aurora';

/* the settings form posts as multipart form data — the shape the profile controller reads */
function profileFormData(){
  const fd=new FormData(settingsForm);
  const activeBanner=document.querySelector('#banner-choices .banner-swatch.active');
  fd.set('banner_style',activeBanner?activeBanner.dataset.banner:'aurora');
  // A locked select means the role is earned or creator-managed — never re-post it.
  const roleField=settingsForm.elements.namedItem('role');
  if(roleField&&roleField.disabled)fd.delete('role');
  return fd;
}
let currentAvatarUrl='';   // the photo currently on the profile, for Resize
function setAvatarImage(dataUrl){
  const avatar=document.querySelector('#profile-avatar');
  const sideAvatar=document.querySelector('#sidebar-avatar')||document.querySelector('.user-mini .avatar');
  const safeUrl=typeof dataUrl==='string'&&/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)?dataUrl:'';
  currentAvatarUrl=safeUrl;
  const applyTo=(el,fallbackName)=>{
    if(!el)return;
    if(safeUrl){
      el.style.backgroundImage=`url("${safeUrl}")`;
      el.textContent='';
      el.classList.add('has-photo');
    }else{
      el.style.backgroundImage='';
      el.classList.remove('has-photo');
      const trimmed=String(fallbackName||'P').trim();
      el.textContent=(trimmed[0]||'P').toUpperCase();
    }
  };
  const formFirst=settingsForm&&settingsForm.elements.namedItem('first_name')
    ? settingsForm.elements.namedItem('first_name').value
    : '';
  const identityName=(AUTH.authenticated&&AUTH.user&&(AUTH.user.first_name||AUTH.user.username))||formFirst||'P';
  applyTo(avatar,formFirst||identityName);
  applyTo(sideAvatar,identityName);
  syncPhotoChoices();
}
/* Resize and Delete only mean something once there is a photo to act on */
function syncPhotoChoices(){
  const resize=document.querySelector('#resize-photo');
  const del=document.querySelector('#delete-photo');
  const has=Boolean(currentAvatarUrl);
  if(resize)resize.hidden=!has;
  if(del)del.hidden=!has;
}
function applyProfileToForm(p){
  if(!p)return;
  const set=(n,v)=>{const f=settingsForm.elements.namedItem(n);if(f)f.value=(v==null?'':v);};
  set('first_name',p.first_name);
  set('last_name',p.last_name);
  set('email',p.email);
  if(typeof window.planifyApplyUniversityProfileLocks==='function'){
    window.planifyApplyUniversityProfileLocks(settingsForm,p);
  }else{
    const savedUni=p.university||'';
    const frozen=p.registration_type==='university'&&!!savedUni;
    if(profileEmail)profileEmail.readOnly=frozen;
    if(profileUniversity){
      if(savedUni&&!Array.from(profileUniversity.options).some(o=>o.value===savedUni)){
        const opt=document.createElement('option');
        opt.value=savedUni;opt.textContent=savedUni;
        profileUniversity.appendChild(opt);
      }
      profileUniversity.value=savedUni;
      profileUniversity.disabled=frozen;
    }
  }
  set('role',p.role||'');
  buildTimezones(p.timezone||'Africa/Casablanca');
  applyBannerStyle(p.banner_style||'aurora');
  const bannerUid=p.id||(AUTH.user&&AUTH.user.id);
  const customBanner=p.banner_path&&bannerUid?`banner.php?u=${encodeURIComponent(String(bannerUid))}&v=${encodeURIComponent(String(p.banner_path))}`:null;
  applyCustomBanner(customBanner, Boolean(p.banner_animated));
  applyBannerImage(customBanner?null:(p.banner||null));
  syncRoleUI();
  set('bio',p.bio||'');
  set('pronouns',p.pronouns||'');
  set('company',p.company||'');
  set('location',p.location||'');
  set('url',p.url||'');
  set('public_email',p.public_email||'');
  set('social_x',p.social_x||'');
  set('social_linkedin',p.social_linkedin||'');
  set('social_github',p.social_github||'');
  set('username',p.username||'');
  setAvatarImage(p.avatar||null);
  syncProfileEmail();
  syncFullName();
  syncBioCount();
  settingsInitial=snapshotForm();
}

/* ---- save / discard (MySQL through controllers/UserController.php) ---- */
/* DynamicButton (lab) — the label crossfades while the button re-measures
   its width, so Saving… → Saved ✓ never makes the row jump. */
function setButtonLabel(btn,label,revertMs){
  if(!btn)return;
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!btn.dataset.label)btn.dataset.label=btn.textContent;
  const original=btn.dataset.label;
  if(btn._revert){clearTimeout(btn._revert);btn._revert=0}
  const settle=()=>{if(revertMs)btn._revert=setTimeout(()=>setButtonLabel(btn,original),revertMs)};
  if(reduce){btn.textContent=label;btn.style.width='';btn.style.opacity='';settle();return}
  const w0=btn.offsetWidth;
  btn.style.transition='none';
  btn.style.width=w0+'px';
  btn.style.opacity='0';
  requestAnimationFrame(()=>{
    btn.style.transition='opacity .14s ease,width .3s cubic-bezier(.2,.8,.25,1)';
    btn.style.width='auto';
    btn.textContent=label;
    const w1=btn.offsetWidth;
    btn.style.width=w0+'px';
    void btn.offsetWidth;
    btn.style.opacity='1';
    btn.style.width=w1+'px';
    setTimeout(()=>{btn.style.transition='';btn.style.width='';btn.style.opacity=''},340);
    settle();
  });
}
let savingProfile=false;
settingsForm.addEventListener('submit',async e=>{
  e.preventDefault();
  validateProfileEmail();
  if(!settingsForm.checkValidity()){settingsForm.reportValidity();return;}
  if(!AUTH.authenticated){showToast('Sign in to save your profile changes');return;}
  if(savingProfile)return;
  savingProfile=true;
  const saveBtn=settingsForm.querySelector('.form-actions .primary-button');
  setButtonLabel(saveBtn,'Saving…');
  try{
    const res=await fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:profileFormData()});
    const data=await res.json().catch(()=>({}));
    if(res.status===401){AUTH.authenticated=false;document.documentElement.dataset.auth='guest';syncUserMenu();setButtonLabel(saveBtn,'Sign in again',1800);showToast('Your session expired — sign in again');return;}
    if(!res.ok){setButtonLabel(saveBtn,'Not saved',1800);showToast(data.message||'Could not save your profile');return;}
    if(data.user){
      AUTH.profile=data.user;
      if(data.user.role){
        const nextPerms=rolePermissionsClient(data.user.role);
        if(nextPerms.roleKey!=='guest'){
          AUTH.role=data.user.role;
          AUTH.roleKey=nextPerms.roleKey;
          AUTH.permissions=nextPerms;
          document.documentElement.dataset.role=AUTH.roleKey;
        }
      }
      if(AUTH.user){AUTH.user.first_name=data.user.first_name;AUTH.user.username=data.user.username;applyUserIdentity();}
      applyProfileToForm(data.user);
    }else{
      settingsInitial=snapshotForm();
    }
    setButtonLabel(saveBtn,'Saved ✓',1700);
    showToast('Profile changes saved');
  }catch(err){
    setButtonLabel(saveBtn,'Not saved',1800);
    showToast('Could not reach the server — changes not saved');
  }finally{
    savingProfile=false;
  }
});
document.querySelector('#settings-cancel').addEventListener('click',()=>{
  settingsForm.querySelectorAll(':invalid').forEach(f=>f.setCustomValidity(''));
  if(AUTH.profile){
    applyProfileToForm(AUTH.profile);
    showToast('Changes discarded');
    return;
  }
  if(AUTH.authenticated){
    showToast('Profile could not be loaded — please refresh');
    return;
  }
  for(const [key,value] of settingsInitial){
    const field=settingsForm.elements.namedItem(key);
    if(field)field.value=value;
  }
  applyBannerStyle(settingsInitialBanner);
  setAvatarImage(null);
  syncProfileEmail();
  syncFullName();
  syncBioCount();
  showToast('Changes discarded');
});

/* ---- profile photo: pick → position it in the modal → bake to a square ---- */
const photoInput=document.querySelector('#photo-input');
const photoStage=document.querySelector('#photo-stage');
const photoZoom=document.querySelector('#photo-zoom');
let photoImage=null;
let photoPos={x:.5,y:.5};
function stageMetrics(){
  const natW=photoImage.naturalWidth,natH=photoImage.naturalHeight;
  const zoom=(Number(photoZoom.value)||100)/100;
  const bw=Math.max(1,natW/natH)*100*zoom;
  const bh=Math.max(1,natH/natW)*100*zoom;
  return {bw,bh,zoom};
}
function applyStagePreview(){
  if(!photoImage||!photoStage)return;
  const {bw,bh}=stageMetrics();
  photoStage.style.backgroundImage=`url(${photoImage.src})`;
  photoStage.style.backgroundSize=`${bw}% ${bh}%`;
  photoStage.style.backgroundPosition=`${photoPos.x*100}% ${photoPos.y*100}%`;
}
function bakeAvatar(){
  const S=256;
  const canvas=document.createElement('canvas');
  canvas.width=S;canvas.height=S;
  const ctx=canvas.getContext('2d');
  const {zoom}=stageMetrics();
  const scale=Math.max(S/photoImage.naturalWidth,S/photoImage.naturalHeight)*zoom;
  const w=photoImage.naturalWidth*scale,h=photoImage.naturalHeight*scale;
  ctx.drawImage(photoImage,(S-w)*photoPos.x,(S-h)*photoPos.y,w,h);
  return canvas.toDataURL('image/jpeg',.86);
}
document.querySelector('#change-photo').addEventListener('click',()=>photoInput.click());

/* Resize re-opens the same positioning stage on the photo already in use,
   so a crop can be corrected without hunting down the original file. */
document.querySelector('#resize-photo')?.addEventListener('click',()=>{
  if(!currentAvatarUrl)return;
  const img=new Image();
  img.onload=()=>{
    photoImage=img;
    photoPos={x:.5,y:.5};
    photoZoom.value='100';
    applyStagePreview();
    openModal('#photo-modal');
  };
  img.onerror=()=>showToast('That photo could not be loaded');
  img.src=currentAvatarUrl;
});

/* Delete drops back to the initial and clears the stored image — an empty
   avatar field is what UserController reads as "no photo". */
document.querySelector('#delete-photo')?.addEventListener('click',async()=>{
  setAvatarImage(null);
  if(!AUTH.authenticated){showToast('Photo removed');return;}
  try{
    const fd=new FormData();
    fd.append('avatar','');
    const res=await fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:fd});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){showToast(data.message||'Photo could not be removed');return;}
    if(data.user)AUTH.profile=data.user;
    showToast('Photo removed');
  }catch(err){
    showToast('Photo cleared — could not reach the server');
  }
});
photoInput.addEventListener('change',()=>{
  const file=photoInput.files[0];
  if(!file)return;
  if(!/image\/(png|jpe?g)/.test(file.type)){showToast('Please choose a JPG or PNG image');photoInput.value='';return;}
  if(file.size>2*1024*1024){showToast('Image must be 2 MB or less');photoInput.value='';return;}
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      photoImage=img;
      photoPos={x:.5,y:.5};
      photoZoom.value='100';
      applyStagePreview();
      openModal('#photo-modal');
    };
    img.onerror=()=>showToast('That image could not be read');
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
});
let photoDrag=null;
photoStage.addEventListener('pointerdown',e=>{
  if(!photoImage)return;
  photoStage.setPointerCapture(e.pointerId);
  photoDrag={x:e.clientX,y:e.clientY,px:photoPos.x,py:photoPos.y};
});
photoStage.addEventListener('pointermove',e=>{
  if(!photoDrag||!photoImage)return;
  const r=photoStage.getBoundingClientRect();
  const {bw,bh}=stageMetrics();
  const slackX=(bw/100)*r.width-r.width;
  const slackY=(bh/100)*r.height-r.height;
  const clamp=v=>Math.max(0,Math.min(1,v));
  if(slackX>1)photoPos.x=clamp(photoDrag.px-(e.clientX-photoDrag.x)/slackX);
  if(slackY>1)photoPos.y=clamp(photoDrag.py-(e.clientY-photoDrag.y)/slackY);
  applyStagePreview();
});
['pointerup','pointercancel'].forEach(ev=>photoStage.addEventListener(ev,()=>{photoDrag=null}));
photoZoom.addEventListener('input',applyStagePreview);
document.querySelector('#photo-apply').addEventListener('click',async()=>{
  if(!photoImage){closeModals();return;}
  let baked;
  try{baked=bakeAvatar();}catch(err){showToast('Could not crop that image');return;}
  setAvatarImage(baked);
  closeModals();
  photoInput.value='';
  if(!AUTH.authenticated){showToast('Profile photo updated');return;}
  try{
    const avatarForm=new FormData();
    avatarForm.append('avatar',baked);
    const res=await fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:avatarForm});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){showToast(data.message||'Photo could not be saved');return;}
    if(data.user)AUTH.profile=data.user;
    showToast('Profile photo updated');
  }catch(err){
    showToast('Photo set — could not reach the server');
  }
});

/* ---- sidebar three-dots menu: Profile & Settings + Sign in / Log out ---- */
const userMenu=document.querySelector('#user-menu');
const userMenuBtn=document.querySelector('#user-menu-button');
function syncUserMenu(){
  const label=document.querySelector('#user-menu-auth-label');
  const use=document.querySelector('#user-menu-auth-use');
  if(label)label.textContent=AUTH.authenticated?'Log out':'Log in';
  if(use)use.setAttribute('href',AUTH.authenticated?'#i-logout':'#i-arrow-r');
  const logoutLink=document.querySelector('#logout-button');
  if(logoutLink)logoutLink.hidden=!AUTH.authenticated;
  document.querySelectorAll('.nav-guest').forEach(el=>{el.hidden=AUTH.authenticated;});
}
syncUserMenu();
if(userMenuBtn){
  userMenuBtn.addEventListener('click',e=>{
    e.stopPropagation();
    userMenu.hidden=!userMenu.hidden;
    userMenuBtn.setAttribute('aria-expanded',String(!userMenu.hidden));
  });
  document.addEventListener('click',e=>{
    if(!userMenu.hidden&&!e.target.closest('.user-mini')){
      userMenu.hidden=true;
      userMenuBtn.setAttribute('aria-expanded','false');
    }
  });
  userMenu.querySelectorAll('[data-user-action]').forEach(btn=>{
    btn.addEventListener('click',()=>{
      userMenu.hidden=true;
      userMenuBtn.setAttribute('aria-expanded','false');
      if(btn.dataset.userAction==='settings'){location.hash='settings';}
      else if(btn.dataset.userAction==='signup'){location.href='register.php';}
      else if(AUTH.authenticated){submitLogout();}
      else{location.href='login.php';}
    });
  });
}
const sidebarLogoutBtn=document.querySelector('#logout-button');
if(sidebarLogoutBtn){
  sidebarLogoutBtn.addEventListener('click',e=>{
    if(AUTH.authenticated){
      e.preventDefault();
      submitLogout();
    }
  });
}

/* ---- role-selection popup: asked once, right after signing in ---- */
function maybeRolePopup(){
  if(!AUTH.authenticated)return;
  if(AUTH.profile&&AUTH.profile.role)return;
  if(document.body.classList.contains('intro-active'))return;
  openModal('#role-modal');
}
document.querySelectorAll('#role-choices .role-choice').forEach(btn=>{
  btn.addEventListener('click',async()=>{
    const role=btn.dataset.role;
    document.querySelectorAll('#role-choices .role-choice').forEach(b=>b.classList.toggle('active',b===btn));
    try{
      const roleForm=new FormData();
      roleForm.append('role',role);
      const res=await fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:roleForm});
      const data=await res.json().catch(()=>({}));
      if(!res.ok){showToast(data.message||'Could not save your role');return;}
      const profile=data.user||{};
      AUTH.profile=profile;
      AUTH.role=profile.role;
      AUTH.roleKey=rolePermissionsClient(profile.role).roleKey;
      AUTH.permissions=rolePermissionsClient(profile.role);
      document.documentElement.dataset.role=AUTH.roleKey;
      const roleSelect=settingsForm.elements.namedItem('role');
      if(roleSelect)roleSelect.value=role;
      closeModals();
      syncRoleUI();
      syncUserMenu();
      showToast(`Role set to ${role}`);
    }catch(err){
      showToast('Could not reach the server');
    }
  });
});

function applyUserIdentity(){
  if(!AUTH.authenticated||!AUTH.user)return;
  const name=AUTH.user.first_name||AUTH.user.username||'Planifier';
  DISPLAY_NAME=name;
  renderGreeting();
  const sideName=document.querySelector('.user-mini strong');
  if(sideName)sideName.textContent=name;
  const sideSmall=document.querySelector('.user-mini small');
  if(sideSmall&&AUTH.user.username)sideSmall.textContent=`@${AUTH.user.username}`;
  const sideAvatar=document.querySelector('#sidebar-avatar')||document.querySelector('.user-mini .avatar');
  if(sideAvatar&&!currentAvatarUrl)sideAvatar.textContent=(name[0]||'P').toUpperCase();
}
window.__planifyProfileManaged=true;
function clearDemoProfileFields(){
  ['first_name','last_name','username','email','university','bio','pronouns','company','location','url','public_email','social_x','social_linkedin','social_github'].forEach(n=>{
    const f=settingsForm.elements.namedItem(n);
    if(f)f.value='';
  });
  setAvatarImage(null);
  syncFullName();
  syncBioCount();
}
async function loadProfile(){
  try{
    const res=await fetch('../controllers/UserController.php',{credentials:'same-origin'});
    if(res.status===401)return;
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success||!data.user){
      console.error('Profile loading failed:',data.message||res.status);
      clearDemoProfileFields();
      showToast(data.message||'Could not load your profile. Please refresh.');
      return;
    }
    AUTH.profile=data.user;
    applyProfileToForm(data.user);
    maybeRolePopup();
  }catch(err){
    console.error('Error loading profile:',err);
    clearDemoProfileFields();
    showToast('Could not load your profile. Please refresh.');
  }
}
/* Session management: one session check drives auth, role gating and data loading */
checkSessionStatus().then(state=>{
  if(state&&state.authenticated&&state.user){
    AUTH.authenticated=true;
    AUTH.user=state.user;
    AUTH.role=state.role||null;
    AUTH.roleKey=state.roleKey||'guest';
    AUTH.permissions=state.permissions||{};
    document.documentElement.dataset.auth='user';
    document.documentElement.dataset.role=AUTH.roleKey;
    applyUserIdentity();
    syncUserMenu();
    syncRoleUI();
    /* Boot data loads run through a small serial queue instead of all at
       once. They used to fire ~12 requests in the same tick, which on a
       single-threaded PHP dev server meant every one of them queued
       behind the others (~1.3 s each) and the first paint fought the
       queue for CPU. One at a time, the board's data still lands first
       and the rest trickle in warm (~40 ms each) without stampeding. */
    const bootQueue=[];
    let bootRunning=false;
    const runNextBoot=()=>{
      const job=bootQueue.shift();
      if(!job){bootRunning=false;return;}
      bootRunning=true;
      Promise.resolve().then(job).catch(()=>{/* a failed side-load must not stop the queue */}).then(runNextBoot);
    };
    const enqueueBoot=fn=>{bootQueue.push(fn);if(!bootRunning)runNextBoot();};
    enqueueBoot(()=>loadTasksFromDatabase().catch(error => {
      console.error('Task loading failed:', error);
      showToast('Could not load your tasks. Please refresh.');
    }).then(()=>loadGroups()).then(()=>syncBadges(true)));
    enqueueBoot(()=>loadProfile());
    enqueueBoot(()=>loadBookings());
    enqueueBoot(()=>loadOffers());
    enqueueBoot(()=>loadConversations());
    enqueueBoot(()=>loadAvailability());
    enqueueBoot(()=>loadBannerCapabilities());
    enqueueBoot(()=>loadOAuthLinks());
    enqueueBoot(()=>renderShareCard()); // the share card carries this account's own handle
    if(AUTH.permissions&&AUTH.permissions.moderate)enqueueBoot(()=>loadModeration());
  }else{
    document.documentElement.dataset.auth='guest';
    document.documentElement.dataset.role='guest';
    const oauthPanel=document.querySelector('#oauth-links-panel');
    if(oauthPanel)oauthPanel.hidden=true;
    syncUserMenu();
    syncRoleUI();
    loadOffers();
    loadGroups(); // hides the shared bar and the task modal's list select
  }
  /* data-auth starts as "guest" in the markup, so data-session is what tells
     other scripts the session check has actually settled */
  /* the creator dashboard is creators-only — anyone else falls back; a
     creator who deep-linked gets their traffic fetched now that the
     session (and therefore the role) is known */
  if(location.hash==='#creator'){
    if(document.documentElement.dataset.role!=='creator'){
      location.hash='#dashboard';
    }else{
      loadTraffic();
    }
  }
  document.documentElement.dataset.session='ready';
});

/* ============================================================
   ROLE GATING — nav visibility + the Settings role select
   ============================================================ */
function syncRoleUI(){
  const roleKey=AUTH.roleKey||'guest';
  const canPublish=!!(AUTH.permissions&&AUTH.permissions.manageOffers);
  // "New offer" only exists for roles that may publish
  const newOffer=document.querySelector('#new-offer');
  if(newOffer)newOffer.hidden=!canPublish;
  // Drafts only make sense to someone who can publish them
  const draftChip=document.querySelector('[data-offer-chip="draft"]');
  if(draftChip){
    draftChip.hidden=!canPublish;
    if(!canPublish&&offerChip==='draft'){
      offerChip='all';
      const chips=document.querySelector('#offer-chips');
      if(chips)chips.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.offerChip==='all'));
      renderOffers();
    }
  }

  const roleSelect=document.querySelector('#profile-role');
  const roleHint=document.querySelector('#role-hint');
  if(!roleSelect)return;

  if(roleKey==='creator'||roleKey==='both'){
    // Creators and earned-combination holders cannot self-edit the role
    roleSelect.disabled=true;
    const current=AUTH.role||'';
    let opt=[...roleSelect.options].find(o=>o.value===current);
    if(!opt){
      opt=document.createElement('option');
      opt.value=current;opt.textContent=current;
      roleSelect.appendChild(opt);
    }
    roleSelect.value=current;
    if(roleHint){
      roleHint.textContent=roleKey==='creator'
        ? 'Creator accounts are managed by the Planify team — the role cannot be changed here.'
        : 'You earned the combined role — it stays yours and cannot be downgraded in Settings.';
    }
  }else{
    roleSelect.disabled=false;
    roleSelect.value=(roleKey==='provider')?'Service provider':'Student';
    if(roleHint){
      roleHint.textContent='Pick how you use Planify. The combined “Student & Service provider” role is earned — publish 3 offers rated 4.0+ and it is added for you.';
    }
  }
}

// Changing the role re-posts it through the profile endpoint
const roleSelectEl=document.querySelector('#profile-role');
if(roleSelectEl){
  roleSelectEl.addEventListener('change',async()=>{
    if(roleSelectEl.disabled)return;
    if(!AUTH.authenticated){
      showToast('Sign in to change your role');
      syncRoleUI();
      return;
    }
    const role=roleSelectEl.value;
    try{
      const roleForm=new FormData();
      roleForm.append('role',role);
      const res=await fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:roleForm});
      const data=await res.json().catch(()=>({}));
      if(!res.ok){showToast(data.message||'Could not save your role');syncRoleUI();return;}
      const profile=data.user||{};
      AUTH.profile=profile;
      AUTH.role=profile.role;
      AUTH.roleKey=(rolePermissionsClient(profile.role)).roleKey;
      AUTH.permissions=rolePermissionsClient(profile.role);
      document.documentElement.dataset.role=AUTH.roleKey;
      syncRoleUI();
      syncUserMenu();
      showToast(`Role set to ${role}`);
    }catch(err){
      showToast('Could not reach the server');
      syncRoleUI();
    }
  });
}

/* The permission table, mirrored from models/Role.php for the client side. */
function rolePermissionsClient(role){
  const map={'Student':'client','Service provider':'provider','Student & Service provider':'both','Creator':'creator'};
  const key=map[role]||'guest';
  const isP=key==='provider'||key==='both'||key==='creator';
  return {
    roleKey:key, role:role,
    seeOffers:true, book:true, chat:true,
    manageOffers:isP, ownAvailability:isP,
    moderate:key==='creator', creator:key==='creator'
  };
}

// ---- Settings: notifications (persisted to prefs.php; NULL prefs on the
// server means "the defaults this markup ships with") ----
const PREF_NAME_KEYS={ 'notif-booking':'booking','notif-reminders':'reminders',
  'notif-deadlines':'deadlines','notif-weekly':'weekly','notif-news':'news' };
async function saveEmailPrefs(patch){
  if(!isSignedIn())return null;
  try{
    const res=await fetch('prefs.php',{method:'POST',headers:csrfHeaders({'Content-Type':'application/json'}),
      body:JSON.stringify({action:'save',...patch}),credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success)throw new Error(data.message||'save failed');
    return data.prefs;
  }catch(err){showToast('Could not save notification settings');return null;}
}
async function loadEmailPrefs(){
  if(!isSignedIn())return null;
  try{
    const res=await fetch('prefs.php',{credentials:'same-origin'});
    if(res.status===401)return null;
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success)return null;
    const panel=document.querySelector('[data-settings-panel="notifications"]');
    for(const [name,key] of Object.entries(PREF_NAME_KEYS)){
      const input=panel.querySelector(`[name="${name}"]`);
      if(input&&typeof data.prefs[key]==='boolean')input.checked=data.prefs[key];
    }
    return data;
  }catch{return null;}
}
document.querySelector('[data-settings-panel="notifications"]').addEventListener('change',e=>{
  const row=e.target.closest('.notif-row');
  if(!row)return;
  const key=PREF_NAME_KEYS[row.querySelector('input[type="checkbox"]').name];
  if(!key)return;
  saveEmailPrefs({[key]:e.target.checked});
  showToast(`${row.querySelector('strong').textContent} ${e.target.checked?'on':'off'}`);
});

// ---- Settings: booking preferences ----
const bookingPrefsForm=document.querySelector('#booking-prefs-form');
const bookingPrefsInitial=new FormData(bookingPrefsForm);
bookingPrefsForm.addEventListener('submit',e=>{e.preventDefault();showToast('Booking preferences saved');});
document.querySelector('[data-settings-reset="booking-prefs"]').addEventListener('click',()=>{
  for(const [key,value] of bookingPrefsInitial){
    const field=bookingPrefsForm.elements.namedItem(key);
    if(field)field.value=value;
  }
  showToast('Changes discarded');
});

// ---- Settings: security (password rules + match check) ----
const securityForm=document.querySelector('#security-form');
// custom validity is sticky — clear it as the user types so later submits re-validate cleanly
securityForm.addEventListener('input',e=>{e.target.setCustomValidity('')});
securityForm.addEventListener('submit',e=>{
  e.preventDefault();
  const current=securityForm.elements.current;
  const next=securityForm.elements['new'];
  const confirm=securityForm.elements.confirm;
  [current,next,confirm].forEach(f=>f.setCustomValidity(''));
  if(!current.value){current.setCustomValidity('Enter your current password');}
  if(next.value.length<8){next.setCustomValidity('Use at least 8 characters');}
  if(next.value&&next.value!==confirm.value){confirm.setCustomValidity('Passwords do not match');}
  if(!securityForm.checkValidity()){securityForm.reportValidity();return;}
  // the verified phone number survives a password update (reset() clears everything else)
  const keptPhone=securityForm.elements.phone?securityForm.elements.phone.value:'';
  securityForm.reset();
  if(securityForm.elements.phone)securityForm.elements.phone.value=keptPhone;
  showToast('Password updated');
});

// ---- Settings: security — phone as a verification tool (second factor) ----
const verifyPhoneBtn=document.querySelector('#verify-phone');
if(verifyPhoneBtn){
  const phoneInput=securityForm.elements.phone;
  verifyPhoneBtn.addEventListener('click',()=>{
    const value=(phoneInput.value||'').trim();
    if(value.replace(/\D/g,'').length<9){
      phoneInput.setCustomValidity('Enter a valid phone number');
      phoneInput.reportValidity();
      return;
    }
    phoneInput.setCustomValidity('');
    verifyPhoneBtn.textContent='Code sent';
    verifyPhoneBtn.disabled=true;
    showToast(`Verification code sent to ${value}`);
  });
  phoneInput.addEventListener('input',()=>{
    verifyPhoneBtn.textContent='Send verification code';
    verifyPhoneBtn.disabled=false;
  });
}

// ---- Appearance: theme, accent, density, text size (persisted) ----
const store={
  get:(k,d)=>{try{return localStorage.getItem(k)||d}catch(e){return d}},
  set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}
};
/* First-run checklist — three moves teach the product, then the card
   bows out for good. `shown` latches: once the card has appeared it
   stays until all three land (even after the first task exists), and
   an account that already has tasks never sees it. */
const firstRun=(()=>{
  const KEY='planify.firstRun';
  const STEPS=['complete','calendar','focus'];
  let state={steps:{},shown:false,done:false};
  try{
    const raw=store.get(KEY,'');
    if(raw)state=Object.assign(state,JSON.parse(raw));
  }catch(e){}
  const persist=()=>store.set(KEY,JSON.stringify(state));
  const card=()=>document.getElementById('first-run');
  const render=()=>{
    const el=card();
    if(!el)return;
    if(!state.done&&!state.shown&&(Object.keys(state.steps).length||tasks.length===0)){
      state.shown=true;
      persist();
    }
    /* while the exit fade runs, .leaving owns visibility — a re-render
       (task list, page switch) must not hide the card mid-animation */
    if(el.classList.contains('leaving'))return;
    el.hidden=state.done||!state.shown;
    if(el.hidden)return;
    STEPS.forEach(k=>{
      const li=el.querySelector('[data-fr="'+k+'"]');
      if(li)li.classList.toggle('done',!!state.steps[k]);
    });
  };
  const finish=()=>{
    state.done=true;
    persist();
    celebrateConfetti();
    showToast('All set — Planify is all yours');
    const el=card();
    if(!el)return;
    /* render() would hide on done — skip it and let the exit fade own
       the card, then hide for real once the animation is over */
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){render();return}
    el.hidden=false;
    el.classList.add('leaving');
    setTimeout(()=>{el.classList.remove('leaving');render()},460);
  };
  return{
    render,
    step(name){
      if(state.done||state.steps[name])return;
      state.steps[name]=true;
      persist();
      render();
      if(STEPS.every(k=>state.steps[k]))finish();
    }
  };
})();
const mqDark=window.matchMedia('(prefers-color-scheme: dark)');
let themeChoice=store.get('planify.theme','light');
/* two palettes: light mode and dark mode each keep their own accent choice.
   The legacy single key seeds both, so an existing choice migrates cleanly. */
let accentLight=store.get('planify.accent.light',store.get('planify.accent','green'));
let accentDark=store.get('planify.accent.dark',store.get('planify.accent','green'));
let densityChoice=store.get('planify.density','comfortable');
let textsizeChoice=store.get('planify.textsize','default');

/* Theme cross-fade — restyling eases instead of snapping: a short
   colour-only transition window over the whole document. Skipped under
   reduced motion (the opt-out), and the toast keeps its own transitions
   since it fires inside the same click. */
let fadeThemeTimer=0;
function fadeTheme(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const html=document.documentElement;
  html.classList.add('theme-fade');
  clearTimeout(fadeThemeTimer);
  fadeThemeTimer=setTimeout(()=>html.classList.remove('theme-fade'),440);
}
function applyTheme(){
  const dark=themeChoice==='system'?mqDark.matches:themeChoice==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  store.set('planify.theme',themeChoice);
  const use=document.querySelector('#theme-toggle use');
  if(use)use.setAttribute('href',dark?'#i-sun':'#i-moon');
  const btn=document.querySelector('#theme-toggle');
  if(btn)btn.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');
  document.querySelectorAll('[data-theme-choice]').forEach(b=>b.classList.toggle('active',b.dataset.themeChoice===themeChoice));
  applyAccent(); // the active palette follows the active mode
}
function applyAccent(){
  const dark=document.documentElement.dataset.theme==='dark';
  document.documentElement.dataset.accent=dark?accentDark:accentLight;
  store.set('planify.accent.light',accentLight);
  store.set('planify.accent.dark',accentDark);
  document.querySelectorAll('[data-accent-choice]').forEach(b=>b.classList.toggle('active',b.dataset.accentChoice===accentLight));
  document.querySelectorAll('[data-accent-dark-choice]').forEach(b=>b.classList.toggle('active',b.dataset.accentDarkChoice===accentDark));
}
function applyDensity(){
  document.documentElement.dataset.density=densityChoice;
  store.set('planify.density',densityChoice);
  document.querySelectorAll('[data-density-choice]').forEach(b=>b.classList.toggle('active',b.dataset.densityChoice===densityChoice));
}
function applyTextsize(){
  document.documentElement.dataset.textsize=textsizeChoice;
  store.set('planify.textsize',textsizeChoice);
  document.querySelectorAll('[data-textsize-choice]').forEach(b=>b.classList.toggle('active',b.dataset.textsizeChoice===textsizeChoice));
}
applyTheme();
applyAccent();
applyDensity();
applyTextsize();

/* ---- Date-reserved holiday theme (assets/js/holidays.js) ----
   The early script in index.php / login.php / register.php layers
   data-holiday over the version before first paint; this mirrors it
   at boot, injects the locked chip into the Design-version row, and
   stores the day's opt-out whenever a real design choice is picked
   while a holiday applies (planify.holiday.skip = id:YYYY-MM-DD,
   valid that day only — the observance returns the next day). */
const HOL=window.PlanifyHolidays;
let holidayApplied=null;
function todayISO(){
  const n=new Date(),p=x=>String(x).padStart(2,'0');
  return n.getFullYear()+'-'+p(n.getMonth()+1)+'-'+p(n.getDate());
}
function holidaySkip(){return store.get('planify.holiday.skip','')}
function renderHolidayChip(hit,date){
  const seg=document.querySelector('#version-segment');
  if(!seg)return;
  const old=seg.querySelector('.holiday-chip');
  if(old)old.remove();
  if(!hit)return;
  const b=document.createElement('button');
  b.type='button';
  b.className='holiday-chip';
  b.setAttribute('aria-label',hit.name+' — reserved dates');
  b.innerHTML='<svg class="ico" aria-hidden="true"><use href="#i-lock"/></svg><span></span>';
  b.querySelector('span').textContent=hit.name;
  b.addEventListener('click',()=>{
    const year=+(date||todayISO()).slice(0,4);
    const dates=HOL&&HOL.describe(hit.id,year);
    const paused=holidayApplied?'':' · paused today';
    showToast(dates?hit.name+' — reserved '+dates+paused:hit.name+' — reserved dates unavailable');
  });
  seg.appendChild(b);
}
function applyHoliday(date){
  const d=date||todayISO();
  const hit=(HOL&&HOL.active(d))||null;
  const paused=!!hit&&holidaySkip()===hit.id+':'+d;
  holidayApplied=(hit&&!paused)?hit:null;
  const html=document.documentElement;
  if(holidayApplied)html.dataset.holiday=holidayApplied.id;
  else delete html.dataset.holiday;
  /* the chip stays for the whole reserved window — paused today it still
     reads out the dates and says so on click */
  renderHolidayChip(hit,d);
  return holidayApplied;
}
function holidayOptOut(){
  if(!holidayApplied)return;
  const hit=holidayApplied;
  store.set('planify.holiday.skip',hit.id+':'+todayISO());
  holidayApplied=null;
  delete document.documentElement.dataset.holiday;
  renderHolidayChip(hit,todayISO());
}
applyHoliday();
window.__holiday={
  active:d=>(HOL&&HOL.active(d))||null,
  describe:(id,y)=>(HOL&&HOL.describe(id,y))||null,
  apply(d){
    if(!HOL)return null;
    const hit=HOL.active(d);
    if(!hit)return null;
    holidayApplied=hit;
    document.documentElement.dataset.holiday=hit.id;
    renderHolidayChip(hit,d);
    return hit;
  },
  clear(){
    holidayApplied=null;
    delete document.documentElement.dataset.holiday;
    const old=document.querySelector('#version-segment .holiday-chip');
    if(old)old.remove();
  }
};

document.querySelector('#theme-toggle').addEventListener('click',()=>{
  themeChoice=document.documentElement.dataset.theme==='dark'?'light':'dark';
  fadeTheme();
  applyTheme();
  holidayOptOut();
  showToast(themeChoice==='dark'?'Dark mode on':'Light mode on');
});
document.querySelector('#theme-segment').addEventListener('click',e=>{
  const b=e.target.closest('[data-theme-choice]');
  if(!b)return;
  themeChoice=b.dataset.themeChoice;
  fadeTheme();
  applyTheme();
  holidayOptOut();
  showToast(themeChoice==='system'?'Theme follows your system':themeChoice==='dark'?'Dark mode on':'Light mode on');
});
mqDark.addEventListener('change',()=>{if(themeChoice==='system'){fadeTheme();applyTheme()}});
document.querySelector('#accent-swatches').addEventListener('click',e=>{
  const b=e.target.closest('[data-accent-choice]');
  if(!b)return;
  accentLight=b.dataset.accentChoice;
  fadeTheme();
  applyAccent();
  holidayOptOut();
  showToast('Accent colour updated for light mode');
});
document.querySelector('#accent-swatches-dark').addEventListener('click',e=>{
  const b=e.target.closest('[data-accent-dark-choice]');
  if(!b)return;
  accentDark=b.dataset.accentDarkChoice;
  fadeTheme();
  applyAccent();
  holidayOptOut();
  showToast('Accent colour updated for dark mode');
});
document.querySelector('#density-segment').addEventListener('click',e=>{
  const b=e.target.closest('[data-density-choice]');
  if(!b)return;
  densityChoice=b.dataset.densityChoice;
  applyDensity();
  showToast(densityChoice==='compact'?'Compact density on':'Comfortable density on');
});
document.querySelector('#textsize-segment').addEventListener('click',e=>{
  const b=e.target.closest('[data-textsize-choice]');
  if(!b)return;
  textsizeChoice=b.dataset.textsizeChoice;
  applyTextsize();
  showToast(textsizeChoice==='large'?'Larger text on':'Default text size');
});

/* ---- Design version: paper + six gallery takes (persisted) ----
   The early script in index.php applies the saved choice before first paint;
   this mirrors the Appearance row's segmented control. */
const VERSIONS=['original','glassy','aiadmin','fluenta','noir','blueprint','citrus'];
const VERSION_LABELS={original:'Original paper',glassy:'Frosted glass',aiadmin:'Sage admin',fluenta:'Lavender Fluenta',noir:'Ink noir',blueprint:'Blueprint',citrus:'Citrus pop'};
let versionChoice=store.get('planify.version','original');
if(VERSIONS.indexOf(versionChoice)<0)versionChoice='original';

/* ScrambleText (lab) — switching takes re-decrypts the page title so the
   change reads as a re-skin, not a palette swap. Graphemes stay intact via
   Intl.Segmenter; reduced motion lands on the final text immediately. */
const SCRAMBLE_POOL='#%&*+=<>/\\|0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function scrambleEl(el,duration){
  if(!el)return;
  const final=el.dataset.finalText||el.textContent;
  el.dataset.finalText=final;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){el.textContent=final;return}
  if(el._scrFrame)cancelAnimationFrame(el._scrFrame);
  const segs=(window.Intl&&Intl.Segmenter)
    ?[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(final)].map(s=>s.segment)
    :[...final];
  const total=duration||620, settle=140, start=performance.now();
  const step=now=>{
    const t=now-start;let out='',done=true;
    for(let i=0;i<segs.length;i++){
      const ch=segs[i];
      if(/\s/.test(ch)){out+=ch;continue}
      const resolveAt=settle+(i/Math.max(1,segs.length))*(total-settle);
      if(t>=resolveAt)out+=ch;
      else{done=false;out+=SCRAMBLE_POOL[(Math.random()*SCRAMBLE_POOL.length)|0]}
    }
    el.textContent=out;
    if(!done)el._scrFrame=requestAnimationFrame(step);
    else{el.textContent=final;el._scrFrame=0}
  };
  el._scrFrame=requestAnimationFrame(step);
}
function scrambleCurrentHeading(){
  scrambleEl(document.querySelector('.page.active .page-heading h1'));
}

function applyVersion(){
  document.documentElement.dataset.version=versionChoice;
  store.set('planify.version',versionChoice);
  document.querySelectorAll('[data-version-choice]').forEach(b=>b.classList.toggle('active',b.dataset.versionChoice===versionChoice));
}
applyVersion();
document.querySelector('#version-segment').addEventListener('click',e=>{
  const b=e.target.closest('[data-version-choice]');
  if(!b)return;
  versionChoice=b.dataset.versionChoice;
  fadeTheme();
  applyVersion();
  holidayOptOut();
  scrambleCurrentHeading();
  showToast('Design: '+VERSION_LABELS[versionChoice]);
});

/* ---------- Sounds: finish cues (WebAudio — synthesised, no audio files) ----------
   Ten cues, generated on the fly so the PWA stays offline-safe with zero assets.
   The chosen cue, its volume and the on/off flag all persist via `store`. */
const SOUND_CUES=[
  {id:'chime',   name:'Soft Chime',   hint:'A calm two-note bell'},
  {id:'ding',    name:'Classic Ding', hint:'Short and cheerful'},
  {id:'bell',    name:'Clear Bell',   hint:'Bright, glassy ring'},
  {id:'chord',   name:'Major Chord',  hint:'Warm rising triad'},
  {id:'droplet', name:'Water Drop',   hint:'A playful little plop'},
  {id:'rise',    name:'Upward Sweep', hint:'Signals a fresh start'},
  {id:'pop',     name:'Quick Pop',    hint:'Snappy and minimal'},
  {id:'alarm',   name:'Gentle Alarm', hint:'Two soft pulses'},
  {id:'sparkle', name:'Sparkle',      hint:'Tiny glockenspiel cascade'},
  {id:'gong',    name:'Deep Gong',    hint:'Long, low resonance'},
  {id:'marimba', name:'Soft Marimba', hint:'Woody two-note pluck'},
  {id:'orbit',   name:'Orbit Ping',   hint:'Three tones lifting away'}
];
let soundCue=store.get('planify.sound.cue','chime');
let soundTaskCue=store.get('planify.sound.cueTask','ding');
let soundTarget=store.get('planify.sound.target','timer');
let soundOn=store.get('planify.sound.on','1')!=='0';
let soundVolume=Number(store.get('planify.sound.volume','70'));
if(!SOUND_CUES.some(c=>c.id===soundCue))soundCue='chime';
if(!SOUND_CUES.some(c=>c.id===soundTaskCue))soundTaskCue='ding';
if(soundTarget!=='task')soundTarget='timer';
/* quiet hours: OFF by default (22:00–07:00), user opts in */
let quietOn=store.get('planify.sound.quiet.on','0')==='1';
let quietStart=store.get('planify.sound.quiet.start','22:00');
let quietEnd=store.get('planify.sound.quiet.end','07:00');
if(!/^\d{1,2}:\d{2}$/.test(quietStart))quietStart='22:00';
if(!/^\d{1,2}:\d{2}$/.test(quietEnd))quietEnd='07:00';
if(!Number.isFinite(soundVolume))soundVolume=70;
soundVolume=Math.min(100,Math.max(0,soundVolume));
const activeCue=()=>soundTarget==='task'?soundTaskCue:soundCue;
function inQuietNow(){return quietOn&&CORE.inQuietHours(new Date(),quietStart,quietEnd);}

let audioCtx=null;
function getAudioCtx(){
  if(!audioCtx){
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return null;
    try{audioCtx=new Ctx();}catch{audioCtx=null;}
  }
  if(audioCtx&&audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});
  return audioCtx;
}
/* browsers gate audio behind a gesture — unlock the context on the first interaction */
document.addEventListener('pointerdown',()=>{if(soundOn)getAudioCtx();},{once:true,passive:true});

/* ---------- Synth engine: shaped partials through a small room ----------
   Every cue is built from partial() voices — a slightly detuned
   oscillator pair with an exponential envelope — routed through a
   shared chain: bus -> gentle lowpass -> dry/wet split (convolver
   fed with a decaying noise impulse, rendered once) -> master.
   The room gives the cues a warm tail that raw oscillators lack. */
let roomIR=null;
function roomBuffer(ctx){
  /* the impulse belongs to the rate it was rendered at — a 44100 buffer
     is rejected by a 48000 context, so re-render whenever rate differs */
  if(roomIR&&roomIR.rate===ctx.sampleRate)return roomIR.buf;
  const len=Math.floor(ctx.sampleRate*1.3);
  const buf=ctx.createBuffer(2,len,ctx.sampleRate);
  for(let ch=0;ch<2;ch++){
    const d=buf.getChannelData(ch);
    for(let i=0;i<len;i++){
      const t=i/len;
      /* fade in fast so the first reflection is not a click, then decay */
      d[i]=(Math.random()*2-1)*Math.pow(1-t,2.4)*(1-Math.exp(-i/300));
    }
  }
  roomIR={rate:ctx.sampleRate,buf};
  return buf;
}
function partial(ctx,dest,{freq,to,dur,type='sine',gain=.3,at=0,attack=.005,detune=5}){
  const t0=ctx.currentTime+at;
  const a=ctx.createGain();
  const o1=ctx.createOscillator(),o2=ctx.createOscillator();
  o1.type=type;o2.type=type;
  o1.frequency.setValueAtTime(freq,t0);
  o2.frequency.setValueAtTime(freq,t0);
  o1.detune.value=-detune;o2.detune.value=detune;
  if(to){
    o1.frequency.exponentialRampToValueAtTime(to,t0+dur);
    o2.frequency.exponentialRampToValueAtTime(to,t0+dur);
  }
  a.gain.setValueAtTime(.0001,t0);
  a.gain.exponentialRampToValueAtTime(Math.max(.002,gain),t0+attack);
  a.gain.exponentialRampToValueAtTime(.0001,t0+attack+dur);
  o1.connect(a);o2.connect(a);a.connect(dest);
  o1.start(t0);o2.start(t0);
  o1.stop(t0+attack+dur+.05);o2.stop(t0+attack+dur+.05);
}
/* inharmonic partial stack — the metallic edge of ding/bell/gong */
function bellVoice(ctx,dest,{fund,gains,ratios,durs,at=0}){
  ratios.forEach((r,i)=>partial(ctx,dest,{
    freq:fund*r,dur:(Array.isArray(durs)?durs[i]:durs)??.6,
    gain:gains[i],at,attack:.003,detune:3
  }));
}
/* filtered noise burst — the attack click under pops and drops */
function breath(ctx,dest,{at=0,dur=.04,gain=.1,hp=1600}){
  const t0=ctx.currentTime+at;
  const n=Math.max(1,Math.floor(ctx.sampleRate*dur));
  const buf=ctx.createBuffer(1,n,ctx.sampleRate);
  const d=buf.getChannelData(0);
  for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n);
  const src=ctx.createBufferSource();src.buffer=buf;
  const f=ctx.createBiquadFilter();f.type='highpass';f.frequency.value=hp;
  const g=ctx.createGain();g.gain.value=gain;
  src.connect(f);f.connect(g);g.connect(dest);
  src.start(t0);
}
function renderCue(ctx,dest,id){
  switch(id){
    case 'ding':
      bellVoice(ctx,dest,{fund:1174.66,gains:[.34,.15,.07],ratios:[1,2.76,5.4],durs:[.5,.34,.22]});
      breath(ctx,dest,{dur:.03,gain:.06,hp:2600});
      break;
    case 'bell':
      bellVoice(ctx,dest,{fund:523.25,gains:[.3,.17,.1,.06],ratios:[1,2,2.99,4.2],durs:[1.1,.85,.6,.45]});
      break;
    case 'chord':
      [523.25,659.25,783.99].forEach((f,i)=>partial(ctx,dest,{freq:f,dur:1.1,type:'triangle',gain:.15,at:i*.07,attack:.05}));
      partial(ctx,dest,{freq:1046.5,dur:.9,gain:.05,at:.16,attack:.09});
      break;
    case 'droplet':
      partial(ctx,dest,{freq:1320,to:392,dur:.3,gain:.3});
      partial(ctx,dest,{freq:784,to:196,dur:.36,gain:.1,at:.03,attack:.01});
      breath(ctx,dest,{dur:.02,gain:.05,hp:3000});
      break;
    case 'rise':
      partial(ctx,dest,{freq:220,to:880,dur:.55,type:'sawtooth',gain:.11,attack:.04});
      partial(ctx,dest,{freq:440,to:1760,dur:.55,type:'triangle',gain:.07,at:.03,attack:.06});
      break;
    case 'pop':
      partial(ctx,dest,{freq:340,to:760,dur:.13,gain:.3,attack:.003});
      breath(ctx,dest,{dur:.025,gain:.09,hp:1800});
      break;
    case 'alarm':
      [0,.3].forEach(at=>{
        partial(ctx,dest,{freq:880,dur:.15,gain:.22,at,attack:.012});
        partial(ctx,dest,{freq:1760,dur:.12,gain:.06,at,attack:.012});
        partial(ctx,dest,{freq:660,dur:.15,gain:.16,at:at+.15,attack:.012});
      });
      break;
    case 'sparkle':
      [1046.5,1318.5,1174.7,1568,1318.5,1760].forEach((f,i)=>
        partial(ctx,dest,{freq:f,dur:.55,gain:.12,at:i*.05,attack:.003,detune:7}));
      break;
    case 'gong':
      bellVoice(ctx,dest,{fund:130.81,gains:[.3,.17,.1,.06,.04],ratios:[1,1.51,2.02,2.67,3.4],durs:[1.9,1.6,1.3,1.1,.9]});
      break;
    case 'marimba':
      partial(ctx,dest,{freq:523.25,dur:.4,type:'triangle',gain:.3,attack:.004});
      partial(ctx,dest,{freq:1046.5,dur:.22,gain:.1,at:.01,attack:.003});
      partial(ctx,dest,{freq:1568,dur:.14,gain:.05,at:.02,attack:.003});
      break;
    case 'orbit':
      partial(ctx,dest,{freq:659.25,dur:.22,gain:.24,attack:.006});
      partial(ctx,dest,{freq:987.77,dur:.3,gain:.2,at:.13,attack:.006});
      partial(ctx,dest,{freq:1318.51,dur:.4,gain:.14,at:.26,attack:.006});
      break;
    default: /* chime */
      partial(ctx,dest,{freq:880,dur:1,gain:.24,attack:.008});
      partial(ctx,dest,{freq:1174.66,dur:.9,gain:.16,at:.13,attack:.008});
      partial(ctx,dest,{freq:1760,dur:.7,gain:.06,at:.13,attack:.008});
      break;
  }
}
function playCue(id){
  const ctx=getAudioCtx();
  if(!ctx)return false;
  try{
    const master=ctx.createGain();
    master.gain.value=(soundVolume/100)*.55;
    master.connect(ctx.destination);
    const lp=ctx.createBiquadFilter();
    lp.type='lowpass';
    lp.frequency.value=9500;
    lp.Q.value=.4;
    lp.connect(master);
    const dry=ctx.createGain();dry.gain.value=.8;
    dry.connect(lp);
    const wet=ctx.createGain();wet.gain.value=.24;
    const conv=ctx.createConvolver();
    conv.buffer=roomBuffer(ctx);
    conv.connect(wet);wet.connect(lp);
    const bus=ctx.createGain();
    bus.connect(dry);bus.connect(conv);
    renderCue(ctx,bus,id||soundCue);
    window.__sounds.played++;
  }catch{return false;}
  return true;
}
function playFinishSound(){
  if(!soundOn||soundVolume<=0||inQuietNow())return false;
  return playCue(soundCue);
}
/* task-completed cue — its own selection, same quiet-hours gate */
function playTaskSound(){
  if(!soundOn||soundVolume<=0||inQuietNow())return false;
  return playCue(soundTaskCue);
}
/* test seam: suites assert which cue fired without waiting on real audio hardware */
window.__sounds={
  cues:SOUND_CUES,
  played:0,
  play:id=>playCue(id),
  state:()=>({cue:soundCue,taskCue:soundTaskCue,target:soundTarget,on:soundOn,volume:soundVolume,quiet:inQuietNow(),quietOn,quietStart,quietEnd})
};

const soundGrid=document.querySelector('#sound-grid');
const soundEnabledEl=document.querySelector('#sound-enabled');
const soundVolumeEl=document.querySelector('#sound-volume');
const soundVolumeVal=document.querySelector('#sound-volume-value');
function renderSoundCards(){
  if(!soundGrid)return;
  const active=activeCue();
  soundGrid.innerHTML=SOUND_CUES.map(c=>{
    const on=c.id===active;
    return `<button type="button" class="sound-card${on?' active':''}" data-sound="${c.id}" aria-pressed="${on}"><span class="sound-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="sound-meta"><strong>${c.name}</strong><small>${c.hint}</small></span><svg class="ico sound-check" aria-hidden="true"><use href="#i-check"/></svg></button>`;
  }).join('');
}
function syncSoundUI(){
  if(soundEnabledEl)soundEnabledEl.checked=soundOn;
  if(soundVolumeEl)soundVolumeEl.value=String(soundVolume);
  if(soundVolumeVal)soundVolumeVal.textContent=`${soundVolume}%`;
  const active=activeCue();
  if(soundGrid)soundGrid.querySelectorAll('.sound-card').forEach(card=>{
    const on=card.dataset.sound===active;
    card.classList.toggle('active',on);
    card.setAttribute('aria-pressed',String(on));
  });
  document.querySelectorAll('#sound-target [data-sound-target]').forEach(btn=>{
    const on=btn.dataset.soundTarget===soundTarget;
    btn.classList.toggle('active',on);
    btn.setAttribute('aria-pressed',String(on));
  });
}
renderSoundCards();
syncSoundUI();
/* which event the grid is editing: timer finished vs task completed */
document.querySelectorAll('#sound-target [data-sound-target]').forEach(btn=>btn.addEventListener('click',()=>{
  soundTarget=btn.dataset.soundTarget;
  store.set('planify.sound.target',soundTarget);
  syncSoundUI();
}));
if(soundGrid)soundGrid.addEventListener('click',e=>{
  const card=e.target.closest('[data-sound]');
  if(!card)return;
  if(soundTarget==='task'){
    soundTaskCue=card.dataset.sound;
    store.set('planify.sound.cueTask',soundTaskCue);
  }else{
    soundCue=card.dataset.sound;
    store.set('planify.sound.cue',soundCue);
  }
  syncSoundUI();
  const fresh=soundGrid.querySelector(`[data-sound="${activeCue()}"]`);
  if(fresh){
    fresh.classList.add('playing');
    setTimeout(()=>fresh.classList.remove('playing'),950);
  }
  playCue(card.dataset.sound);
});
if(soundEnabledEl)soundEnabledEl.addEventListener('change',()=>{
  soundOn=soundEnabledEl.checked;
  store.set('planify.sound.on',soundOn?'1':'0');
  if(soundOn)playCue(soundCue);
  showToast(`Timer sound ${soundOn?'on':'off'}`);
});
if(soundVolumeEl){
  soundVolumeEl.addEventListener('input',()=>{
    soundVolume=Math.min(100,Math.max(0,Number(soundVolumeEl.value)||0));
    store.set('planify.sound.volume',String(soundVolume));
    if(soundVolumeVal)soundVolumeVal.textContent=`${soundVolume}%`;
  });
  soundVolumeEl.addEventListener('change',()=>{if(soundOn&&soundVolume>0)playCue(soundCue);});
}
const soundPreviewBtn=document.querySelector('#sound-preview');
if(soundPreviewBtn)soundPreviewBtn.addEventListener('click',()=>{
  if(!soundOn){showToast('Turn the sound on to preview it');return;}
  if(soundVolume<=0){showToast('Volume is at 0%');return;}
  playCue(activeCue()); // preview always obeys the user's explicit click, even in quiet hours
});

/* quiet hours — a schedule where finish/task cues stay silent */
const quietEnabledEl=document.querySelector('#quiet-enabled');
const quietStartEl=document.querySelector('#quiet-start');
const quietEndEl=document.querySelector('#quiet-end');
const quietHintEl=document.querySelector('#quiet-hint');
function syncQuietUI(){
  if(quietEnabledEl)quietEnabledEl.checked=quietOn;
  if(quietStartEl)quietStartEl.value=quietStart;
  if(quietEndEl)quietEndEl.value=quietEnd;
  if(quietHintEl)quietHintEl.textContent=quietOn?`Silent ${quietStart}–${quietEnd}, including tomorrow morning.`:'No sounds between these times.';
}
syncQuietUI();
if(quietEnabledEl)quietEnabledEl.addEventListener('change',()=>{
  quietOn=quietEnabledEl.checked;
  store.set('planify.sound.quiet.on',quietOn?'1':'0');
  syncQuietUI();
  showToast(quietOn?`Quiet hours on — silent ${quietStart}–${quietEnd}`:'Quiet hours off');
});
[quietStartEl,quietEndEl].forEach(el=>el&&el.addEventListener('change',()=>{
  if(!quietStartEl||!quietEndEl)return;
  if(!/^\d{1,2}:\d{2}$/.test(quietStartEl.value)||!/^\d{1,2}:\d{2}$/.test(quietEndEl.value))return;
  quietStart=quietStartEl.value;
  quietEnd=quietEndEl.value;
  store.set('planify.sound.quiet.start',quietStart);
  store.set('planify.sound.quiet.end',quietEnd);
  syncQuietUI();
  if(quietOn)showToast(`Quiet hours now ${quietStart}–${quietEnd}`);
}));

/* ---------- Smooth vertical rolling clock digits ----------
   Both clocks render through renderFlip(): the readable value lives in the
   .sr-only span, while each visible digit glides smoothly on the compositor
   (transform + opacity via WAAPI) with direction awareness and clean
   interruption on rapid duration switches. */
/* one shared media query: flipDigitTo and the hourglass pump read it every
   frame, so never let matchMedia re-evaluate on the hot path */
const REDUCED_MQ=matchMedia('(prefers-reduced-motion: reduce)');
const flipReduced=()=>REDUCED_MQ.matches;
const flipClocks=new WeakMap();
function cancelDigitAnims(d){
  if(d.animCurr){try{d.animCurr.cancel();}catch{}d.animCurr=null;}
  if(d.animPrev){try{d.animPrev.cancel();}catch{}d.animPrev=null;}
}
function flipDigitTo(d,next,dir,delay){
  if(d.v===next)return;
  const prev=d.v;
  d.v=next;
  cancelDigitAnims(d);
  d.curr.textContent=next;
  if(flipReduced()||!prev||typeof d.curr.animate!=='function'){
    d.prev.textContent='';
    d.prev.style.opacity='0';
    return;
  }
  d.prev.textContent=prev;
  const outY=dir>0?'-68%':'68%';
  const inY=dir>0?'68%':'-68%';
  const opts={duration:280,delay:delay||0,easing:'cubic-bezier(0.22, 1, 0.36, 1)',fill:'backwards'};
  d.animPrev=d.prev.animate([
    {transform:'translateY(0%) scale(1)',opacity:1},
    {transform:`translateY(${outY}) scale(0.92)`,opacity:0}
  ],opts);
  d.animCurr=d.curr.animate([
    {transform:`translateY(${inY}) scale(0.92)`,opacity:0},
    {transform:'translateY(0%) scale(1)',opacity:1}
  ],opts);
  const done=()=>{d.prev.textContent='';d.animPrev=null;d.animCurr=null;};
  d.animCurr.onfinish=done;
}
function renderFlip(el,text){
  if(!el)return;
  const box=el.querySelector('.flip-digits');
  if(!box)return;
  let st=flipClocks.get(el);
  const fresh=!st||st.len!==text.length;
  if(fresh){
    if(st)st.digits.forEach(d=>d&&cancelDigitAnims(d));
    box.innerHTML='';
    st={len:text.length,text:'',digits:[]};
    for(const ch of text){
      if(ch===':'){
        const c=document.createElement('span');
        c.className='flip-colon';c.textContent=':';
        box.appendChild(c);st.digits.push(null);
      }else{
        const d=document.createElement('span');
        d.className='flip-digit';
        d.innerHTML='<span class="fd-slot fd-curr"></span><span class="fd-slot fd-prev" aria-hidden="true"></span>';
        box.appendChild(d);
        st.digits.push({el:d,v:'',animCurr:null,animPrev:null,
          curr:d.querySelector('.fd-curr'),prev:d.querySelector('.fd-prev')});
      }
    }
    flipClocks.set(el,st);
  }
  const prevNum=parseInt(String(st.text||'').replace(/\D/g,''),10);
  const nextNum=parseInt(String(text||'').replace(/\D/g,''),10);
  const dir=(!isNaN(prevNum)&&!isNaN(nextNum)&&nextNum<prevNum)?-1:1;
  let changedIdx=0;
  for(let i=0;i<text.length;i++){
    const d=st.digits[i];
    if(!d)continue;
    if(fresh){
      d.v=text[i];
      d.curr.textContent=text[i];
      d.prev.textContent='';
    }else if(d.v!==text[i]){
      flipDigitTo(d,text[i],dir,changedIdx*24);
      changedIdx++;
    }
  }
  st.text=text;
  const sr=el.querySelector('[data-flip-text]');
  if(sr)sr.textContent=text;
}

/* ---------- Focus timer (pomodoro) ----------
   A ladder pairs every focus length with its break; four completed blocks
   unlock a long break so the four dots finally mean something. */
const FOCUS_LADDER={15:3,25:5,45:10,60:15};
const LONG_BREAK_MINS=15;
let focusMins=25;
let timerMode='focus';
let timerTick=null;
let timerRunning=false;
let timerEndsAt=0;   /* wall-clock deadline: ticks re-derive from it, so no drift */
let focusSessions=0;
const breakMins=()=>FOCUS_LADDER[focusMins]||5;
const longBreakDue=()=>focusSessions>0&&focusSessions%4===0;
function timerDuration(){
  if(timerMode==='break')return (longBreakDue()?LONG_BREAK_MINS:breakMins())*60;
  return focusMins*60;
}
let timerLeft=timerDuration();
const timerTimeEl=document.querySelector('#timer-time');
const timerStateEl=document.querySelector('#timer-state');
const chronoTag=document.querySelector('#timer-chrono');
const timerToggleEl=document.querySelector('#timer-toggle');
const timerToggleLabel=document.querySelector('#timer-toggle-label');

function syncTimerModeButtons(){
  document.querySelectorAll('[data-timer-mode]').forEach(b=>{
    const on=b.dataset.timerMode===timerMode;
    b.classList.toggle('active',on);
    b.setAttribute('aria-pressed',String(on));
    b.textContent=b.dataset.timerMode==='focus'
      ?`Focus ${focusMins}`
      :`Break ${longBreakDue()?LONG_BREAK_MINS:breakMins()}`;
  });
}
function renderTimer(){
  /* focus counts down; the break is a chronometer — it counts up from
     00:00 to the break's length and ends itself there, so the digits
     read elapsed time while the deadline underneath is unchanged */
  const shown=timerMode==='break'?Math.max(0,timerDuration()-timerLeft):timerLeft;
  const m=Math.floor(shown/60),s=shown%60;
  renderFlip(timerTimeEl,`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`);
  if(timerTimeEl)timerTimeEl.setAttribute('aria-label',timerMode==='break'?'Break time elapsed':'Time remaining');
  if(chronoTag)chronoTag.hidden=timerMode!=='break';
  const hg=document.querySelector('.timer-hourglass');
  if(hg){
    /* sand only ever falls through a focus block: the break rests the
       glass full at the top, so nothing is flowing while it counts up */
    hg.classList.toggle('is-flowing',timerRunning&&timerLeft>0&&timerMode==='focus');
    pumpHourglass();
  }
  timerStateEl.textContent=timerRunning
    ?(timerMode==='focus'?'Focusing…':(longBreakDue()?'Long break':'On a break'))
    :(timerLeft===timerDuration()
      ?(timerMode==='focus'?'Ready to focus':(longBreakDue()?'Long break ready':'Ready for a break'))
      :'Paused');
  timerToggleLabel.textContent=timerRunning?'Pause':'Start';
  timerToggleEl.querySelector('use').setAttribute('href',timerRunning?'#i-pause':'#i-play');
  const done=timerMode==='focus'?focusSessions%4:(longBreakDue()?4:focusSessions%4);
  document.querySelectorAll('#timer-dots i').forEach((dot,i)=>{
    dot.classList.toggle('done',i<done);
    dot.classList.toggle('active',timerRunning&&timerMode==='focus'&&i===done);
  });
}
function stopTimer(){
  if(timerRunning)timerLeft=Math.max(0,Math.round((timerEndsAt-Date.now())/1000));
  clearInterval(timerTick);timerTick=null;timerRunning=false;
}

/* The sand is painted on an animation clock, not the second tick: each
   render aims the target at the truth and this loop eases --hg-sm toward it
   at 60fps, so the heaps pour fluidly between seconds (and snap instantly
   when motion is reduced or the gap is already closed). */
let hgSmooth=null,hgRaf=0,hgEl=null,hgSmSet='',hgSrSet='',hgFillSet='';
function pumpHourglass(){
  if(hgRaf)return;
  hgRaf=requestAnimationFrame(function step(){
    hgRaf=0;
    if(!hgEl||!hgEl.isConnected){
      /* a fresh element has no inline vars — forget what the old one took */
      hgEl=document.querySelector('.timer-hourglass');
      hgSmSet=hgSrSet=hgFillSet='';
    }
    if(!hgEl)return;
    /* focus drains the top chamber; a break rests the glass full at the
       top (the chronometer's sand is not its business), so p is 1 there */
    const p=timerMode==='focus'?Math.max(0,Math.min(1,timerLeft/timerDuration())):1;
    if(hgSmooth===null||flipReduced()){
      hgSmooth=p;
    }else{
      const gap=p-hgSmooth;
      hgSmooth=Math.abs(gap)<0.0004?p:hgSmooth+gap*0.16;
    }
    /* write only what changed — no getPropertyValue round-trips per frame */
    const sm=hgSmooth.toFixed(4);
    const sr=(timerRunning&&timerMode==='focus'&&timerLeft>0&&hgSmooth>0.001)?'1':'0';
    /* the bottom chamber starts empty and takes exactly what the top lost */
    const fill=(1-hgSmooth).toFixed(4);
    if(hgSmSet!==sm){hgEl.style.setProperty('--hg-sm',sm);hgSmSet=sm;}
    if(hgSrSet!==sr){hgEl.style.setProperty('--hg-sr',sr);hgSrSet=sr;}
    if(hgFillSet!==fill){hgEl.style.setProperty('--hg-fill',fill);hgFillSet=fill;}
    if(hgSmooth!==p)pumpHourglass();
  });
}
function finishSession(){
  stopTimer();
  playFinishSound();
  if(timerMode==='focus'){
    focusSessions++;
    addFocusMins(focusMins);
    timerMode='break';
    showToast(longBreakDue()
      ?`Four blocks done — ${focusMins} min banked. Take a ${LONG_BREAK_MINS} min long break`
      :`Focus block complete — ${focusMins} min added to Focus time`);
  }else{
    if(longBreakDue())focusSessions=0;
    showToast('Break over — ready for another focus block');
    timerMode='focus';
  }
  timerLeft=timerDuration();
  syncTimerModeButtons();
  renderTimer();
}
function startTimer(){
  if(timerRunning)return;
  firstRun.step('focus');
  timerRunning=true;
  timerEndsAt=Date.now()+timerLeft*1000;
  timerTick=setInterval(()=>{
    timerLeft=Math.max(0,Math.round((timerEndsAt-Date.now())/1000));
    if(timerLeft<=0){finishSession();return}
    renderTimer();
  },500);
  renderTimer();
}
timerToggleEl.addEventListener('click',()=>{if(timerRunning){stopTimer();renderTimer()}else{startTimer()}});
document.querySelector('#timer-reset').addEventListener('click',()=>{stopTimer();timerLeft=timerDuration();renderTimer()});
document.querySelectorAll('[data-timer-mode]').forEach(btn=>btn.addEventListener('click',()=>{
  stopTimer();
  timerMode=btn.dataset.timerMode;
  timerLeft=timerDuration();
  syncTimerModeButtons();
  renderTimer();
}));
document.querySelectorAll('[data-focus-mins]').forEach(btn=>btn.addEventListener('click',()=>{
  focusMins=Number(btn.dataset.focusMins)||25;
  document.querySelectorAll('[data-focus-mins]').forEach(b=>{
    const on=Number(b.dataset.focusMins)===focusMins;
    b.classList.toggle('active',on);
    b.setAttribute('aria-checked',String(on));
  });
  stopTimer();
  timerLeft=timerDuration();
  syncTimerModeButtons();
  renderTimer();
}));
renderTimer();
/* test seam: lets the suites drive a session to completion without waiting 25 min */
window.__focusTimer={
  finish:finishSession,
  state:()=>({mode:timerMode,left:timerLeft,running:timerRunning,sessions:focusSessions})
};

/* The landing page embeds this app again inside .preview-frame, where no one
   starts a real session — so the embed's clock would sit frozen at 25:00.
   In the frame only, run a quiet decorative countdown through the same
   render path: digits flip, sand drains, and at zero it refills. No deadline,
   no finish sound, no Focus minutes — and it stands down the moment a real
   session starts (or the tab is hidden). */
if(window.self!==window.top){
  setInterval(()=>{
    if(timerRunning||document.hidden)return;
    timerLeft=timerLeft>0?timerLeft-1:timerDuration();
    renderTimer();
  },1000);
}

/* ---------- Focus session (chooser) + zen focus mode ---------- */
let fsTaskId=0;   // 0 → just the timer
let fsMins=25;

function openFocusSession(){
  const list=document.querySelector('#fs-task-list');
  const openTasks=tasks.filter(t=>t.status!=='Completed').slice(0,4);
  list.innerHTML=`<button type="button" class="fs-choice${fsTaskId===0?' active':''}" data-task="0" role="radio" aria-checked="${fsTaskId===0}">Just the timer</button>`+
    openTasks.map(t=>`<button type="button" class="fs-choice${fsTaskId===t.id?' active':''}" data-task="${t.id}" role="radio" aria-checked="${fsTaskId===t.id}">${escapeHTML(t.title)}</button>`).join('');
  openModal('#focus-session-modal');
}
document.querySelector('#focus-session-button').addEventListener('click',openFocusSession);
document.querySelector('#fs-task-list').addEventListener('click',e=>{
  const choice=e.target.closest('[data-task]');
  if(!choice)return;
  fsTaskId=Number(choice.dataset.task);
  document.querySelectorAll('#fs-task-list .fs-choice').forEach(b=>{
    const on=Number(b.dataset.task)===fsTaskId;
    b.classList.toggle('active',on);
    b.setAttribute('aria-checked',String(on));
  });
});
document.querySelector('#fs-duration-list').addEventListener('click',e=>{
  const choice=e.target.closest('[data-mins]');
  if(!choice)return;
  fsMins=Number(choice.dataset.mins);
  document.querySelector('#fs-custom-mins').value='';
  document.querySelectorAll('#fs-duration-list [data-mins]').forEach(b=>{
    const on=b===choice;
    b.classList.toggle('active',on);
    b.setAttribute('aria-checked',String(on));
  });
});
document.querySelector('#fs-custom-mins').addEventListener('input',e=>{
  if(!e.target.value)return;
  const v=Number(e.target.value);
  if(v>=5&&v<=240){
    fsMins=v;
    document.querySelectorAll('#fs-duration-list [data-mins]').forEach(b=>{b.classList.remove('active');b.setAttribute('aria-checked','false');});
  }
});
document.querySelector('#fs-start').addEventListener('click',()=>{
  const custom=Number(document.querySelector('#fs-custom-mins').value);
  const mins=(custom>=5&&custom<=240)?custom:fsMins;
  const task=fsTaskId?tasks.find(t=>t.id===fsTaskId)||null:null;
  closeModals();
  startZen(mins,task,false);
});

/* ---- zen: blank screen → welcome → countdown → completion ---- */
function startZen(mins,task,skipWelcome){
  zen.active=true;
  zen.phase='welcome';
  zen.mins=Math.max(1,Math.round(mins||25));
  zen.left=zen.mins*60;
  zen.task=task||null;
  zen.taskId=task?task.id:null;
  zen.confirmLeave=false;
  document.querySelector('#zen-overlay').hidden=false;
  document.body.classList.add('zen-on');
  document.querySelector('#zen-stage').hidden=true;
  document.querySelector('#zen-done').hidden=true;
  document.querySelector('#zen-welcome-sub').textContent=task?`${task.title} · ${zen.mins} minutes of focus`:`Just you and the timer · ${zen.mins} minutes`;
  document.querySelector('#zen-task-label').textContent=task?task.title:'Free focus';
  document.querySelector('#zen-hint').textContent=task?'Stay with it — the task is yours until the timer runs out.':'Stay with it until the timer runs out.';
  resetLeaveButton();
  if(skipWelcome){
    document.querySelector('#zen-welcome').hidden=true;
    document.querySelector('#zen-stage').hidden=false;
    beginZenCountdown();
  }else{
    document.querySelector('#zen-welcome').hidden=false;
    clearTimeout(zen.welcomeTimer);
    zen.welcomeTimer=setTimeout(showZenStage,1800);
  }
}
function showZenStage(){
  clearTimeout(zen.welcomeTimer);
  if(!zen.active)return;
  document.querySelector('#zen-welcome').hidden=true;
  document.querySelector('#zen-stage').hidden=false;
  beginZenCountdown();
}
function beginZenCountdown(){
  firstRun.step('focus');
  zen.phase='countdown';
  clearInterval(zen.tick);
  zen.endsAt=Date.now()+zen.left*1000;   /* deadline, so throttled tabs catch up */
  zen.tick=setInterval(()=>{
    zen.left=Math.max(0,Math.round((zen.endsAt-Date.now())/1000));
    if(zen.left<=0){completeZen();return;}
    renderZenClock();
  },500);
  renderZenClock();
}
function renderZenClock(){
  const m=Math.floor(zen.left/60),s=zen.left%60;
  renderFlip(document.querySelector('#zen-clock'),`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`);
  const total=zen.mins*60;
  document.querySelector('#zen-bar-fill').style.width=`${Math.min(100,Math.max(0,(total-zen.left)/total*100))}%`;
}
function completeZen(){
  clearInterval(zen.tick);zen.tick=null;
  zen.phase='done';
  playFinishSound();
  const mins=zen.mins,task=zen.task;
  addFocusMins(mins);
  let undo=null;
  if(task&&task.status!=='Completed'){
    const t=transitionTask(task,'Completed',`“${task.title}” completed`);
    if(t.changed)undo=t.undo;
  }
  document.querySelector('#zen-stage').hidden=true;
  document.querySelector('#zen-done').hidden=false;
  document.querySelector('#zen-done-sub').textContent=`${mins} min added to Focus time.${task?` “${task.title}” completed.`:''}`;
  const pending={message:`Focus session complete — ${mins} min added to Focus time`,undo};
  setTimeout(()=>{
    if(zen.phase!=='done')return;
    closeZen();
    showToast(pending.message,pending.undo);
  },1700);
}
const ZEN_HOLD_MS=1500;
let zenHoldRaf=0,zenHoldStart=0,zenHoldHintTimer=0;

function resetLeaveButton(){
  cancelAnimationFrame(zenHoldRaf);
  zenHoldRaf=0;
  zenHoldStart=0;
  clearTimeout(zenHoldHintTimer);
  zen.confirmLeave=false;
  const btn=document.querySelector('#zen-leave');
  const fill=btn&&btn.querySelector('.zen-leave-fill');
  const lbl=btn&&btn.querySelector('.zen-leave-label');
  const hint=document.querySelector('#zen-leave-hint');
  if(btn)btn.classList.remove('holding','nudge','danger');
  if(fill)fill.style.transform='scaleX(0)';
  if(lbl)lbl.textContent='Hold to leave focus mode';
  if(hint){hint.textContent='';hint.classList.remove('show');}
}
function leaveZenNow(){
  const task=zen.task;
  closeZen();
  if(task&&task.status!=='Completed'){
    if(task.status!=='In progress'){
      transitionTask(task,'In progress',`“${task.title}” marked In progress`);
    }
    showToast(`Focus session ended early — “${task.title}” marked In progress`);
  }else{
    showToast('Focus session ended early');
  }
}
function closeZen(){
  clearInterval(zen.tick);zen.tick=null;
  clearTimeout(zen.welcomeTimer);
  clearTimeout(zen.confirmTimer);
  resetLeaveButton();
  zen.active=false;zen.phase='idle';zen.confirmLeave=false;zen.pendingToast=null;
  document.querySelector('#zen-overlay').hidden=true;
  document.body.classList.remove('zen-on');
}
document.querySelector('#zen-begin').addEventListener('click',showZenStage);
(function initZenHoldToLeave(){
  const btn=document.querySelector('#zen-leave');
  if(!btn)return;
  const fill=btn.querySelector('.zen-leave-fill');
  const lbl=btn.querySelector('.zen-leave-label');
  const hint=document.querySelector('#zen-leave-hint');

  const tick=now=>{
    if(!zen.active||!zenHoldStart)return;
    const p=Math.min(1,(now-zenHoldStart)/ZEN_HOLD_MS);
    if(fill)fill.style.transform=`scaleX(${p})`;
    if(p>=1){
      zenHoldRaf=0;
      zenHoldStart=0;
      leaveZenNow();
      return;
    }
    zenHoldRaf=requestAnimationFrame(tick);
  };

  const begin=()=>{
    if(!zen.active||zen.phase!=='countdown'||zenHoldStart)return;
    clearTimeout(zenHoldHintTimer);
    zenHoldStart=performance.now();
    zen.confirmLeave=true;
    btn.classList.remove('nudge');
    btn.classList.add('holding');
    if(lbl)lbl.textContent='Keep holding to leave…';
    if(hint){
      hint.textContent=zen.task?'Releasing cancels — finishing marks task In progress':'Keep holding to exit focus mode';
      hint.classList.add('show');
    }
    zenHoldRaf=requestAnimationFrame(tick);
  };

  const abort=(showNudge)=>{
    if(!zenHoldStart)return;
    const heldMs=performance.now()-zenHoldStart;
    cancelAnimationFrame(zenHoldRaf);
    zenHoldRaf=0;
    zenHoldStart=0;
    zen.confirmLeave=false;
    btn.classList.remove('holding');
    if(fill)fill.style.transform='scaleX(0)';
    if(lbl)lbl.textContent='Hold to leave focus mode';
    if(showNudge&&heldMs<ZEN_HOLD_MS&&zen.active){
      btn.classList.add('nudge');
      if(hint){
        hint.textContent=zen.task
          ?'Hold the button down to exit — task will be marked In progress'
          :'Hold the button down to exit focus mode';
        hint.classList.add('show');
      }
      clearTimeout(zenHoldHintTimer);
      zenHoldHintTimer=setTimeout(()=>{
        btn.classList.remove('nudge');
        if(hint){hint.textContent='';hint.classList.remove('show');}
      },2800);
    }else if(hint){
      hint.textContent='';
      hint.classList.remove('show');
    }
  };

  btn.addEventListener('pointerdown',e=>{
    if(e.button!==undefined&&e.button!==0)return;
    e.preventDefault();
    btn.focus();
    try{btn.setPointerCapture(e.pointerId);}catch{}
    begin();
  });
  btn.addEventListener('pointerup',()=>abort(true));
  btn.addEventListener('pointercancel',()=>abort(false));
  btn.addEventListener('lostpointercapture',()=>abort(false));
  btn.addEventListener('keydown',e=>{
    if((e.key===' '||e.key==='Enter')&&!e.repeat){
      e.preventDefault();
      begin();
    }
  });
  btn.addEventListener('keyup',e=>{
    if(e.key===' '||e.key==='Enter')abort(true);
  });
  btn.addEventListener('blur',()=>abort(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)abort(false);});
})();
/* test seam: the suites drive the flow without waiting on wall-clock time */
window.__zen={
  start:(mins,taskId)=>{const task=taskId?tasks.find(t=>t.id===taskId)||null:null;startZen(mins||25,task,true);},
  welcome:()=>startZen(25,null,false),
  state:()=>({active:zen.active,phase:zen.phase,mins:zen.mins,left:zen.left,taskId:zen.taskId,confirmLeave:zen.confirmLeave}),
  clock:()=>{
    const el=document.querySelector('#zen-clock');
    const sr=el&&el.querySelector('[data-flip-text]');
    return sr?sr.textContent:(el?el.textContent:'');
  },
  fastForward:()=>{if(zen.active&&zen.phase==='countdown'){zen.left=0;completeZen();}},
  leave:()=>{if(zen.active){zen.confirmLeave=true;clearTimeout(zen.confirmTimer);leaveZenNow();}}
};

document.querySelector('#menu-button').addEventListener('click',()=>{document.querySelector('#sidebar').classList.add('open');document.querySelector('#mobile-overlay').classList.add('show')});
document.querySelector('#mobile-overlay').addEventListener('click',()=>{document.querySelector('#sidebar').classList.remove('open');document.querySelector('#mobile-overlay').classList.remove('show')});
/* ---------- Sidebar collapse (desktop rail) ----------
   The button flips html[data-sidebar] between expanded and collapsed; the
   state is persisted and applied before first paint by the head script,
   so the rail never jumps on reload. While collapsed the labels stay in
   the DOM (visually hidden) so the links keep their accessible names,
   and each gets a native title tooltip for mouse users. */
(function(){
  const toggle=document.querySelector('#sidebar-collapse');
  if(!toggle)return;
  const sync=()=>{
    const collapsed=document.documentElement.dataset.sidebar==='collapsed';
    toggle.setAttribute('aria-expanded',String(!collapsed));
    const label=collapsed?'Expand sidebar':'Collapse sidebar';
    toggle.setAttribute('aria-label',label);
    toggle.title=label;
    document.querySelectorAll('#sidebar .nav-item').forEach(item=>{
      const text=item.querySelector('span:not(.nav-count)');
      if(collapsed&&text)item.title=text.textContent.trim();
      else item.removeAttribute('title');
    });
  };
  toggle.addEventListener('click',()=>{
    const next=document.documentElement.dataset.sidebar==='collapsed'?'expanded':'collapsed';
    document.documentElement.dataset.sidebar=next;
    try{localStorage.setItem('planify.sidebar',next);}catch(e){/* private mode */}
    sync();
  });
  sync();
})();
/* ---------- Keyboard shortcuts + command palette ---------- */
const paletteEl=document.querySelector('#command-palette');
const paletteInput=document.querySelector('#palette-input');
const paletteResults=document.querySelector('#palette-results');
let paletteIndex=0;
let paletteItems=[];
let pendingG=0;
const isTypingTarget=el=>!!el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.isContentEditable);
const NAV_SHORTCUTS={d:'dashboard',i:'insights',t:'tasks',c:'calendar',b:'booking',a:'availability',s:'settings'};
const PAGE_META=[
  {name:'Dashboard',hash:'dashboard',icon:'#i-home'},
  {name:'Insights',hash:'insights',icon:'#i-trending'},
  {name:'My Tasks',hash:'tasks',icon:'#i-check-square'},
  {name:'My Calendar',hash:'calendar',icon:'#i-calendar'},
  {name:'Book A Meeting',hash:'booking',icon:'#i-search'},
  {name:'My Availability',hash:'availability',icon:'#i-clock'},
  {name:'Profile & Settings',hash:'settings',icon:'#i-settings'}
];

function paletteEntries(){
  const entries=[];
  PAGE_META.forEach(p=>entries.push({group:'Go to',label:p.name,hint:'Page',icon:p.icon,run:()=>{location.hash=p.hash}}));
  entries.push({group:'Actions',label:'New task',hint:'N',icon:'#i-plus',run:()=>openModal('#task-modal')});
  entries.push({group:'Actions',label:'Toggle dark mode',hint:'',icon:'#i-moon',run:()=>document.querySelector('#theme-toggle').click()});
  entries.push({group:'Actions',label:'Export calendar (.ics)',hint:'',icon:'#i-download',run:()=>exportICS()});
  entries.push({group:'Actions',label:'Jump to today',hint:'',icon:'#i-calendar',run:()=>document.querySelector('#cal-today').click()});
  entries.push({group:'Actions',label:'Keyboard shortcuts',hint:'?',icon:'#i-keyboard',run:()=>openModal('#shortcuts-modal')});
  tasks.forEach(t=>entries.push({group:'Tasks',label:t.title,hint:formatDate(t.deadline),icon:'#i-check-square',run:()=>{
    location.hash='tasks';
    const search=document.querySelector('#task-search');
    if(search){search.value=t.title;renderTasks()}
  }}));
  meetings.forEach(m=>entries.push({group:'Meetings',label:m.title,hint:m.date,icon:'#i-calendar',run:()=>{
    setSelectedDate(m.date);
    location.hash='calendar';
    buildCalendar();
  }}));
  return entries;
}
function scoreEntry(entry,q){
  if(!q)return 1;
  const label=entry.label.toLowerCase();
  const hay=`${entry.group} ${entry.label} ${entry.hint}`.toLowerCase();
  if(label.startsWith(q))return 100;
  if(hay.includes(q))return 60;
  let i=0;
  for(const ch of label){if(ch===q[i])i++;if(i===q.length)break}
  return i===q.length?25:0;
}
function renderPalette(){
  const q=paletteInput.value.trim().toLowerCase();
  paletteItems=paletteEntries()
    .map(e=>({e,s:scoreEntry(e,q)}))
    .filter(x=>x.s>0)
    .sort((a,b)=>b.s-a.s)
    .slice(0,10)
    .map(x=>x.e);
  if(!paletteItems.length){
    paletteResults.innerHTML='<div class="palette-empty">No matches — try a page, task or action.</div>';
    return;
  }
  let lastGroup='';
  paletteResults.innerHTML=paletteItems.map((item,i)=>{
    const group=item.group!==lastGroup?`<div class="palette-group">${escapeHTML(item.group)}</div>`:'';
    lastGroup=item.group;
    return `${group}<button type="button" class="palette-item" role="option" data-palette-index="${i}" aria-selected="${i===paletteIndex}"><svg class="ico" aria-hidden="true"><use href="${escapeHTML(item.icon)}"/></svg><span>${escapeHTML(item.label)}</span>${item.hint?`<small>${escapeHTML(item.hint)}</small>`:''}</button>`;
  }).join('');
}
function setPaletteIndex(i){
  if(!paletteItems.length)return;
  paletteIndex=(i+paletteItems.length)%paletteItems.length;
  paletteResults.querySelectorAll('.palette-item').forEach(btn=>{
    const on=Number(btn.dataset.paletteIndex)===paletteIndex;
    btn.setAttribute('aria-selected',String(on));
    if(on)btn.scrollIntoView({block:'nearest'});
  });
}
function openPalette(){
  openModal('#command-palette');
  paletteInput.value='';
  paletteIndex=0;
  renderPalette();
  requestAnimationFrame(()=>paletteInput.focus());
}
function runPaletteItem(i){
  const item=paletteItems[i];
  if(!item)return;
  closeModals();
  item.run();
}
paletteInput.addEventListener('input',()=>{paletteIndex=0;renderPalette()});
paletteInput.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){e.preventDefault();setPaletteIndex(paletteIndex+1)}
  else if(e.key==='ArrowUp'){e.preventDefault();setPaletteIndex(paletteIndex-1)}
  else if(e.key==='Enter'){e.preventDefault();runPaletteItem(paletteIndex)}
});
paletteResults.addEventListener('click',e=>{
  const btn=e.target.closest('[data-palette-index]');
  if(btn)runPaletteItem(Number(btn.dataset.paletteIndex));
});
paletteResults.addEventListener('mousemove',e=>{
  const btn=e.target.closest('[data-palette-index]');
  if(btn&&Number(btn.dataset.paletteIndex)!==paletteIndex)setPaletteIndex(Number(btn.dataset.paletteIndex));
});
document.querySelector('#shortcuts-button').addEventListener('click',()=>openModal('#shortcuts-modal'));

/* zen focus mode owns the keyboard until the session ends (capture phase —
   runs before every other keydown listener, including the shortcuts below) */
document.addEventListener('keydown',e=>{
  if(!zen.active)return;
  e.stopPropagation();
  e.preventDefault();
},true);

document.addEventListener('keydown',e=>{
  const paletteOpen=!paletteEl.hidden;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();
    paletteOpen?closeModals():openPalette();
    return;
  }
  if(e.key==='Escape'){closeModals();return}
  if(paletteOpen||document.body.classList.contains('intro-active'))return;
  if(isTypingTarget(e.target))return;
  if(e.key==='?'){e.preventDefault();openModal('#shortcuts-modal');return}
  if(e.key==='/'){e.preventDefault();document.querySelector('#global-search').focus();return}
  if(e.key==='n'||e.key==='N'){e.preventDefault();openModal('#task-modal');return}
  const at=Date.now();
  if(e.key==='g'){pendingG=at;return}
  if(pendingG&&at-pendingG<1200){
    const dest=NAV_SHORTCUTS[e.key.toLowerCase()];
    if(dest){e.preventDefault();location.hash=dest;pendingG=0;return}
  }
  pendingG=0;
});

/* ---------- Intro / landing page (first page, scroll-animated) ---------- */
function initIntro(){
  const intro=document.querySelector('#intro');
  if(!intro)return;
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reveals=intro.querySelectorAll('.reveal');

  function finish(immediate){
    document.body.classList.remove('intro-active');
    document.body.classList.add('intro-done');
    window.scrollTo({top:0});
    const done=()=>{intro.remove();route();maybeRolePopup();};
    immediate?done():setTimeout(done,650);
  }

  function countUp(el){
    if(!el||el.dataset.counted)return;
    el.dataset.counted='1';
    const target=Number(el.dataset.count)||0, suffix=el.dataset.suffix||'';
    if(reduce){el.textContent=target+suffix;return}
    const start=performance.now(), duration=1300;
    (function tick(now){
      const p=Math.min(1,(now-start)/duration);
      const eased=1-Math.pow(1-p,3);
      el.textContent=Math.round(target*eased)+suffix;
      if(p<1)requestAnimationFrame(tick);
    })(start);
  }

  if(reduce){
    reveals.forEach(el=>{el.classList.add('in');el.querySelectorAll('[data-count]').forEach(countUp)});
  }else{
    const io=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting)return;
        entry.target.classList.add('in');
        entry.target.querySelectorAll('[data-count]').forEach(countUp);
        io.unobserve(entry.target);
      });
    },{root:intro,threshold:.18,rootMargin:'0px 0px -6% 0px'});
    reveals.forEach(el=>io.observe(el));
  }

  const bar=intro.querySelector('#intro-progress');
  const blobs=intro.querySelector('.intro-blobs');
  const tilt=intro.querySelector('[data-tilt]');
  let pending=false;
  function onScroll(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{
      const max=intro.scrollHeight-intro.clientHeight;
      const progress=max>0?intro.scrollTop/max:0;
      if(bar)bar.style.transform=`scaleX(${progress})`;
      if(!reduce){
        if(blobs)blobs.style.transform=`translate3d(0,${intro.scrollTop*.12}px,0)`;
        if(tilt){
          const rect=tilt.getBoundingClientRect();
          const vh=intro.clientHeight||window.innerHeight;
          const t=Math.max(0,Math.min(1,(vh-rect.top)/(vh*.85)));
          tilt.style.transform=`rotateX(${(1-t)*14}deg) translateY(${(1-t)*36}px) scale(${(0.93+t*0.07).toFixed(3)})`;
        }
      }
      pending=false;
    });
  }
  intro.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',onScroll);
  onScroll();

  intro.querySelectorAll('[data-enter-app]').forEach(btn=>btn.addEventListener('click',e=>{e.preventDefault();finish(false)}));

  /* DesignBookmark-style category chips filter the browse grid */
  const chips=intro.querySelectorAll('[data-filter]');
  const cards=intro.querySelectorAll('.browse-card');
  const browseState=intro.querySelector('#browse-state');
  chips.forEach(chip=>chip.addEventListener('click',()=>{
    const filter=chip.dataset.filter;
    chips.forEach(c=>{
      const on=c===chip;
      c.classList.toggle('active',on);
      c.setAttribute('aria-pressed',on?'true':'false');
    });
    let shown=0;
    cards.forEach(card=>{
      const show=filter==='all'||card.dataset.cat===filter;
      card.classList.toggle('off',!show);
      if(!show)return;
      shown++;
      if(!reduce){
        card.classList.remove('pop');void card.offsetWidth;card.classList.add('pop');
      }
    });
    if(browseState)browseState.textContent=`${shown} ${shown===1?'area':'areas'}`;
    const browse=intro.querySelector('#intro-browse');
    if(browse){
      const r=browse.getBoundingClientRect();
      if(r.top<0||r.top>window.innerHeight*.6)browse.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});
    }
  }));

  /* Browse cards jump straight into the app on the page they name */
  intro.querySelectorAll('[data-goto]').forEach(link=>link.addEventListener('click',()=>finish(false)));

  /* Weekly-drop signup confirms inline — the toast sits under the intro overlay */
  const dropForm=intro.querySelector('#drop-form');
  if(dropForm)dropForm.addEventListener('submit',e=>{e.preventDefault();dropForm.classList.add('sent')});

  /* Footer legal notices open above the intro with focus handling */
  const legalPop=intro.querySelector('#legal-pop');
  const legalTitle=intro.querySelector('#legal-title');
  const legalBody=intro.querySelector('#legal-body');
  const LEGAL={
    privacy:'<p>Planify stores your account, tasks, appointments, availability and uploaded banners in its database and private server storage. Passwords are stored only as bcrypt hashes and never in plain text.</p><p>If you choose to sign in or register with Google or Microsoft, Planify uses OpenID Connect strictly to verify your identity (name, email and provider subject ID) and never stores provider access or refresh tokens. Read the full <a href="privacy.php">Privacy Policy</a>.</p>',
    terms:'<p>Planify is provided for planning your studies, work and appointments. You are responsible for the tasks, messages, uploaded banners and availability you publish, and for keeping your sign-in details secure.</p><p>Accounts that misuse the platform — harassment in chat, fake offers or attempts to disrupt the service — can be moderated by creators. Read the full <a href="terms.php">Terms of Service</a>.</p>',
    cookies:'<p>Planify sets one essential session cookie (PHPSESSID) to keep you signed in and protect against CSRF. No advertising or tracking cookies are ever set.</p><p>Your display preferences — theme, accent, density, text size and design version — are stored in your browser&rsquo;s localStorage on this device.</p>'
  };
  let legalReturn=null;
  function closeLegal(){
    if(!legalPop||legalPop.hidden)return;
    legalPop.hidden=true;intro.style.overflow='';
    if(legalReturn)legalReturn.focus();
  }
  if(legalPop){
    intro.querySelectorAll('[data-legal]').forEach(btn=>btn.addEventListener('click',()=>{
      const doc=LEGAL[btn.dataset.legal];
      if(!doc)return;
      legalTitle.textContent=btn.textContent.trim();
      legalBody.innerHTML=doc;
      legalPop.hidden=false;intro.style.overflow='hidden';
      legalReturn=btn;
      const close=legalPop.querySelector('.legal-x');
      if(close)close.focus();
    }));
    legalPop.querySelectorAll('[data-legal-close]').forEach(el=>el.addEventListener('click',closeLegal));
    document.addEventListener('keydown',e=>{if(e.key==='Escape')closeLegal()});
  }

  const hash=location.hash.replace('#','');
  if(hash&&document.querySelector(`#page-${hash}`))finish(true);
}
initIntro();

/* The landing's preview embed: aim it at the focus timer — its flip clock
   and draining sand are the "live" part of "live dashboard". Re-aim once
   after fonts settle, because the web-font swap moves the card. */
(function aimPreview(){
  const frame=document.querySelector('.preview-frame');
  if(!frame)return;
  const aim=()=>{
    try{
      const doc=frame.contentDocument,win=frame.contentWindow;
      const card=doc&&doc.querySelector('#focus-timer');
      if(card&&win)win.scrollTo(0,Math.max(0,card.offsetTop-20));
    }catch(e){/* the embed is not readable yet — load will aim it */}
  };
  frame.addEventListener('load',()=>{
    aim();
    setTimeout(aim,600);
    const doc=frame.contentDocument;
    if(doc&&doc.fonts&&doc.fonts.ready)doc.fonts.ready.then(aim);
  });
})();

renderTasks();buildCalendar();renderProviders();renderAvailability();renderUnavailability();renderGreeting();renderInsights();renderShareCard();route();

/* ============================================================
   OFFERS — browse, publish, book (wired to services.php)
   `OFFERS` itself is declared at the top of the file: the boot pass at the
   end of this module renders the booking grid before this section runs.
   ============================================================ */
let offerChip='all';

function money(n){return `${Number(n).toFixed(2).replace(/\.00$/,'')} MAD`;}

/* Native <dialog> prompting guests to sign up or log in before booking. */
const guestAuthDialog=document.querySelector('#guest-auth-dialog');
if(guestAuthDialog){
  guestAuthDialog.querySelectorAll('[data-close-guest-dialog]').forEach(btn=>{
    btn.addEventListener('click',()=>guestAuthDialog.close());
  });
  if(!('closedBy' in HTMLDialogElement.prototype)){
    let pointerDownOutside=false;
    guestAuthDialog.addEventListener('pointerdown',e=>{
      const r=guestAuthDialog.getBoundingClientRect();
      pointerDownOutside=e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;
    });
    guestAuthDialog.addEventListener('pointerup',e=>{
      if(!pointerDownOutside)return;
      pointerDownOutside=false;
      const r=guestAuthDialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){
        guestAuthDialog.close();
      }
    });
  }
}

function openGuestAuthPrompt(offerInfo){
  if(!guestAuthDialog){location.href='register.php';return;}
  const offerEl=guestAuthDialog.querySelector('#guest-auth-offer');
  const msgEl=guestAuthDialog.querySelector('#guest-auth-message');
  if(offerEl){
    const parts=[];
    if(offerInfo&&offerInfo.title)parts.push(offerInfo.title);
    if(offerInfo&&offerInfo.providerName)parts.push(`with ${offerInfo.providerName}`);
    if(offerInfo&&typeof offerInfo.price==='number')parts.push(money(offerInfo.price));
    if(parts.length){
      offerEl.textContent=parts.join(' · ');
      offerEl.hidden=false;
    }else{
      offerEl.textContent='';
      offerEl.hidden=true;
    }
  }
  if(msgEl){
    msgEl.textContent='Create a free Planify account to book this offer and connect with other users.';
  }
  if(guestAuthDialog.open)return;
  if(typeof guestAuthDialog.showModal==='function'){
    guestAuthDialog.showModal();
  }else{
    guestAuthDialog.setAttribute('open','');
  }
}

const AVAILABILITY_WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const AVAILABILITY_WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatOfferHoursSummary(rows){
  if(!Array.isArray(rows)||!rows.length)return '';
  const byDow=new Map();
  rows.forEach(row=>{
    const dow=Number(row.day_of_week);
    if(!Number.isInteger(dow)||dow<0||dow>6)return;
    const start=normalizeAvailabilityTime(row.start_time,'');
    const end=normalizeAvailabilityTime(row.end_time,'');
    if(!start||!end)return;
    if(!byDow.has(dow))byDow.set(dow,[]);
    byDow.get(dow).push(`${start}–${end}`);
  });
  const parts=[];
  AVAILABILITY_WEEKDAY_ORDER.forEach(dow=>{
    const blocks=byDow.get(dow);
    if(blocks&&blocks.length)parts.push(`${AVAILABILITY_WEEKDAY_SHORT[dow]} ${blocks.join(', ')}`);
  });
  return parts.join(' · ');
}

async function loadOffers(){
  const grid=document.querySelector('#offer-grid');
  const empty=document.querySelector('#empty-offers');
  if(!grid)return;
  try{
    const res=await fetch('services.php',{credentials:'same-origin'});
    if(res.status===401){grid.innerHTML='';empty.hidden=false;return;}
    const data=await res.json();
    if(!data.success){showToast(data.message||'Could not load the offers');return;}
    OFFERS=data.offers||[];
    renderOffers();
    // the Book A Meeting grid reads the same published rows as the Offers page
    renderProviders(filteredProviders());
  }catch(err){
    if(grid&&!grid.children.length){grid.innerHTML='';empty.hidden=false;}
  }
}

function renderOffers(){
  const grid=document.querySelector('#offer-grid');
  const empty=document.querySelector('#empty-offers');
  const emptyText=document.querySelector('#empty-offers-text');
  if(!grid)return;

  let list=OFFERS.slice();
  if(offerChip==='published')list=list.filter(o=>o.status==='published');
  else if(offerChip==='draft')list=list.filter(o=>o.mine&&o.status!=='published');
  else list=list.filter(o=>o.status==='published'||o.mine);

  const count=document.querySelector('#offer-count');
  if(count){
    const published=OFFERS.filter(o=>o.status==='published').length;
    count.textContent=published||'';
    count.hidden=!published;
  }

  if(!list.length){
    grid.innerHTML='';
    empty.hidden=false;
    if(emptyText){
      emptyText.textContent=offerChip==='draft'
        ? 'Drafts you save are private until you publish them.'
        : (AUTH.permissions&&AUTH.permissions.manageOffers)
          ? 'Publish your first offer and it appears here for everyone to book.'
          : 'When someone publishes an offer it shows up here.';
    }
    return;
  }
  empty.hidden=true;

  grid.innerHTML=list.map(o=>{
    const draft=o.status!=='published';
    const stars=o.avgScore!==null?o.avgScore.toFixed(1):'—';
    const hoursSummary=formatOfferHoursSummary(o.availability);
    let actions='';
    if(o.mine&&AUTH.permissions&&AUTH.permissions.manageOffers){
      actions=`<div class="offer-actions">
        ${draft?`<button type="button" class="primary-button" data-offer-publish="${o.id}">Publish</button>`:`<button type="button" class="secondary-button" data-offer-unpublish="${o.id}">Unpublish</button>`}
        <button type="button" class="secondary-button" data-offer-remove="${o.id}">Remove</button>
      </div>`;
    }else if(!o.mine&&AUTH.authenticated&&AUTH.permissions&&AUTH.permissions.book){
      actions=`<div class="offer-actions"><button type="button" class="primary-button" data-offer-book="${o.id}">Book · ${money(o.price)}</button><button type="button" class="secondary-button" data-offer-message="${o.providerId}" data-service-id="${o.id}"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg> Message</button></div>`;
    }else if(!AUTH.authenticated&&!draft){
      actions=`<div class="offer-actions"><button type="button" class="primary-button" data-offer-book="${o.id}">Book · ${money(o.price)}</button></div>`;
    }
    return `<article class="offer-card ${draft?'draft':''}">
      <span class="offer-badge ${draft?'draft':'published'}">${draft?'Draft':'Published'}</span>
      <div class="offer-top"><h3>${escapeHTML(o.title)}</h3><span class="offer-price">${money(o.price)}<small>${o.bookingMode==='Auto-confirm'?'Instant':'On approval'}</small></span></div>
      <p>${escapeHTML(o.description)}</p>
      <div class="offer-provider">
        <span class="avatar">${escapeHTML(o.provider.initials)}</span>
        <span><strong>${escapeHTML(o.provider.name)}</strong>${o.provider.verified?' ✓':''}<br>@${escapeHTML(o.provider.username)}</span>
      </div>
      ${hoursSummary?`<div class="offer-hours"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><span>${escapeHTML(hoursSummary)}</span></div>`:''}
      <div class="offer-meta">
        <span class="rating"><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg>${stars}</span>
        <span>${o.ratingCount} rating${o.ratingCount===1?'':'s'}</span>
        <span>${o.bookings} booked</span>
      </div>
      ${actions}
    </article>`;
  }).join('');
}

function escapeHTML(s){
  return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

const offerChips=document.querySelector('#offer-chips');
if(offerChips){
  offerChips.addEventListener('click',e=>{
    const b=e.target.closest('[data-offer-chip]');
    if(!b)return;
    offerChip=b.dataset.offerChip;
    offerChips.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));
    renderOffers();
  });
}

const newOfferBtn=document.querySelector('#new-offer');
if(newOfferBtn){
  newOfferBtn.addEventListener('click',()=>{
    document.querySelector('#offer-form').reset();
    openModal('#offer-modal');
  });
}

const offerForm=document.querySelector('#offer-form');
if(offerForm){
  offerForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const payload={
      title:document.querySelector('#offer-title').value.trim(),
      description:document.querySelector('#offer-description').value.trim(),
      price:parseFloat(document.querySelector('#offer-price').value)||0,
      bookingMode:document.querySelector('#offer-mode').value,
      status:document.querySelector('#offer-draft').checked?'draft':'published'
    };
    try{
      const res=await fetch('services.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify(payload)});
      const data=await res.json().catch(()=>({}));
      if(!res.ok){showToast(data.message||'Could not save the offer');return;}
      closeModals();
      showToast(payload.status==='draft'?'Offer saved as draft':'Offer published');
      loadOffers();
    }catch(err){showToast('Could not reach the server');}
  });
}

const offerGrid=document.querySelector('#offer-grid');
if(offerGrid){
  offerGrid.addEventListener('click',async e=>{
    const pub=e.target.closest('[data-offer-publish]');
    const unp=e.target.closest('[data-offer-unpublish]');
    const rm=e.target.closest('[data-offer-remove]');
    const book=e.target.closest('[data-offer-book]');
    const msgBtn=e.target.closest('[data-offer-message]');
    if(pub)return setStatusOffer(pub.dataset.offerPublish,'published','Offer published');
    if(unp)return setStatusOffer(unp.dataset.offerUnpublish,'draft','Offer moved back to drafts');
    if(msgBtn&&window.PlanifyChat){
      return window.PlanifyChat.startWithUser(Number(msgBtn.dataset.offerMessage),{serviceId:Number(msgBtn.dataset.serviceId)||null});
    }
    if(rm){
      const ok=await holdToConfirm({
        title:'Remove this offer?',
        message:'This deletes the offer permanently — once it is gone there is no undo. Hold the button to confirm.',
        confirmLabel:'Hold to remove'
      });
      if(!ok)return;
      try{
        const res=await fetch('services.php',{method:'DELETE',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({id:Number(rm.dataset.offerRemove)})});
        const data=await res.json().catch(()=>({}));
        if(!res.ok){showToast(data.message||'Could not remove the offer');return;}
        showToast('Offer removed');loadOffers();
      }catch(err){showToast('Could not reach the server');}
      return;
    }
    if(book)openBookingDialog(book.dataset.offerBook);
  });
}

async function setStatusOffer(id,status,msg){
  try{
    const res=await fetch('services.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({id:Number(id),status})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){showToast(data.message||'Could not update the offer');return;}
    showToast(msg);loadOffers();
  }catch(err){showToast('Could not reach the server');}
}

function formatProviderAvailabilityHint(rows){
  if(!Array.isArray(rows) || !rows.length){
    return 'This provider has no active weekly availability published right now. Final slot eligibility is verified when you book.';
  }
  const byDow = new Map();
  rows.forEach(row => {
    const dow = Number(row.day_of_week);
    if(!Number.isInteger(dow) || dow < 0 || dow > 6) return;
    const start = normalizeAvailabilityTime(row.start_time, '');
    const end = normalizeAvailabilityTime(row.end_time, '');
    if(!start || !end) return;
    if(!byDow.has(dow)) byDow.set(dow, []);
    byDow.get(dow).push(`${start}–${end}`);
  });
  const parts = [];
  AVAILABILITY_WEEKDAY_ORDER.forEach(dow => {
    const blocks = byDow.get(dow);
    if(blocks && blocks.length){
      parts.push(`${AVAILABILITY_WEEKDAY_SHORT[dow]} ${blocks.join(', ')}`);
    }
  });
  if(!parts.length){
    return 'This provider has no active weekly availability published right now. Final slot eligibility is verified when you book.';
  }
  return `Provider weekly hours: ${parts.join(' · ')}. Final slot eligibility is verified when you book.`;
}

/* Booking an offer: pick a date/time in an in-app prompt modal */
async function openBookingDialog(serviceId){
  const offer=OFFERS.find(o=>o.id===Number(serviceId));
  if(!offer)return;
  if(!AUTH.authenticated){
    openGuestAuthPrompt({
      title:offer.title,
      providerName:offer.provider&&offer.provider.name,
      price:offer.price
    });
    return;
  }
  const providerId=Number(offer.providerId ?? offer.provider_id ?? (offer.provider && offer.provider.id));
  const initialHint=!isSignedIn()
    ? 'Sign in to view this provider’s weekly availability.'
    : (Number.isInteger(providerId) && providerId > 0)
      ? 'Checking provider weekly availability…'
      : 'Provider availability is unavailable right now. Final slot eligibility is verified when you book.';
  const when=await askPrompt({
    eyebrow:'Booking',
    title:`Book “${offer.title}”`,
    message:'Enter the date and time as YYYY-MM-DD HH:MM.',
    hint:initialHint,
    onOpen:wrap=>{
      if(!isSignedIn()||!Number.isInteger(providerId)||providerId<1)return;
      const hintEl=wrap.querySelector('[data-ask-hint]');
      if(!hintEl)return;
      watchBookingConflicts(wrap);
      availabilityApi('GET',null,`?provider_id=${encodeURIComponent(providerId)}`)
        .then(({ok,status,data})=>{
          if(!wrap.isConnected||!hintEl.isConnected)return;
          if(status===401){
            hintEl.textContent='Sign in to view this provider’s weekly availability.';
            return;
          }
          if(!ok||!Array.isArray(data.availability)){
            hintEl.textContent='Could not load provider availability right now. You can still submit a time — the server will verify eligibility.';
            return;
          }
          hintEl.textContent=formatProviderAvailabilityHint(data.availability);
        })
        .catch(()=>{
          if(!wrap.isConnected||!hintEl.isConnected)return;
          hintEl.textContent='Could not load provider availability right now. You can still submit a time — the server will verify eligibility.';
        });
    },
    label:'Date and time',
    value:new Date(Date.now()+86400000).toISOString().slice(0,10)+' 10:00',
    placeholder:'YYYY-MM-DD HH:MM',
    confirmLabel:'Book'
  });
  if(when===null)return;
  bookOffer(serviceId,when.trim());
}

const APPOINTMENT_API='../controllers/AppointmentController.php';

async function appointmentApi(method='GET',payload=null,query=''){
  const opts={method,credentials:'same-origin'};
  if(method!=='GET'){
    opts.headers=csrfHeaders(payload!==null?{'Content-Type':'application/json'}:{});
    if(payload!==null)opts.body=JSON.stringify(payload);
  }
  const res=await fetch(APPOINTMENT_API+query,opts);
  const data=await res.json().catch(()=>({}));
  return {ok:res.ok&&Boolean(data.success),status:res.status,data};
}

function appointmentFromApi(row,side){
  const other=side==='client'?(row.provider||{}):(row.student||{});
  return {
    id:Number(row.id??row.appointments_id),
    serviceId:Number(row.service_id),
    title:row.title||'',
    price:Number(row.price||0),
    when:row.appointment_datetime||'',
    status:row.status||'pending',
    created:row.date_created_appointment||'',
    other:{
      id:Number((other.id??(side==='client'?row.provider_id:row.student_id))||0),
      username:other.username||'',
      name:other.name||other.username||''
    },
    side
  };
}

let bookingInFlight=false;
/* Books one offer through appointments.php. Returns true only when the
   server accepted it, so a caller can gate a receipt on real success. */
async function bookOffer(serviceId,when){
  if(!AUTH.authenticated){
    openGuestAuthPrompt();
    return false;
  }
  if(bookingInFlight)return false;
  bookingInFlight=true;
  try{
    const {ok,status,data}=await appointmentApi('POST',{
      action:'create',
      service_id:Number(serviceId),
      appointment_datetime:when
    });
    if(status===401){showToast(data.message||'Please sign in to book an appointment');return false;}
    if(!ok){showToast(data.message||'Could not book that');return false;}
    showToast(data.status==='pending'?'Booking requested — the provider will confirm':'Appointment booked');
    loadOffers();
    loadBookings();
    return true;
  }catch(err){
    showToast('Could not reach the server');
    return false;
  }finally{
    bookingInFlight=false;
  }
}

/* ============================================================
   BOOKINGS — the appointments behind every offer
   ============================================================ */
const APPT_STATUS={
  pending:{label:'Awaiting approval',cls:'pending'},
  confirmed:{label:'Confirmed',cls:'confirmed'},
  completed:{label:'Completed',cls:'completed'},
  cancelled:{label:'Cancelled',cls:'cancelled'}
};

function apptRow(a){
  const st=APPT_STATUS[a.status]||{label:a.status,cls:''};
  const when=new Date(a.when.replace(' ','T'));
  const whenText=isNaN(when)?a.when:when.toLocaleString('en-GB',{
    weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'
  });
  const other=a.side==='client'?a.other.name:a.other.name;
  const whenMs=isNaN(when)?0:when.getTime();
  const past=whenMs>0&&whenMs<Date.now();
  const reviewable=a.side==='client'&&a.status==='confirmed'&&past;
  let buttons='';
  if(a.side==='provider'&&a.status==='pending'){
    buttons+=`<button type="button" class="primary-button" data-appt-confirm="${a.id}">Confirm</button>`;
  }
  if(a.status==='pending'||a.status==='confirmed'){
    buttons+=`<button type="button" class="secondary-button" data-appt-cancel="${a.id}">Cancel</button>`;
  }
  if(reviewable){
    const score=RATED.get(a.serviceId);
    buttons+=score
      ? `<span class="appt-rated" title="You rated this ${score} out of 5">Rated ${score}/5</span>`
      : `<button type="button" class="primary-button" data-appt-review="${a.serviceId}">Leave a review</button>`;
  }
  if(a.other&&a.other.id>0){
    buttons+=`<button type="button" class="secondary-button" data-appt-message="${a.other.id}" data-booking-id="${a.id}" data-service-id="${a.serviceId}">Message</button>`;
  }
  return `<div class="appt-row">
    <div class="appt-main">
      <strong>${escapeHTML(a.title)}</strong>
      <small>${escapeHTML(other)} · ${escapeHTML(whenText)} · ${money(a.price)}</small>
    </div>
    <span class="appt-status ${st.cls}">${escapeHTML(st.label)}</span>
    ${buttons?`<div class="appt-actions">${buttons}</div>`:''}
  </div>`;
}

async function loadBookings(){
  const panel=document.querySelector('#bookings-panel');
  if(!panel||!AUTH.authenticated)return;
  try{
    const {ok,status,data}=await appointmentApi('GET');
    if(status===401||status===403||!ok)return;
    const mine=(data.asClient||[]).map(r=>appointmentFromApi(r,'client'));
    const theirs=(data.asProvider||[]).map(r=>appointmentFromApi(r,'provider'));
    // cache the raw rows so the Book page can grey out hours that clash
    MY_APPOINTMENTS=[...(data.asClient||[]),...(data.asProvider||[])].map(r=>{
      const when=String(r.appointment_datetime||'');
      return {date:when.slice(0,10),time:when.slice(11,16),status:String(r.status||'pending'),title:String(r.title||'')};
    });
    // a confirmed meeting in the past can be reviewed — learn which were
    if((data.asClient||[]).some(r=>r.status==='confirmed'))await loadMyRatings();
    // the agenda, calendar and reminders read these — real bookings only
    syncMeetingsFromAppointments([...mine,...theirs]);
    renderShareCard();
    panel.hidden=!(mine.length||theirs.length);
    const fill=(id,list,emptyText)=>{
      const box=document.querySelector(id);
      if(!box)return;
      box.innerHTML=list.length?list.map(apptRow).join(''):`<p class="appt-empty">${emptyText}</p>`;
    };
    fill('#bookings-as-client',mine,'Nothing booked yet — pick an offer above.');
    fill('#bookings-as-provider',theirs,'No one has booked your offers yet.');
    renderBookingSummary();
  }catch(err){/* offline — the panel stays hidden */}
}

/* What this account has already reviewed: service_id -> score. */
async function loadMyRatings(){
  try{
    const res=await fetch('ratings.php?mine=1',{credentials:'same-origin'});
    if(!res.ok)return;
    const data=await res.json().catch(()=>({}));
    if(Array.isArray(data.mine)){
      RATED=new Map(data.mine.map(r=>[Number(r.service_id),Number(r.score)]));
    }
  }catch(err){/* reviews are a nicety — the panel works without them */}
}

const bookingsPanel=document.querySelector('#bookings-panel');
if(bookingsPanel){
  bookingsPanel.addEventListener('click',async e=>{
    const confirmBtn=e.target.closest('[data-appt-confirm]');
    const cancelBtn=e.target.closest('[data-appt-cancel]');
    const msgBtn=e.target.closest('[data-appt-message]');
    const reviewBtn=e.target.closest('[data-appt-review]');
    if(msgBtn&&window.PlanifyChat){
      return window.PlanifyChat.startWithUser(Number(msgBtn.dataset.apptMessage),{
        bookingId:Number(msgBtn.dataset.bookingId)||null,
        serviceId:Number(msgBtn.dataset.serviceId)||null
      });
    }
    if(confirmBtn)return apptAction({action:'confirm',id:Number(confirmBtn.dataset.apptConfirm)},'Booking confirmed');
    if(cancelBtn){
      const ok=await holdToConfirm({
        title:'Cancel this appointment?',
        message:'The slot frees up for the other person straight away. Hold the button to confirm.',
        confirmLabel:'Hold to cancel'
      });
      if(!ok)return;
      return apptAction({action:'cancel',id:Number(cancelBtn.dataset.apptCancel)},'Appointment cancelled');
    }
    if(reviewBtn)return reviewMeeting(Number(reviewBtn.dataset.apptReview));
  });
}

const apptActionInFlight=new Set();
async function apptAction(payload,msg){
  const key=String(payload&&payload.id||'');
  if(key&&apptActionInFlight.has(key))return;
  if(key)apptActionInFlight.add(key);
  try{
    const {ok,status,data}=await appointmentApi('POST',payload);
    if(status===401){showToast(data.message||'Please sign in again');return;}
    if(!ok){showToast(data.message||'Could not update the appointment');return;}
    showToast(msg);
    loadBookings();
    loadOffers();
  }catch(err){
    showToast('Could not reach the server');
  }finally{
    if(key)apptActionInFlight.delete(key);
  }
}

/* Post-meeting review: stars plus an optional comment, posted to
   ratings.php. The score lives in the ask-prompt's number input (a real,
   keyboard-reachable control) and the stars mirror it both ways. */
async function reviewMeeting(serviceId){
  const offer=OFFERS.find(o=>o.id===Number(serviceId));
  let comment='';
  const answer=await askPrompt({
    eyebrow:'Review',
    title:`How was “${offer?offer.title:'this meeting'}”?`,
    message:'Your review shows on the offer for the next person who looks.',
    label:'Score (1–5)',
    field:'number',
    value:'5',
    min:1,
    max:5,
    confirmLabel:'Post review',
    onOpen:wrap=>{
      const input=wrap.querySelector('#ask-input');
      const hint=wrap.querySelector('[data-ask-hint]');
      if(!input||!hint)return;
      const syncStars=n=>{
        hint.querySelectorAll('.star-btn').forEach(b=>{
          const star=Number(b.dataset.star);
          b.classList.toggle('on',star<=n);
          b.setAttribute('aria-pressed',String(star===n));
        });
      };
      hint.hidden=false;
      hint.innerHTML=`<span class="star-row" role="group" aria-label="Score out of five">${[1,2,3,4,5].map(n=>`<button type="button" class="star-btn" data-star="${n}" aria-label="${n} out of 5"><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg></button>`).join('')}</span>`;
      syncStars(Number(input.value)||5);
      const ta=document.createElement('textarea');
      ta.id='review-comment';
      ta.rows=3;
      ta.placeholder='What stood out? (optional)';
      ta.setAttribute('aria-label','Your comment (optional)');
      hint.insertAdjacentElement('afterend',ta);
      ta.addEventListener('input',()=>{comment=ta.value;});
      hint.addEventListener('click',e=>{
        const star=e.target.closest('[data-star]');
        if(!star)return;
        input.value=star.dataset.star;
        syncStars(Number(star.dataset.star));
      });
      input.addEventListener('input',()=>syncStars(Math.min(5,Math.max(1,Number(input.value)||1))));
    }
  });
  if(answer===null)return;
  const score=Number(answer);
  if(!Number.isInteger(score)||score<1||score>5){showToast('Enter a whole number from 1 to 5');return;}
  submitRating(serviceId,score,comment.trim());
}

async function submitRating(serviceId,score,comment=''){
  try{
    const res=await fetch('ratings.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({serviceId:Number(serviceId),score,comment})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){showToast(data.message||'Could not save your review');return;}
    RATED.set(Number(serviceId),score);
    showToast(`Review posted — average ${data.average}`);
    loadOffers();
    loadBookings();
    // The rating may have changed this account's role.
    try{
      const st=await fetch('session-status.php',{credentials:'same-origin'}).then(r=>r.json());
      if(st && st.csrfToken)setCsrfToken(st.csrfToken);
      if(st.authenticated){
        AUTH.role=st.role;AUTH.roleKey=st.roleKey;AUTH.permissions=st.permissions;
        document.documentElement.dataset.role=st.roleKey;
        syncRoleUI();syncUserMenu();
      }
    }catch(err){/* role refresh is best-effort */}
  }catch(err){showToast('Could not reach the server');}
}

/* ============================================================
   MESSAGES — Bridge to real-time chat engine (assets/js/chat.js)
   ============================================================ */
window.PlanifyApp={
  getAuth:()=>AUTH,
  csrfHeaders:(extra)=>csrfHeaders(extra),
  showToast:(msg,undo)=>showToast(msg,undo),
  escapeHTML:(s)=>escapeHTML(s),
  openModal:(id)=>openModal(id),
  closeModals:()=>closeModals(),
  holdToConfirm:(opts)=>holdToConfirm(opts),
  navigateToMessages:()=>{
    if(location.hash!=='#messages')location.hash='#messages';
    else route();
  },
  pushChatNotification:(title,sub)=>{
    reminderFeed.unshift({icon:'#i-chat',tone:'violet',title,sub});
    if(reminderFeed.length>20)reminderFeed.length=20;
    saveReminderFeed();
    notifUnread=true;
    renderNotifications();
  },
  renderMentionBar:(count)=>renderMentionBar(count)
};

async function loadConversations(){
  if(window.PlanifyChat&&typeof window.PlanifyChat.boot==='function'){
    return window.PlanifyChat.boot();
  }
}

/* ============================================================
   COLLABORATION — shared lists, task comments, mentions, badges
   (groups.php · task-comments.php · messages.php · badges.php)
   ============================================================ */

/* ---- shared lists: the bar above the board + the task modal's select ---- */
async function loadGroups(){
  /* never rejects: boot and handlers fire it without a catch */
  try{
    const bar=document.querySelector('#shared-bar');
    if(!AUTH.authenticated){if(bar)bar.hidden=true;populateGroupSelect();return;}
    const res=await fetch('groups.php',{credentials:'same-origin'});
    if(res.status===401){if(bar)bar.hidden=true;return;}
    const data=await res.json().catch(()=>({}));
    if(!data.success)return;
    GROUPS=data.groups||[];
    if(sharedFilter!==null&&!GROUPS.some(g=>g.id===sharedFilter))sharedFilter=null;
    renderSharedBar();
    populateGroupSelect();
  }catch(err){/* offline — the bar keeps its last known state */}
}

function renderSharedBar(){
  const bar=document.querySelector('#shared-bar');
  const chips=document.querySelector('#shared-chips');
  if(!bar||!chips)return;
  bar.hidden=!AUTH.authenticated;
  chips.innerHTML=GROUPS.map(g=>{
    const on=sharedFilter===g.id;
    return `<span class="shared-chip${on?' on':''}"><button type="button" data-group-chip="${g.id}" aria-pressed="${on}">${escapeHTML(g.name)}<small>${g.members.length}</small></button><button type="button" class="chip-gear" data-group-manage="${g.id}" aria-label="Manage ${escapeHTML(g.name)}"><svg class="ico" aria-hidden="true"><use href="#i-settings"/></svg></button></span>`;
  }).join('');
}

function populateGroupSelect(){
  const field=document.querySelector('#new-task-group-field');
  const sel=document.querySelector('#new-task-group');
  if(!field||!sel)return;
  field.hidden=!AUTH.authenticated;
  if(!AUTH.authenticated)return;
  const keep=sel.value;
  sel.innerHTML='<option value="">Just me</option>'+GROUPS.map(g=>`<option value="${g.id}">${escapeHTML(g.name)}</option>`).join('');
  if([...sel.options].some(o=>o.value===keep))sel.value=keep;
}

const sharedChipsEl=document.querySelector('#shared-chips');
if(sharedChipsEl){
  sharedChipsEl.addEventListener('click',e=>{
    const gear=e.target.closest('[data-group-manage]');
    if(gear){
      const g=GROUPS.find(x=>x.id===Number(gear.dataset.groupManage));
      if(g)openGroupManage(g);
      return;
    }
    const chip=e.target.closest('[data-group-chip]');
    if(chip){
      const id=Number(chip.dataset.groupChip);
      sharedFilter=sharedFilter===id?null:id;
      renderSharedBar();
      renderTasks();
      const g=GROUPS.find(x=>x.id===sharedFilter);
      showToast(g?`Board filtered to “${g.name}”`:'Showing every task');
    }
  });
}

const newListBtn=document.querySelector('#new-list-btn');
if(newListBtn){
  newListBtn.addEventListener('click',()=>{
    const form=document.querySelector('#group-create-form');
    const manage=document.querySelector('#group-manage');
    if(form)form.hidden=false;
    if(manage)manage.hidden=true;
    const eyebrow=document.querySelector('#group-modal-eyebrow');
    if(eyebrow)eyebrow.textContent='Shared list';
    const title=document.querySelector('#group-modal-title');
    if(title)title.textContent='New list';
    const input=document.querySelector('#group-name-input');
    if(input)input.value='';
    openModal('#group-modal');
    if(input)input.focus();
  });
}

const groupCreateForm=document.querySelector('#group-create-form');
if(groupCreateForm){
  groupCreateForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const input=document.querySelector('#group-name-input');
    const name=((input&&input.value)||'').trim();
    if(!name)return;
    try{
      const res=await fetch('groups.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'create',name})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){showToast(data.message||'Could not create the list');return;}
      closeModals();
      showToast(data.message||'List created');
      await loadGroups();
      syncBadges(true);
    }catch(err){showToast('Could not reach the server');}
  });
}

function openGroupManage(g){
  groupManageId=g.id;
  const form=document.querySelector('#group-create-form');
  const manage=document.querySelector('#group-manage');
  if(form)form.hidden=true;
  if(manage)manage.hidden=false;
  const eyebrow=document.querySelector('#group-modal-eyebrow');
  if(eyebrow)eyebrow.textContent=g.mine?'Your list':'Shared list';
  const title=document.querySelector('#group-modal-title');
  if(title)title.textContent=g.name;
  const hint=document.querySelector('#group-manage-hint');
  if(hint)hint.textContent=g.mine?'You own this list — invite classmates, or disband it when the term ends.':'Members share every card on this list. Leave it any time.';
  renderGroupMembers(g);
  const leave=document.querySelector('#group-leave-btn');
  if(leave)leave.hidden=g.mine;
  const disband=document.querySelector('#group-disband-btn');
  if(disband)disband.hidden=!g.mine;
  const inviteForm=document.querySelector('#group-invite-form');
  if(inviteForm)inviteForm.hidden=false;
  const inviteInput=document.querySelector('#group-invite-input');
  if(inviteInput)inviteInput.value='';
  openModal('#group-modal');
}

function renderGroupMembers(g){
  const ul=document.querySelector('#group-members');
  if(!ul)return;
  ul.innerHTML=g.members.map(m=>{
    const name=m.name||m.username||'Member';
    const initials=name.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
    return `<li><span class="avatar">${escapeHTML(initials)}</span><span class="gm-body"><strong>${escapeHTML(name)}</strong>${m.username?`<small>@${escapeHTML(m.username)}</small>`:''}</span>${m.id===g.ownerId?'<span class="gm-owner">Owner</span>':''}</li>`;
  }).join('');
}

const groupInviteForm=document.querySelector('#group-invite-form');
if(groupInviteForm){
  groupInviteForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const input=document.querySelector('#group-invite-input');
    const username=((input&&input.value)||'').trim();
    if(!username||!groupManageId)return;
    try{
      const res=await fetch('groups.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'invite',groupId:groupManageId,username})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){showToast(data.message||'Could not invite that account');return;}
      showToast(data.message||'Invited');
      if(input)input.value='';
      await loadGroups();
      const g=GROUPS.find(x=>x.id===groupManageId);
      if(g)renderGroupMembers(g);
    }catch(err){showToast('Could not reach the server');}
  });
}

/* leave and disband both rebuild the bar and re-pull the board, because
   the cards on that list stop being visible the moment membership ends */
async function groupAction(action,failLabel){
  if(!groupManageId)return;
  const target=groupManageId;
  try{
    const res=await fetch('groups.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action,groupId:target})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success){showToast(data.message||failLabel);return;}
    closeModals();
    showToast(data.message||'Done');
    if(sharedFilter===target)sharedFilter=null;
    groupManageId=null;
    await loadGroups();
    await loadTasksFromDatabase();
  }catch(err){showToast('Could not reach the server');}
}
document.querySelector('#group-leave-btn')?.addEventListener('click',()=>groupAction('leave','Could not leave the list'));
document.querySelector('#group-disband-btn')?.addEventListener('click',()=>groupAction('disband','Could not disband the list'));

/* ---- the discussion attached to one task (task-comments.php) ---- */
function openComments(task){
  commentsTask=task;
  const title=document.querySelector('#comments-title');
  if(title)title.textContent=task.title||'Comments';
  clearPendingCommentFile();
  const bodyEl=document.querySelector('#comment-body');
  if(bodyEl)bodyEl.value='';
  const form=document.querySelector('#comment-form');
  if(form)form.hidden=!AUTH.authenticated;
  const list=document.querySelector('#comments-list');
  if(list)list.innerHTML=AUTH.authenticated?'<p class="comments-empty">Loading the discussion…</p>':'<p class="comments-empty">Sign in to read and join the discussion.</p>';
  openModal('#comments-modal');
  if(AUTH.authenticated)loadComments();
}

async function loadComments(){
  if(!commentsTask||!AUTH.authenticated)return;
  const list=document.querySelector('#comments-list');
  if(!list)return;
  try{
    const res=await fetch(`task-comments.php?taskId=${commentsTask.id}`,{credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success){list.innerHTML=`<p class="comments-empty">${escapeHTML(data.message||'Could not load the discussion.')}</p>`;return;}
    renderComments(data.comments||[]);
  }catch(err){list.innerHTML='<p class="comments-empty">Could not reach the server.</p>';}
}

function commentTime(at){
  const t=new Date(String(at||'').replace(' ','T'));
  if(isNaN(t))return '';
  const now=new Date();
  return t.toDateString()===now.toDateString()
    ? t.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})
    : t.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
}

function renderComments(comments){
  const list=document.querySelector('#comments-list');
  if(!list)return;
  if(!comments.length){list.innerHTML='<p class="comments-empty">No comments yet — start the discussion.</p>';return;}
  list.innerHTML=comments.map(c=>{
    const who=(c.author&&(c.author.name||c.author.username))||'Member';
    const initials=who.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
    const body=c.body?`<p class="comment-text">${escapeHTML(c.body)}</p>`:'';
    const attach=c.attachment?`<a class="comment-attach" href="${escapeHTML(c.attachment.url)}" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#i-copy"/></svg>${escapeHTML(c.attachment.name)}</a>`:'';
    const del=c.mine?`<button type="button" class="comment-del" data-comment-del="${c.id}" aria-label="Delete comment"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg></button>`:'';
    return `<div class="comment-item${c.mine?' mine':''}"><span class="avatar">${escapeHTML(initials)}</span><div class="comment-body"><p class="comment-meta"><strong>${escapeHTML(who)}</strong>${c.author&&c.author.username?`<span>@${escapeHTML(c.author.username)}</span>`:''}<time>${commentTime(c.at)}</time></p>${body}${attach}</div>${del}</div>`;
  }).join('');
}

const commentForm=document.querySelector('#comment-form');
if(commentForm){
  commentForm.addEventListener('submit',async e=>{
    e.preventDefault();
    if(!commentsTask||!AUTH.authenticated)return;
    const bodyEl=document.querySelector('#comment-body');
    const body=((bodyEl&&bodyEl.value)||'').trim();
    let attachment=null;
    if(pendingCommentFile){
      attachment=await fileToAttachment(pendingCommentFile);
      if(!attachment)return;
    }
    if(!body&&!attachment){showToast('Write something first');return;}
    const submit=commentForm.querySelector('button[type="submit"]');
    if(submit)submit.disabled=true;
    try{
      const res=await fetch('task-comments.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({taskId:commentsTask.id,body,attachment})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){showToast(data.message||'Could not post that comment');return;}
      if(bodyEl)bodyEl.value='';
      clearPendingCommentFile();
      const task=tasks.find(t=>t.id===commentsTask.id);
      if(task)task.comments=Number(task.comments||0)+1;
      await loadComments();
      syncBadges(true);
    }catch(err){showToast('Could not reach the server');}
    finally{if(submit)submit.disabled=false;}
  });
}

const commentFileInput=document.querySelector('#comment-file-input');
const commentAttachBtn=document.querySelector('#comment-attach-btn');
if(commentAttachBtn&&commentFileInput)commentAttachBtn.addEventListener('click',()=>commentFileInput.click());
if(commentFileInput){
  commentFileInput.addEventListener('change',()=>{
    const file=commentFileInput.files&&commentFileInput.files[0];
    if(!file)return;
    if(!/\.(png|jpe?g|gif|webp|pdf|txt|csv|md)$/i.test(file.name)){showToast('Attach an image, PDF, text or CSV file');commentFileInput.value='';return;}
    if(file.size>5*1024*1024){showToast('Keep attachments under 5 MB');commentFileInput.value='';return;}
    pendingCommentFile=file;
    const chip=document.querySelector('#comment-file-chip');
    if(chip){chip.hidden=false;chip.innerHTML=`<span>${escapeHTML(file.name)}</span><button type="button" aria-label="Remove attachment">×</button>`;}
  });
}
const commentFileChip=document.querySelector('#comment-file-chip');
if(commentFileChip)commentFileChip.addEventListener('click',()=>clearPendingCommentFile());
function clearPendingCommentFile(){
  pendingCommentFile=null;
  const input=document.querySelector('#comment-file-input');
  if(input)input.value='';
  const chip=document.querySelector('#comment-file-chip');
  if(chip){chip.hidden=true;chip.textContent='';}
}
async function fileToAttachment(file){
  try{
    const bytes=new Uint8Array(await file.arrayBuffer());
    let binary='';
    const chunk=0x8000;
    for(let i=0;i<bytes.length;i+=chunk)binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
    return {data:btoa(binary),name:file.name};
  }catch(err){
    showToast('That file could not be read');
    return null;
  }
}

const commentsListEl=document.querySelector('#comments-list');
if(commentsListEl){
  commentsListEl.addEventListener('click',async e=>{
    const del=e.target.closest('[data-comment-del]');
    if(!del)return;
    const id=Number(del.dataset.commentDel);
    try{
      const res=await fetch('task-comments.php',{method:'DELETE',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify({id})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){showToast(data.message||'Could not delete that comment');return;}
      const task=commentsTask&&tasks.find(t=>t.id===commentsTask.id);
      if(task&&Number(task.comments)>0)task.comments=Number(task.comments)-1;
      await loadComments();
      showToast('Comment deleted');
    }catch(err){showToast('Could not reach the server');}
  });
}

/* ---- @mentions: the inbox badge, its overlay, the composer's picker ---- */
function renderMentionBar(count){
  const wrap=document.querySelector('#mention-wrap');
  const n=document.querySelector('#mention-count');
  if(!wrap)return;
  if(!AUTH.authenticated||!count){
    wrap.hidden=true;
    if(n)n.textContent='0'; // never leave a stale number behind the hidden bar
    const list=document.querySelector('#mention-list');
    if(list)list.hidden=true;
    return;
  }
  if(n)n.textContent=count;
  wrap.hidden=false;
}

const mentionBarBtn=document.querySelector('#mention-bar');
if(mentionBarBtn){
  mentionBarBtn.addEventListener('click',async()=>{
    const list=document.querySelector('#mention-list');
    if(!list)return;
    if(!list.hidden){list.hidden=true;return;}
    list.innerHTML='<p class="mention-empty">Loading…</p>';
    list.hidden=false;
    try{
      const res=await fetch('messages.php?mentions=1',{credentials:'same-origin'});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){list.innerHTML='<p class="mention-empty">Could not load your mentions.</p>';return;}
      const items=data.mentions||[];
      if(!items.length){list.innerHTML='<p class="mention-empty">No new mentions.</p>';renderMentionBar(0);return;}
      list.innerHTML=items.map(m=>{
        const who=(m.from&&(m.from.name||m.from.username))||'Someone';
        const initials=who.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
        return `<button type="button" class="mention-item" data-mention-thread="${m.from.userId}"><span class="avatar">${escapeHTML(initials)}</span><span class="mi-body"><span class="mi-name">${escapeHTML(who)} <small>@${escapeHTML(m.from.username)}</small></span><span class="mi-text">${escapeHTML(m.body||'')}</span></span></button>`;
      }).join('');
    }catch(err){list.innerHTML='<p class="mention-empty">Could not reach the server.</p>';}
  });
}

const mentionListEl=document.querySelector('#mention-list');
if(mentionListEl){
  mentionListEl.addEventListener('click',async e=>{
    const item=e.target.closest('[data-mention-thread]');
    if(!item)return;
    mentionListEl.hidden=true;
    if(window.PlanifyChat&&typeof window.PlanifyChat.startWithUser==='function'){
      await window.PlanifyChat.startWithUser(Number(item.dataset.mentionThread));
    }
  });
}

const chatInputEl=document.querySelector('#chat-input');
const mentionMenuEl=document.querySelector('#mention-menu');
let mentionQuery=null;
if(chatInputEl&&mentionMenuEl){
  chatInputEl.addEventListener('input',async()=>{
    const caret=chatInputEl.selectionStart??chatInputEl.value.length;
    const m=/@([A-Za-z0-9_]{0,20})$/.exec(chatInputEl.value.slice(0,caret));
    if(!m){mentionMenuEl.hidden=true;mentionQuery=null;return;}
    if(MENTION_PEOPLE===null){
      try{
        const res=await fetch('messages.php?people=1',{credentials:'same-origin'});
        const data=await res.json().catch(()=>({}));
        if(res.ok&&data.success)MENTION_PEOPLE=data.people||[];
      }catch(err){/* retry on next @ input */}
    }
    const q=m[1].toLowerCase();
    const hits=(MENTION_PEOPLE||[]).filter(p=>p.username&&p.username.toLowerCase().includes(q)).slice(0,6);
    if(!hits.length){mentionMenuEl.hidden=true;mentionQuery=null;return;}
    mentionQuery={start:caret-m[1].length-1,end:caret};
    mentionMenuEl.innerHTML=hits.map(p=>{
      const name=p.name||p.username;
      return `<button type="button" role="option" data-mention-user="${escapeHTML(p.username)}"><strong>${escapeHTML(p.username)}</strong><small>${escapeHTML(name)}</small></button>`;
    }).join('');
    mentionMenuEl.hidden=false;
  });
  mentionMenuEl.addEventListener('click',e=>{
    const opt=e.target.closest('[data-mention-user]');
    if(!opt||!mentionQuery)return;
    const user=opt.dataset.mentionUser;
    const v=chatInputEl.value;
    chatInputEl.value=v.slice(0,mentionQuery.start)+'@'+user+' '+v.slice(mentionQuery.end);
    const caret=mentionQuery.start+user.length+2;
    mentionMenuEl.hidden=true;
    mentionQuery=null;
    chatInputEl.focus();
    chatInputEl.setSelectionRange(caret,caret);
    chatInputEl.dispatchEvent(new Event('input',{bubbles:true}));
  });
  chatInputEl.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!mentionMenuEl.hidden){mentionMenuEl.hidden=true;mentionQuery=null;e.stopPropagation();}
  });
  document.addEventListener('click',e=>{
    if(!mentionMenuEl.hidden&&!e.target.closest('#mention-menu')&&e.target!==chatInputEl){
      mentionMenuEl.hidden=true;
      mentionQuery=null;
    }
  });
}

/* ---- badges: one throttled sweep claims everything already true ----
   Never rejects — every caller fires and forgets. Server-checked keys are
   re-derived by the endpoint itself, so a claim can only confirm reality. */
async function syncBadges(force){
  try{
    const shelf=document.querySelector('#badge-shelf');
    if(!shelf||!AUTH.authenticated)return;
    const now=Date.now();
    if(!force&&now-lastBadgeSync<30000)return;
    lastBadgeSync=now;
    const res=await fetch('badges.php',{credentials:'same-origin'});
    if(res.status===401)return;
    const data=await res.json().catch(()=>({}));
    if(!data.success)return;
    const list=data.badges||[];
    const stats=CORE.focusStats(focusDays(),focusSessionCount(),TODAY);
    const qualifies={
      streak_3:stats.streak>=3,
      streak_7:stats.streak>=7,
      streak_30:stats.streak>=30,
      first_task:tasks.length>0,
      board_finished:tasks.length>0&&tasks.filter(t=>!t.groupId).every(t=>t.status==='Completed'),
      list_shared:GROUPS.some(g=>g.mine),
      first_review:RATED.size>0,
      in_the_conversation:tasks.some(t=>Number(t.comments)>0)
    };
    const fresh=[];
    for(const b of list){
      if(b.earned||!qualifies[b.key])continue;
      const body={key:b.key};
      if(typeof b.key==='string'&&b.key.indexOf('streak_')===0)body.days=String(stats.streak);
      try{
        const claim=await fetch('badges.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify(body)});
        const cd=await claim.json().catch(()=>({}));
        if(claim.ok&&cd.success&&!cd.already){b.earned=true;fresh.push(b.label);}
      }catch(err){/* one failed claim never blocks the shelf */}
    }
    BADGES=list;
    renderBadges();
    if(fresh.length)showToast(fresh.length===1?`Badge earned — ${fresh[0]}`:`${fresh.length} badges earned`);
  }catch(err){/* offline: the shelf keeps its last known state */}
}

function renderBadges(){
  const shelf=document.querySelector('#badge-shelf');
  if(!shelf)return;
  if(!AUTH.authenticated||!BADGES.length){shelf.hidden=true;shelf.innerHTML='';return;}
  shelf.hidden=false;
  shelf.innerHTML=BADGES.map(b=>{
    const hint=b.hint?`${b.hint}${b.earned?' · earned':''}`:'Badge';
    return `<span class="badge-chip${b.earned?' earned':''}" title="${escapeHTML(hint)}"><svg class="ico" aria-hidden="true"><use href="#i-badge"/></svg>${escapeHTML(b.label)}</span>`;
  }).join('');
}

/* ============================================================
   MODERATION — creators only (moderation.php)
   ============================================================ */
let MOD_USERS=[];
let modFilter='';

async function loadModeration(){
  if(!(AUTH.permissions&&AUTH.permissions.moderate))return;
  try{
    const res=await fetch('moderation.php',{credentials:'same-origin'});
    if(res.status===401||res.status===403)return;
    const data=await res.json();
    if(!data.success)return;
    MOD_USERS=data.users||[];
    renderModeration(data.audit||[]);
  }catch(err){/* panel stays empty until the server answers */}
}

function renderModeration(audit){
  const rows=document.querySelector('#mod-rows');
  if(!rows)return;

  const stats=document.querySelector('#mod-stats');
  if(stats){
    const banned=MOD_USERS.filter(u=>u.banned).length;
    const verified=MOD_USERS.filter(u=>u.verified).length;
    const providers=MOD_USERS.filter(u=>u.roleKey==='provider'||u.roleKey==='both').length;
    const silent=MOD_USERS.filter(u=>u.silenceDays!==null&&u.silenceDays>=90).length;
    stats.innerHTML=`
      <div class="mod-stat"><strong>${MOD_USERS.length}</strong><span>Total accounts</span></div>
      <div class="mod-stat good"><strong>${verified}</strong><span>Recommended</span></div>
      <div class="mod-stat"><strong>${providers}</strong><span>Providers</span></div>
      <div class="mod-stat ${silent?'warn':''}"><strong>${silent}</strong><span>Inactive 90d+</span></div>
      <div class="mod-stat ${banned?'warn':''}"><strong>${banned}</strong><span>Banned</span></div>`;
  }

  const q=modFilter.toLowerCase();
  const list=MOD_USERS.filter(u=>!q||u.username.toLowerCase().includes(q)||(u.email||'').toLowerCase().includes(q)||(u.name||'').toLowerCase().includes(q));

  const tagFor=u=>{
    const map={client:'client',provider:'provider',both:'both',creator:'creator',guest:'client'};
    const label={client:'Student',provider:'Provider',both:'Student + Provider',creator:'Creator',guest:'—'};
    const k=map[u.roleKey]||'client';
    return `<span class="mod-tag ${k}">${label[u.roleKey]||'—'}</span>`;
  };

  rows.innerHTML=list.map(u=>{
    const initials=(u.name||u.username||'?').split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
    const isCreator=u.roleKey==='creator';
    const silent=u.silenceDays!==null&&u.silenceDays>=90;
    const activity=u.silenceDays===null?'never seen':(u.silenceDays===0?'today':u.silenceDays+'d ago');
    const avg=u.stats.average!==null?u.stats.average.toFixed(1):'—';
    return `<tr data-user-row="${u.id}">
      <td><div class="mod-user"><span class="avatar">${escapeHTML(initials)}</span><span><strong>${escapeHTML(u.name||u.username)}</strong><small>@${escapeHTML(u.username)} · ${escapeHTML(u.email)}</small></span></div></td>
      <td>${tagFor(u)}${u.verified?' <span class="mod-tag verified">Verified</span>':''}</td>
      <td>${u.banned?`<span class="mod-tag banned">Banned</span>`:'<span class="mod-tag client">Active</span>'}</td>
      <td class="mod-activity ${silent?'silent':''}">${activity}</td>
      <td class="mod-numbers"><b>${u.stats.services}</b> offers · <b>${u.stats.ratings}</b> ratings · <b>${avg}</b> avg</td>
      <td class="mod-actions-col"><div class="mod-row-actions">
        ${isCreator?'':`
        <button type="button" class="${u.banned?'good':'danger'}" data-mod="${u.banned?'unban':'ban'}" data-id="${u.id}">${u.banned?'Unban':'Ban'}</button>
        <button type="button" class="good" data-mod="verify" data-id="${u.id}" data-on="${u.verified?0:1}">${u.verified?'Unrecommend':'Recommend'}</button>
        <button type="button" data-mod="role" data-id="${u.id}">Set role</button>`}
      </div></td>
    </tr>`;
  }).join('')||'<tr><td colspan="6" class="mod-audit-empty">No accounts match that search.</td></tr>';

  const auditBox=document.querySelector('#mod-audit-list');
  if(auditBox){
    auditBox.innerHTML=audit.length?audit.map(a=>`
      <div class="audit-row">
        <span class="a-action">${escapeHTML(a.action)}</span>
        <span class="a-note">${escapeHTML(a.creator)}${a.targetUserId?` → user #${a.targetUserId}`:''}${a.note?` — ${escapeHTML(a.note)}`:''}</span>
        <span class="a-when">${escapeHTML(String(a.at||'').slice(0,16))}</span>
      </div>`).join(''):'<div class="mod-audit-empty">No actions logged yet.</div>';
  }
}

const modSearch=document.querySelector('#mod-search');
if(modSearch){
  modSearch.addEventListener('input',()=>{modFilter=modSearch.value;renderModeration([]);});
}

const modRows=document.querySelector('#mod-rows');
if(modRows){
  modRows.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-mod]');
    if(!btn)return;
    const id=Number(btn.dataset.id);
    const kind=btn.dataset.mod;
    let payload=null;

    if(kind==='ban'){
      const reason=await askPrompt({
        eyebrow:'Moderation',
        title:'Ban this account',
        message:'The member sees this reason on their account.',
        label:'Reason',
        value:'Suspended by a creator',
        confirmLabel:'Ban account'
      });
      if(reason===null)return;
      payload={action:'ban',userId:id,reason};
    }else if(kind==='unban'){
      payload={action:'unban',userId:id};
    }else if(kind==='verify'){
      payload={action:'verify',userId:id,on:btn.dataset.on==='1'};
    }else if(kind==='role'){
      const roles={'1':'Student','2':'Service provider','3':'Student & Service provider','4':'Creator'};
      const chosen=await askPrompt({
        eyebrow:'Moderation',
        title:'Change role',
        message:'Pick the new role for this account.',
        label:'Role',
        field:'select',
        value:'1',
        options:Object.keys(roles).map(k=>({value:k,label:roles[k]})),
        confirmLabel:'Apply role'
      });
      if(chosen===null)return;
      if(!roles[chosen]){showToast('Pick 1, 2, 3 or 4');return;}
      payload={action:'role',userId:id,role:roles[chosen]};
    }
    if(!payload)return;

    try{
      const res=await fetch('moderation.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders({'Content-Type':'application/json'}),body:JSON.stringify(payload)});
      const data=await res.json().catch(()=>({}));
      if(!res.ok){showToast(data.message||'Action failed');return;}
      showToast(`${kind.charAt(0).toUpperCase()+kind.slice(1)} applied`);
      loadModeration();
    }catch(err){showToast('Could not reach the server');}
  });
}

/* ============================================================
   CREATOR DASHBOARD — site traffic + platform totals, creators only
   ============================================================ */
async function loadTraffic(){
  const stats=document.querySelector('#creator-stats');
  if(!stats)return;
  /* belt and braces: never even ask the server from a non-creator session
     (a 403 response would print a console error) */
  if(document.documentElement.dataset.role!=='creator')return;
  try{
    const res=await fetch('traffic.php',{credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success){
      stats.innerHTML=`<p class="traffic-empty">${escapeHTML(data.message||'Only the Planify creators can see this.')}</p>`;
      return;
    }
    const t=data.traffic,p=data.platform;

    /* headline numbers, in the dashboard's own metric-card language */
    const card=(iconId,color,label,value,small,foot,dark)=>`<article class="metric-card${dark?' dark':''}"><span class="metric-icon${dark?'':' '+(color||'')}"><svg class="ico" aria-hidden="true"><use href="#${iconId}"/></svg></span><p>${label}</p><strong>${value}<small>${small}</small></strong><div class="metric-foot"><span>${foot}</span></div></article>`;
    stats.innerHTML=
      card('i-trending','','Visits today',t.today,'',`${t.uniqueToday} unique`,true)+
      card('i-home','violet','Visits this week',t.week,'',`${t.uniqueWeek} unique`)+
      card('i-clock','green','Visits this month',t.month,'',`${t.total} all time`)+
      card('i-user','orange','Members',p.users,'',`${p.new_users} new this week`)+
      card('i-check','violet','Tasks',p.tasks,'',`${p.tasks_done} completed`)+
      card('i-calendar','green','Bookings',p.appointments,'',`${p.bookings_pending} pending`)+
      card('i-chat','orange','Messages',p.messages,'','sent so far')+
      card('i-shield','','Services',p.services,'',`${p.ratings} ratings · ${p.verified} verified`);

    /* one bar per day, last 14 days */
    const chart=document.querySelector('#traffic-chart');
    const total14=t.series.reduce((s,d)=>s+d.hits,0);
    const totalEl=document.querySelector('#traffic-total');
    if(totalEl)totalEl.textContent=`${total14} visit${total14===1?'':'s'}`;
    if(chart){
      if(total14===0){
        chart.innerHTML='<p class="traffic-empty">No visits recorded yet — every page load from now on counts.</p>';
      }else{
        const max=Math.max(1,...t.series.map(d=>d.hits));
        chart.innerHTML=t.series.map(d=>`<div class="traffic-bar${d.hits?' has':''}" style="height:${d.hits?Math.max(6,Math.round(d.hits/max*100)):2}%" title="${d.day} — ${d.hits} visit${d.hits===1?'':'s'} · ${d.uniques} unique"><span class="traffic-bar-day">${d.day.slice(8)}</span></div>`).join('');
      }
    }

    /* the pages people actually open */
    const pagesEl=document.querySelector('#traffic-pages');
    if(pagesEl){
      pagesEl.innerHTML=t.topPages.length
        ? t.topPages.map(x=>`<li><span>${escapeHTML(x.path)}</span><b>${x.hits}</b></li>`).join('')
        : '<li class="traffic-empty">Nothing tracked yet.</li>';
    }

    /* guests vs members vs creators, last 7 days */
    const whoEl=document.querySelector('#traffic-who');
    if(whoEl){
      whoEl.innerHTML=
        `<span class="who-chip"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg> Guests <b>${t.who.guest}</b></span>`+
        `<span class="who-chip"><svg class="ico" aria-hidden="true"><use href="#i-check-square"/></svg> Members <b>${t.who.member}</b></span>`+
        `<span class="who-chip creator"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg> Creators <b>${t.who.creator}</b></span>`;
    }

    /* what the creators have been doing */
    const auditEl=document.querySelector('#creator-audit-list');
    if(auditEl){
      const recent=data.recent||[];
      auditEl.innerHTML=recent.length?recent.map(a=>`
        <div class="audit-row">
          <span class="a-action">${escapeHTML(a.action)}</span>
          <span class="a-note">${escapeHTML(a.creator)}${a.note?` — ${escapeHTML(a.note)}`:''}</span>
          <span class="a-when">${escapeHTML(String(a.at||'').slice(0,16))}</span>
        </div>`).join(''):'<div class="mod-audit-empty">No actions logged yet.</div>';
    }
  }catch(err){/* the dashboard keeps its empty state until the server answers */}
}

/* ============================================================
   ANIMATED PROFILE BANNER + CUSTOM BANNER UPLOAD (STATIC + ANIMATED)
   ============================================================ */
let bannerCaps={
  schemaReady:true,
  static:{enabled:true,maxBytes:3145728,minWidth:600,minHeight:150,maxWidth:3840,maxHeight:2160},
  animated:{enabled:false,processor:null,maxBytes:5242880,minWidth:600,minHeight:150,maxWidth:1920,maxHeight:1080,maxFrames:120,missingRequirement:'Animated GIF/WebP banners require Imagick or ImageMagick 7 on this server.'}
};

function updateBannerCapabilityUI(){
  const input=document.querySelector('#banner-input');
  const hint=document.querySelector('#banner-upload-hint');
  const animOn=Boolean(bannerCaps&&bannerCaps.animated&&bannerCaps.animated.enabled);
  const staticMb=Math.round(((bannerCaps.static&&bannerCaps.static.maxBytes)||3145728)/1048576);
  const animMb=Math.round(((bannerCaps.animated&&bannerCaps.animated.maxBytes)||5242880)/1048576);
  const animW=(bannerCaps.animated&&bannerCaps.animated.maxWidth)||1920;
  const animH=(bannerCaps.animated&&bannerCaps.animated.maxHeight)||1080;
  const animFrames=(bannerCaps.animated&&bannerCaps.animated.maxFrames)||120;
  if(input){
    input.accept=animOn?'image/jpeg,image/png,image/webp,image/gif':'image/jpeg,image/png,image/webp';
  }
  if(hint){
    hint.textContent=animOn
      ?`JPG, PNG or WebP (max ${staticMb} MB, up to 3840×2160), or animated GIF/WebP (max ${animMb} MB, 600×150 to ${animW}×${animH}, max ${animFrames} frames). Preview before saving.`
      :`Static JPG, PNG or WebP (600×150 to 3840×2160, max ${staticMb} MB). Animated GIF/WebP requires Imagick or ImageMagick 7 on this server.`;
  }
}

async function loadBannerCapabilities(){
  if(!AUTH.authenticated)return;
  try{
    const res=await fetch('../controllers/BannerController.php',{credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(res.ok&&data&&data.success){
      bannerCaps=data;
      updateBannerCapabilityUI();
    }
  }catch(err){/* keep safe defaults */}
}

function drawStillFrameToCanvas(img,canvas){
  if(!img||!canvas||!img.naturalWidth||!img.naturalHeight)return false;
  try{
    canvas.width=img.naturalWidth;
    canvas.height=img.naturalHeight;
    const ctx=canvas.getContext('2d');
    if(!ctx)return false;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return true;
  }catch(err){
    return false;
  }
}

async function detectAnimatedWebpFile(file){
  try{
    const buf=await file.slice(0,65536).arrayBuffer();
    const bytes=new Uint8Array(buf);
    if(bytes.length<21)return false;
    const tag=(start)=>String.fromCharCode(bytes[start],bytes[start+1],bytes[start+2],bytes[start+3]);
    if(tag(0)!=='RIFF'||tag(8)!=='WEBP')return false;
    if(tag(12)==='VP8X'&&(bytes[20]&0x02)!==0)return true;
    const text=new TextDecoder('latin1').decode(bytes);
    return text.includes('ANIM')||text.includes('ANMF');
  }catch(err){
    return false;
  }
}

function applyBannerStyle(style){
  const banner=document.querySelector('#profile-banner');
  const choices=document.querySelector('#banner-choices');
  if(!banner)return;
  banner.dataset.style=style||'aurora';
  if(choices){
    choices.querySelectorAll('.banner-swatch').forEach(b=>{
      b.classList.toggle('active',b.dataset.banner===banner.dataset.style);
    });
  }
}

let profileBannerAnimated=false;
let profileBannerPaused=false;

function syncProfileBannerMotion(){
  const img=document.querySelector('#profile-banner-img');
  const still=document.querySelector('#profile-banner-still');
  const btn=document.querySelector('#profile-banner-motion-toggle');
  if(!img||!still||!btn)return;
  if(!profileBannerAnimated||img.hidden){
    still.hidden=true;
    btn.hidden=true;
    profileBannerPaused=false;
    return;
  }
  btn.hidden=false;
  if(profileBannerPaused&&drawStillFrameToCanvas(img,still)){
    still.hidden=false;
    btn.textContent='Play animation';
  }else{
    still.hidden=true;
    profileBannerPaused=false;
    btn.textContent='Pause animation';
  }
}

const profileMotionToggle=document.querySelector('#profile-banner-motion-toggle');
if(profileMotionToggle){
  profileMotionToggle.addEventListener('click',()=>{
    if(!profileBannerAnimated)return;
    profileBannerPaused=!profileBannerPaused;
    syncProfileBannerMotion();
  });
}

function applyCustomBanner(url,isAnimated=false){
  const banner=document.querySelector('#profile-banner');
  const img=document.querySelector('#profile-banner-img');
  const still=document.querySelector('#profile-banner-still');
  if(!banner||!img)return;
  const safeUrl=(typeof url==='string'&&/^banner\.php\?u=\d+&v=[A-Za-z0-9._%-]+$/.test(url))?url:'';
  const inferredAnimated=Boolean(isAnimated)||/\.gif($|&)/i.test(safeUrl);
  if(safeUrl){
    profileBannerAnimated=inferredAnimated;
    profileBannerPaused=inferredAnimated&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    img.onload=()=>syncProfileBannerMotion();
    img.src=safeUrl;
    img.hidden=false;
    banner.classList.add('has-custom');
    if(img.complete&&img.naturalWidth)syncProfileBannerMotion();
  }else{
    profileBannerAnimated=false;
    profileBannerPaused=false;
    img.onload=null;
    img.removeAttribute('src');
    img.hidden=true;
    if(still)still.hidden=true;
    banner.classList.remove('has-custom');
    syncProfileBannerMotion();
  }
  syncBannerChoices();
}

const bannerChoices=document.querySelector('#banner-choices');
if(bannerChoices){
  bannerChoices.addEventListener('click',e=>{
    const b=e.target.closest('[data-banner]');
    if(!b)return;
    applyBannerStyle(b.dataset.banner);
    const banner=document.querySelector('#profile-banner');
    if(banner&&(banner.classList.contains('has-custom')||banner.dataset.image==='on')){
      showToast('Theme selected — click "Delete" to return to built-in themes');
    }
  });
}

/* the uploaded cover sits on top of the gradient until it is removed */
function applyBannerImage(dataUrl){
  const banner=document.querySelector('#profile-banner');
  const hint=document.querySelector('#banner-upload-hint');
  if(banner){
    if(dataUrl){
      banner.style.setProperty('--banner-img',`url(${dataUrl})`);
      banner.dataset.image='on';
    }else{
      banner.style.removeProperty('--banner-img');
      delete banner.dataset.image;
    }
  }
  if(hint)hint.textContent=dataUrl
    ? 'Your cover image is active — delete it to let the gradient play again.'
    : 'Static JPG, PNG or WebP (600×150 to 3840×2160, max 3 MB), or animated GIF/WebP (600×150 to 1920×1080, max 5 MB) when supported by the server.';
  syncBannerChoices();
}

/* One cover lives at a time. Resize and Delete only appear once there is
   a cover to act on — either the base64 one or an older uploaded file. */
function bannerInUse(){
  const banner=document.querySelector('#profile-banner');
  if(banner&&banner.dataset.image==='on')return true;
  return Boolean(AUTH.profile&&AUTH.profile.banner_path);
}
function syncBannerChoices(){
  const has=bannerInUse();
  const resize=document.querySelector('#banner-resize');
  const del=document.querySelector('#banner-delete');
  if(resize)resize.hidden=!has;
  if(del)del.hidden=!has;
}
/* where the cover currently lives, so Resize can load it back into the stage */
function currentBannerSource(){
  const img=document.querySelector('#profile-banner-img');
  if(img&&img.src&&!img.hidden)return img.src;
  const banner=document.querySelector('#profile-banner');
  if(!banner)return '';
  const raw=banner.style.getPropertyValue('--banner-img').trim();
  const m=/^url\((['"]?)(.+)\1\)$/.exec(raw);
  return m?m[2]:'';
}
/* The stored file is the older upload route; the base64 field is the one the
   tri-choice writes. Clearing the file is what lets a new cover actually
   show up — applyProfileToForm prefers banner_path when both exist. */
async function clearStoredBannerFile(){
  if(!(AUTH.authenticated&&AUTH.profile&&AUTH.profile.banner_path))return;
  try{
    const res=await fetch('../controllers/BannerController.php',{
      method:'DELETE',credentials:'same-origin',
      headers:csrfHeaders({'Content-Type':'application/json'}),body:'{}'
    });
    if(res.ok)AUTH.profile.banner_path=null;
  }catch(err){/* the cover still saves; a leftover file is cleared next time */}
}
/* one-field POST, exactly like the profile photo: preview first, then save */
function postBannerImage(value,message){
  const fd=new FormData();
  fd.set('banner',value);
  return fetch('../controllers/UserController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:fd})
    .then(r=>r.json().then(d=>({ok:r.ok,d})))
    .then(({ok,d})=>{
      if(!ok){showToast(d.message||'Cover image could not be saved');return;}
      if(d.user)AUTH.profile=d.user;
      showToast(message);
    })
    .catch(()=>showToast('Cover image set — could not reach the server'));
}
/* Change rides the hardened upload flow: this input is the one
   initCustomBannerUpload validates and previews (below), so a picked
   cover is checked against the server's real limits before anything
   is written. Resize further down keeps the crop stage for repositioning. */
document.querySelector('#banner-change')?.addEventListener('click',()=>{
  if(!AUTH.authenticated){showToast('Sign in to upload a custom profile banner');return;}
  document.querySelector('#banner-input')?.click();
});

/* ---- Delete: back to the gradient, on both storage routes ---- */
document.querySelector('#banner-delete')?.addEventListener('click',async()=>{
  applyCustomBanner(null,false);
  applyBannerImage(null);
  if(!AUTH.authenticated){showToast('Cover removed');return;}
  await clearStoredBannerFile();
  if(AUTH.profile){
    AUTH.profile.banner_path=null;
    AUTH.profile.banner_animated=false;
  }
  postBannerImage('','Cover removed');
});

/* ============================================================
   COVER RESIZE — the same drag + zoom stage the photo uses, at the
   cover's proportions. Saving re-bakes the image and writes it through
   the one field the tri-choice owns, so there is a single cover again.
   ============================================================ */
const bannerStage=document.querySelector('#banner-stage');
const bannerZoom=document.querySelector('#banner-zoom');
let bannerImageObj=null;
let bannerPos={x:.5,y:.5};
const BANNER_ASPECT=4;   // the stage and the baked cover are both 4:1

function bannerStageMetrics(){
  const natW=bannerImageObj.naturalWidth,natH=bannerImageObj.naturalHeight;
  const aspect=Math.max(.01,natW/natH);
  const zoom=(Number(bannerZoom.value)||100)/100;
  /* cover-fit at zoom 1, expressed the way background-size wants it:
     width % of the stage, height % of its height (which is width/4) */
  const bw=Math.max(100,25*aspect)*zoom;
  return {bw,bh:(4*bw)/aspect,zoom,aspect};
}
function applyBannerStagePreview(){
  if(!bannerImageObj||!bannerStage)return;
  const {bw,bh}=bannerStageMetrics();
  bannerStage.style.backgroundImage=`url(${bannerImageObj.src})`;
  bannerStage.style.backgroundSize=`${bw}% ${bh}%`;
  bannerStage.style.backgroundPosition=`${bannerPos.x*100}% ${bannerPos.y*100}%`;
}
function bakeBanner(){
  const W=1600,H=400;
  const canvas=document.createElement('canvas');
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');
  const {zoom}=bannerStageMetrics();
  const scale=Math.max(W/bannerImageObj.naturalWidth,H/bannerImageObj.naturalHeight)*zoom;
  const w=bannerImageObj.naturalWidth*scale,h=bannerImageObj.naturalHeight*scale;
  ctx.drawImage(bannerImageObj,(W-w)*bannerPos.x,(H-h)*bannerPos.y,w,h);
  return canvas.toDataURL('image/jpeg',.86);
}

/* One #banner-modal, two faces: the crop stage for Resize and the
   server-limit preview for Change. Exactly one face is visible. */
function setBannerModalMode(mode){
  const crop=mode==='crop';
  const set=(sel,on)=>{const el=document.querySelector(sel);if(el)el.hidden=!on;};
  set('#banner-preview-block',!crop);
  set('#banner-preview-meta',!crop);
  set('#banner-stage',crop);
  set('#banner-zoom-wrap',crop);
  set('#banner-crop-hint',crop);
  const title=document.querySelector('#banner-modal-title');
  if(title)title.textContent=crop?'Position your banner':'Preview custom banner';
}

document.querySelector('#banner-resize')?.addEventListener('click',()=>{
  const src=currentBannerSource();
  if(!src){showToast('There is no cover to reposition yet');return;}
  const img=new Image();
  img.onload=()=>{
    bannerImageObj=img;
    bannerPos={x:.5,y:.5};
    if(bannerZoom)bannerZoom.value='100';
    applyBannerStagePreview();
    setBannerModalMode('crop');
    openModal('#banner-modal');
  };
  img.onerror=()=>showToast('That cover could not be loaded');
  img.src=src;
});

if(bannerStage){
  let drag=null;
  bannerStage.addEventListener('pointerdown',e=>{
    if(!bannerImageObj)return;
    bannerStage.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,px:bannerPos.x,py:bannerPos.y};
  });
  bannerStage.addEventListener('pointermove',e=>{
    if(!drag||!bannerImageObj)return;
    const r=bannerStage.getBoundingClientRect();
    const {bw,bh}=bannerStageMetrics();
    const slackX=(bw/100)*r.width-r.width;
    const slackY=(bh/100)*r.height-r.height;
    const clamp=v=>Math.max(0,Math.min(1,v));
    if(slackX>1)bannerPos.x=clamp(drag.px-(e.clientX-drag.x)/slackX);
    if(slackY>1)bannerPos.y=clamp(drag.py-(e.clientY-drag.y)/slackY);
    applyBannerStagePreview();
  });
  ['pointerup','pointercancel'].forEach(ev=>bannerStage.addEventListener(ev,()=>{drag=null;}));
}
bannerZoom?.addEventListener('input',applyBannerStagePreview);

document.querySelector('#banner-apply')?.addEventListener('click',async()=>{
  if(!bannerImageObj)return;
  let baked;
  try{baked=bakeBanner();}catch(err){showToast('Could not crop that cover');return;}
  applyCustomBanner(null,false);   // the file face must not shadow the baked cover
  applyBannerImage(baked);
  closeModals();
  if(!AUTH.authenticated){showToast('Cover repositioned');return;}
  await clearStoredBannerFile();
  postBannerImage(baked,'Cover repositioned');
});

/* ============================================================
   DASHBOARD TOP BANNER — a one-line banner above the greeting,
   customised in Profile & Settings → Appearance and remembered
   in localStorage, so guests and members both keep their choice
   ============================================================ */
function dashBannerSettings(){
  try{return JSON.parse(localStorage.getItem('planify.dashboard.banner'))||{};}catch(e){return {};}
}
function renderDashBanner(){
  const el=document.querySelector('#dash-banner');
  if(!el)return;
  const s=dashBannerSettings();
  el.hidden=s.on!==true;
  el.dataset.style=['forest','ocean','sunset','violet'].includes(s.style)?s.style:'forest';
  const text=document.querySelector('#dash-banner-text');
  if(text){
    const msg=(s.message||'').trim();
    text.textContent=msg||'Plan the day, protect the focus block, close the loop.';
  }
}
function saveDashBanner(patch){
  localStorage.setItem('planify.dashboard.banner',JSON.stringify(Object.assign(dashBannerSettings(),patch)));
  renderDashBanner();
}
const dbToggle=document.querySelector('#dash-banner-toggle');
const dbMessageInput=document.querySelector('#dash-banner-message-input');
const dbChoices=document.querySelector('#dash-banner-choices');
if(dbToggle&&dbMessageInput){
  const s=dashBannerSettings();
  dbToggle.checked=s.on===true;
  dbMessageInput.value=s.message||'';
  if(dbChoices){
    dbChoices.querySelectorAll('[data-db-style]').forEach(b=>{
      b.classList.toggle('active',b.dataset.dbStyle===(s.style||'forest'));
    });
  }
  dbToggle.addEventListener('change',()=>saveDashBanner({on:dbToggle.checked}));
  dbMessageInput.addEventListener('input',()=>saveDashBanner({message:dbMessageInput.value}));
  dbChoices?.addEventListener('click',e=>{
    const b=e.target.closest('[data-db-style]');
    if(!b)return;
    dbChoices.querySelectorAll('.banner-swatch').forEach(x=>x.classList.toggle('active',x===b));
    saveDashBanner({style:b.dataset.dbStyle});
  });
}
renderDashBanner();
(function initCustomBannerUpload(){
  const modal=document.querySelector('#banner-modal');
  const input=document.querySelector('#banner-input');
  const previewImg=document.querySelector('#banner-preview-img');
  const previewStill=document.querySelector('#banner-preview-still');
  const previewMotionBtn=document.querySelector('#banner-preview-motion-toggle');
  const previewMeta=document.querySelector('#banner-preview-meta');
  const applyBtn=document.querySelector('#banner-apply');
  if(!input||!previewImg||!applyBtn)return;

  let pendingFile=null;
  let pendingObjectUrl=null;
  let pendingAnimated=false;
  let previewPaused=false;
  let busy=false;

  const syncPreviewMotion=()=>{
    if(!previewStill||!previewMotionBtn)return;
    if(!pendingAnimated){
      previewStill.hidden=true;
      previewMotionBtn.hidden=true;
      previewPaused=false;
      return;
    }
    previewMotionBtn.hidden=false;
    if(previewPaused&&drawStillFrameToCanvas(previewImg,previewStill)){
      previewStill.hidden=false;
      previewMotionBtn.textContent='Play preview';
    }else{
      previewStill.hidden=true;
      previewPaused=false;
      previewMotionBtn.textContent='Pause preview';
    }
  };

  if(previewMotionBtn){
    previewMotionBtn.addEventListener('click',()=>{
      if(!pendingAnimated)return;
      previewPaused=!previewPaused;
      syncPreviewMotion();
    });
  }

  const clearPending=()=>{
    pendingFile=null;
    pendingAnimated=false;
    previewPaused=false;
    if(pendingObjectUrl){URL.revokeObjectURL(pendingObjectUrl);pendingObjectUrl=null;}
    previewImg.onload=null;
    previewImg.removeAttribute('src');
    if(previewStill)previewStill.hidden=true;
    if(previewMotionBtn)previewMotionBtn.hidden=true;
    if(previewMeta)previewMeta.textContent='';
    input.value='';
  };

  if(modal&&typeof MutationObserver!=='undefined'){
    new MutationObserver(()=>{
      if(modal.hidden&&pendingFile&&!busy)clearPending();
    }).observe(modal,{attributes:true,attributeFilter:['hidden']});
  }

  input.addEventListener('change',async()=>{
    const file=input.files&&input.files[0];
    if(!file)return;

    const isGif=file.type==='image/gif'||/\.gif$/i.test(file.name);
    const isWebp=file.type==='image/webp'||/\.webp$/i.test(file.name);
    const allowedTypes=['image/jpeg','image/png','image/webp','image/gif'];
    if(!allowedTypes.includes(file.type)&&!isGif&&!isWebp){
      showToast('Please select a JPG, PNG, WebP, or animated GIF banner');
      input.value='';
      return;
    }

    const isAnimatedWebp=isWebp?await detectAnimatedWebpFile(file):false;
    const isAnimated=isGif||isAnimatedWebp;
    const animEnabled=Boolean(bannerCaps&&bannerCaps.animated&&bannerCaps.animated.enabled);

    if(isAnimated&&!animEnabled){
      const label=isGif?'Animated GIF':'Animated WebP';
      showToast(`${label} banners require Imagick or ImageMagick 7 on this server. Please upload a static JPG, PNG or WebP.`);
      input.value='';
      return;
    }

    const maxBytes=isAnimated
      ?((bannerCaps.animated&&bannerCaps.animated.maxBytes)||5*1024*1024)
      :((bannerCaps.static&&bannerCaps.static.maxBytes)||3*1024*1024);
    const maxW=isAnimated
      ?((bannerCaps.animated&&bannerCaps.animated.maxWidth)||1920)
      :((bannerCaps.static&&bannerCaps.static.maxWidth)||3840);
    const maxH=isAnimated
      ?((bannerCaps.animated&&bannerCaps.animated.maxHeight)||1080)
      :((bannerCaps.static&&bannerCaps.static.maxHeight)||2160);

    if(file.size>maxBytes){
      const mb=(maxBytes/1048576).toFixed(maxBytes%1048576===0?0:1);
      showToast(`Banner image must be ${mb} MB or smaller`);
      input.value='';
      return;
    }

    if(pendingObjectUrl){URL.revokeObjectURL(pendingObjectUrl);pendingObjectUrl=null;}
    const objUrl=URL.createObjectURL(file);
    const probe=new Image();
    probe.onload=()=>{
      if(probe.naturalWidth<600||probe.naturalHeight<150){
        URL.revokeObjectURL(objUrl);
        showToast('Banner is too small — minimum size is 600×150 pixels');
        input.value='';
        return;
      }
      if(probe.naturalWidth>maxW||probe.naturalHeight>maxH){
        URL.revokeObjectURL(objUrl);
        showToast(`Banner dimensions exceed ${maxW}×${maxH} pixels`);
        input.value='';
        return;
      }
      pendingFile=file;
      pendingObjectUrl=objUrl;
      pendingAnimated=isAnimated;
      previewPaused=false;
      input.value='';
      previewImg.onload=()=>syncPreviewMotion();
      previewImg.src=objUrl;
      if(previewMeta){
        const kb=Math.max(1,Math.round(file.size/1024));
        const kind=isGif?'Animated GIF':(isAnimatedWebp?'Animated WebP':'Static banner');
        previewMeta.textContent=`${kind} · ${probe.naturalWidth}×${probe.naturalHeight} px · ${kb} KB — click Save banner to apply.`;
      }
      setBannerModalMode('preview');
      bannerImageObj=null;   // the crop face must not save over this pick
      openModal('#banner-modal');
    };
    probe.onerror=()=>{
      URL.revokeObjectURL(objUrl);
      showToast('That banner image could not be read');
      input.value='';
    };
    probe.src=objUrl;
  });

  applyBtn.addEventListener('click',async()=>{
    if(!pendingFile||busy)return;
    if(!AUTH.authenticated){showToast('Sign in to upload a custom profile banner');closeModals();clearPending();return;}
    busy=true;
    applyBtn.disabled=true;
    applyBtn.textContent='Uploading…';
    try{
      const fd=new FormData();
      fd.append('banner',pendingFile);
      const res=await fetch('../controllers/BannerController.php',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:fd});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){
        showToast(data.message||'Could not save custom banner');
        return;
      }
      if(AUTH.profile){
        AUTH.profile.banner_path=data.banner_path||null;
        AUTH.profile.banner_animated=Boolean(data.animated);
      }
      applyCustomBanner(data.bannerUrl||null,Boolean(data.animated));
      closeModals();
      clearPending();
      showToast(data.message||'Custom banner saved');
    }catch(err){
      showToast('Could not reach the server to upload your banner');
    }finally{
      busy=false;
      applyBtn.disabled=false;
      applyBtn.textContent='Save banner';
    }
  });
})();

/* ============================================================
   CONNECTED OAUTH ACCOUNTS (Settings -> Security)
   ============================================================ */
let oauthLinkState={schemaReady:false,hasPassword:true,linked:[],providers:{}};

async function loadOAuthLinks(){
  const panel=document.querySelector('#oauth-links-panel');
  const list=document.querySelector('#oauth-links-list');
  const note=document.querySelector('#oauth-links-note');
  if(!panel||!list||!AUTH.authenticated)return;
  panel.hidden=false;
  try{
    const res=await fetch('../controllers/OAuthLinkController.php',{credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.success){
      list.innerHTML='<p class="field-hint">Could not load connected sign-in methods right now.</p>';
      return;
    }
    oauthLinkState=data;
    if(note){
      note.textContent=data.schemaReady
        ?(data.hasPassword
          ?'Link Google or Microsoft to sign in with one click. Linking or unlinking requires confirming your current password.'
          :'Your account uses external sign-in. You can link a second provider, but you cannot unlink your only active sign-in method.')
        :'External account linking will activate once the OAuth database migration is applied.';
    }
    renderOAuthLinks();
  }catch(err){
    list.innerHTML='<p class="field-hint">Could not reach the server.</p>';
  }
}

function renderOAuthLinks(){
  const list=document.querySelector('#oauth-links-list');
  if(!list)return;
  const linkedByProvider={};
  (oauthLinkState.linked||[]).forEach(item=>{linkedByProvider[item.provider]=item;});
  const providers=['google','microsoft'];
  list.innerHTML=providers.map(key=>{
    const meta=(oauthLinkState.providers&&oauthLinkState.providers[key])||{label:key==='google'?'Google':'Microsoft',configured:false};
    const link=linkedByProvider[key]||null;
    const sub=link
      ?`Connected${link.provider_email?' · '+escapeHTML(link.provider_email):''}`
      :(!oauthLinkState.schemaReady
        ?'Requires OAuth database migration'
        :(meta.configured?'Not connected':'Not configured on this server yet'));
    let btnHtml='';
    if(link){
      btnHtml=`<button type="button" class="secondary-button" data-oauth-unlink="${key}">Unlink</button>`;
    }else{
      const disabled=(!oauthLinkState.schemaReady||!meta.configured)?' disabled':'';
      btnHtml=`<button type="button" class="secondary-button" data-oauth-link="${key}"${disabled}>Link ${escapeHTML(meta.label)}</button>`;
    }
    return `<div class="oauth-link-row"><div><strong>${escapeHTML(meta.label)}</strong><small>${sub}</small></div><div>${btnHtml}</div></div>`;
  }).join('');
}

const oauthLinksListEl=document.querySelector('#oauth-links-list');
if(oauthLinksListEl){
  oauthLinksListEl.addEventListener('click',async e=>{
    const linkBtn=e.target.closest('[data-oauth-link]');
    const unlinkBtn=e.target.closest('[data-oauth-unlink]');
    if(!linkBtn&&!unlinkBtn)return;
    const provider=linkBtn?linkBtn.dataset.oauthLink:unlinkBtn.dataset.oauthUnlink;
    const action=linkBtn?'start_link':'unlink';
    const label=provider==='google'?'Google':'Microsoft';

    let currentPassword='';
    if(oauthLinkState.hasPassword){
      const entered=await askPrompt({
        eyebrow:'Security check',
        title:action==='start_link'?`Link ${label} account`:`Unlink ${label} account`,
        message:`Enter your current Planify password to confirm ${action==='start_link'?'linking':'unlinking'} ${label}.`,
        label:'Current password',
        field:'password',
        placeholder:'Your current password',
        confirmLabel:'Confirm'
      });
      if(entered===null)return;
      if(!entered){showToast('Please enter your current password');return;}
      currentPassword=entered;
    }else if(action==='unlink'){
      const confirmed=await holdToConfirm({
        title:`Unlink ${label}?`,
        message:`Remove ${label} from your connected sign-in methods?`,
        confirmLabel:'Hold to unlink'
      });
      if(!confirmed)return;
    }

    const btn=linkBtn||unlinkBtn;
    btn.disabled=true;
    try{
      const res=await fetch('../controllers/OAuthLinkController.php',{
        method:'POST',
        credentials:'same-origin',
        headers:csrfHeaders({'Content-Type':'application/json'}),
        body:JSON.stringify({action,provider,current_password:currentPassword})
      });
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data.success){
        showToast(data.message||'Could not update connected accounts');
        btn.disabled=false;
        return;
      }
      if(action==='start_link'&&data.redirectUrl){
        location.href=data.redirectUrl;
        return;
      }
      showToast(data.message||`${label} account unlinked`);
      await loadOAuthLinks();
    }catch(err){
      showToast('Could not reach the server');
      btn.disabled=false;
    }
  });
}

(function showOAuthFlashToast(){
  const flash=document.querySelector('#oauth-flash-data');
  if(!flash)return;
  if(location.hash==='#settings'){
    const secTab=document.querySelector('[data-settings-tab="security"]');
    if(secTab)secTab.click();
  }
  const msg=(flash.dataset.message||'').trim();
  if(msg)setTimeout(()=>showToast(msg),220);
})();
/* ============================================================
   LIBRARY PORTS — vanilla versions of components surveyed from
   Magic UI, Spectrum UI and friends. Every autonomous animation
   checks prefers-reduced-motion before it starts; every visual
   is neutralised in print by the GUARDS block in the stylesheet.
   ============================================================ */

/* Magic UI — Confetti: a short canvas burst when a task completes.
   Particles take their colours from the live theme, so each of the
   seven versions celebrates in its own palette. The canvas lives
   only as long as the last particle. */
function celebrateConfetti(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  if(document.hidden)return;
  const theme=getComputedStyle(document.documentElement);
  const tone=(name,fallback)=>theme.getPropertyValue(name).trim()||fallback;
  const colors=[tone('--green','#1F6F50'),tone('--purple','#6C5CE7'),
    tone('--orange','#D97941'),tone('--red','#C24B4B'),tone('--ink','#1C1A15')];

  /* burst from the Completed column when it is on screen, else centre */
  let ox=innerWidth/2,oy=innerHeight*0.38;
  const col=document.querySelector('.kanban-column[data-status="Completed"]');
  if(col){
    const r=col.getBoundingClientRect();
    if(r.width>0&&r.bottom>0&&r.top<innerHeight){
      ox=r.left+r.width/2;
      oy=r.top+Math.min(140,r.height/2);
    }
  }

  const canvas=document.createElement('canvas');
  canvas.className='confetti-canvas';
  canvas.setAttribute('aria-hidden','true');
  document.body.appendChild(canvas);
  const ctx=canvas.getContext('2d');
  if(!ctx){canvas.remove();return;}
  const dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(innerWidth*dpr);
  canvas.height=Math.round(innerHeight*dpr);
  ctx.scale(dpr,dpr);

  const pieces=[];
  for(let i=0;i<110;i++){
    pieces.push({
      x:ox,y:oy,
      vx:(Math.random()-.5)*12,
      vy:-Math.random()*11-3,
      w:5+Math.random()*5,h:7+Math.random()*6,
      rot:Math.random()*Math.PI,vr:(Math.random()-.5)*.32,
      color:colors[i%colors.length],
      age:0,life:1150+Math.random()*550
    });
  }

  const start=performance.now();
  let frame=0;
  (function draw(now){
    const t=now-start;
    ctx.clearRect(0,0,innerWidth,innerHeight);
    let alive=0;
    for(const p of pieces){
      p.age+=16.7;
      if(p.age>=p.life)continue;
      alive++;
      p.vy+=.32;              /* gravity */
      p.vx*=.99;              /* drag */
      p.x+=p.vx;p.y+=p.vy;
      p.rot+=p.vr;
      const fade=Math.min(1,(p.life-p.age)/320);
      ctx.save();
      ctx.globalAlpha=fade;
      ctx.translate(p.x,p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle=p.color;
      ctx.fillRect(-p.w/2,-p.h/2,p.w,p.h);
      ctx.restore();
    }
    if(alive>0){frame=requestAnimationFrame(draw);}
    else{cancelAnimationFrame(frame);canvas.remove();}
  })(start);
}

/* Magic UI — Word Rotate: the hero line cycles through a few phrases.
   Reduced motion keeps the original sentence, and the loop does no
   work while the intro is hidden or the tab is in the background. */
(function heroWordRotate(){
  const el=document.querySelector('.hero-rotate');
  if(!el||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const phrases=['Own your time.','Own your focus.','Own your week.','Own your rhythm.'];
  let i=0;
  setInterval(()=>{
    if(document.hidden||!document.body.classList.contains('intro-active'))return;
    i=(i+1)%phrases.length;
    el.classList.add('swap-out');
    setTimeout(()=>{
      el.textContent=phrases[i];
      el.classList.remove('swap-out');
      el.classList.add('swap-in');
      setTimeout(()=>el.classList.remove('swap-in'),480);
    },400);
  },3400);
})();

/* Magic UI — Scroll Progress: a thin accent line across the top of the
   window. It tracks the user's own scroll — the app's window scroll or
   the intro's internal one — so reduced motion keeps it. */
(function scrollProgress(){
  const bar=document.querySelector('#scroll-progress');
  if(!bar)return;
  let frame=0;
  const update=()=>{
    frame=0;
    const intro=document.body.classList.contains('intro-active')?document.querySelector('.intro'):null;
    const y=intro?intro.scrollTop:window.scrollY;
    const max=intro?intro.scrollHeight-intro.clientHeight
      :document.documentElement.scrollHeight-window.innerHeight;
    const p=max>0?Math.min(1,Math.max(0,y/max)):0;
    bar.style.transform='scaleX('+p+')';
  };
  /* scroll does not bubble — capture so the intro's own scroller counts */
  window.addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(update);},{passive:true,capture:true});
  window.addEventListener('resize',update,{passive:true});
  update();
})();

/* Cursor ink — the hero is a ruled planner page and the pointer runs a
   highlighter across it: accent-tinted lines and a soft glow appear only
   under the cursor, easing to catch up with it. Same --mx/--my contract
   as the card sheen. Not attaching (touch / reduced motion) is the
   opt-out; pointerleave fades the ink back out. */
(function heroInk(){
  const hero=document.querySelector('.intro-hero');
  const spot=document.querySelector('.hero-spot');
  if(!hero||!spot)return;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  if(matchMedia('(hover:none)').matches)return;
  let tx=0,ty=0,cx=0,cy=0,frame=0,tracking=false;
  const paint=()=>{
    frame=0;
    cx+=(tx-cx)*.16;
    cy+=(ty-cy)*.16;
    spot.style.setProperty('--mx',cx.toFixed(1)+'px');
    spot.style.setProperty('--my',cy.toFixed(1)+'px');
    if(Math.abs(tx-cx)>.4||Math.abs(ty-cy)>.4)frame=requestAnimationFrame(paint);
  };
  hero.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch')return;
    const r=hero.getBoundingClientRect();
    tx=e.clientX-r.left;
    ty=e.clientY-r.top;
    if(!tracking){tracking=true;cx=tx;cy=ty;spot.classList.add('on')}
    if(!frame)frame=requestAnimationFrame(paint);
  },{passive:true});
  hero.addEventListener('pointerleave',()=>{
    tracking=false;
    spot.classList.remove('on');
  });
})();

/* ---------- Secret egg ----------
   The old code unlocks it: ↑ ↑ ↓ ↓ ← → ← → B A — or seven taps on the
   hourglass if you found that first. The reward: the hourglass appears in
   every theme and its sand runs golden. */
const EGG_KEYS=['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
let eggPos=0;
function eggUnlock(){
  if(document.documentElement.classList.contains('egg-found'))return;
  document.documentElement.classList.add('egg-found');
  try{localStorage.setItem('planify_egg','1');}catch(e){/* private mode: the egg still hatches for this visit */}
  celebrateConfetti();
  showToast('🥚 Secret found — the sands run golden now');
}
try{
  if(localStorage.getItem('planify_egg')==='1')document.documentElement.classList.add('egg-found');
}catch(e){/* no storage, no egg memory — fine */}
document.addEventListener('keydown',e=>{
  const k=e.key.length===1?e.key.toLowerCase():e.key;
  eggPos=k===EGG_KEYS[eggPos]?eggPos+1:(k===EGG_KEYS[0]?1:0);
  if(eggPos===EGG_KEYS.length){eggPos=0;eggUnlock();}
});
let eggTaps=0,eggTapTimer=null;
document.querySelectorAll('.timer-hourglass').forEach(hg=>hg.addEventListener('click',()=>{
  eggTaps++;
  clearTimeout(eggTapTimer);
  eggTapTimer=setTimeout(()=>{eggTaps=0;},1600);
  if(eggTaps>=7){eggTaps=0;eggUnlock();}
}));
/* test seam: the suites hatch the egg without typing the code */
window.__egg={unlocked:()=>document.documentElement.classList.contains('egg-found'),unlock:eggUnlock};
