const tasks = [
  {id:1,title:'Finish PHP assignment',description:'Complete authentication and test CRUD operations.',deadline:'2026-11-15',priority:'High',status:'In progress',category:'Study'},
  {id:2,title:'Prepare Unix lab report',description:'Add screenshots and write the final conclusion.',deadline:'2026-11-12',priority:'High',status:'To do',category:'Study'},
  {id:3,title:'Review JavaScript chapter',description:'DOM events, arrays and object methods.',deadline:'2026-11-13',priority:'Medium',status:'To do',category:'Study'},
  {id:4,title:'Plan team presentation',description:'Split slides and assign speaking parts.',deadline:'2026-11-18',priority:'Medium',status:'In progress',category:'Project'},
  {id:5,title:'Update portfolio',description:'Add the latest academic projects.',deadline:'2026-11-21',priority:'Low',status:'To do',category:'Personal'},
  {id:6,title:'Submit database exercise',description:'ER diagram and SQL queries submitted.',deadline:'2026-11-09',priority:'Medium',status:'Completed',category:'Study'}
];


/* ===== Planify Task API (By Gusnam)===== */

const TASK_API = '../controllers/TaskController.php';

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
    repeat: Number(row.repeat) === 1
  };
}



async function taskApi(action, values = {}) {
  const body = new URLSearchParams({ action, ...values });

  const response = await fetch(TASK_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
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

const providers = [
  {id:1,name:'M3',initials:'MAEA',role:'Frontend developer',rating:'5.0',color:'#1f6f50 ',skills:['JavaScript','UI review'],tags:['admin', 'study'],bio:'Available for frontend mentoring and collaborative study sessions.',slots:['09:30','11:00','14:30','16:00']},
  {id:2,name:'Paramos',initials:'MHZ',role:'Data Base constructer & Food eater',rating:'5.0',color:'#6c5ce7',skills:['PHP','MySQL','PDO'],tags:['admin','tutoring'],bio:'I can help with database construction, eat food and eat more food.',slots:['10:00','13:00','15:30']},
  {id:3,name:'EL Mehdi GUERMAJE',initials:'MG',role:'GTA 6 owner & cofounder',rating:'2.3',color:'#A8501F',skills:['Agile','Presentations'],tags:['project','career'],bio:'I can play GTA 6 all-day.',slots:['09:00','12:30','17:00']},
  {id:4,name:'Gusnam',initials:'AE',role:'Developper for data building system, PHP',rating:'5.0',color:'#4b728c',skills:['PHP','Backend fucker'],tags:['admin', 'study','tutoring'],bio:'I can show how to fuck the backend and debugging.',slots:['11:30','14:00','18:00']}
];

const availability = [
  {day:'Monday',enabled:true,start:'09:00',end:'16:00'},
  {day:'Tuesday',enabled:true,start:'10:00',end:'18:00'},
  {day:'Wednesday',enabled:true,start:'09:00',end:'15:00'},
  {day:'Thursday',enabled:false,start:'09:00',end:'17:00'},
  {day:'Friday',enabled:true,start:'14:00',end:'18:00'},
  {day:'Saturday',enabled:false,start:'09:00',end:'12:00'},
  {day:'Sunday',enabled:false,start:'09:00',end:'12:00'}
];

// Booked appointments — seeded demo meetings plus anything confirmed on the booking page.
// These render on the calendar alongside task deadlines.
const meetings = [
  {id:'m1',date:'2026-11-07',time:'11:00',title:'Project sync',with:'Meryem Alaoui',tone:'violet'},
  {id:'m2',date:'2026-11-12',time:'10:00',title:'Design review',with:'Sara Amrani',tone:'violet'},
  {id:'m3',date:'2026-11-12',time:'14:00',title:'PHP study session',with:'Yassine El Mansouri',tone:'orange'},
  {id:'m4',date:'2026-11-18',time:'16:00',title:'Team meeting',with:'Omar Bennis',tone:'violet'},
  {id:'m5',date:'2026-11-26',time:'15:00',title:'Study session',with:'Sara Amrani',tone:'orange'}
];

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

/* Gusnam put he's touch here */
/* check session status on page load — if the user is logged in, the server returns their name and email, otherwise it returns a guest identity */
async function checkSessionStatus() {
    try {
        const response = await fetch('session-status.php', {
            credentials: 'same-origin'
        });

        if (!response.ok) {
            throw new Error('Session check failed: ' + response.status);
        }

        const data = await response.json();

        if (data.authenticated) {
            console.log('Logged-in user:', data.user);
        } else {
            console.log('Visitor is using guest mode.');
        }

        return data;

    } catch (error) {
        console.error('Could not check session:', error);
        return null;
    }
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
  const firstName=document.querySelector('#settings-form [name="firstname"]');
  if(firstName)firstName.value=nameParts[0]||'Planifier';
  const lastName=document.querySelector('#settings-form [name="lastname"]');
  if(lastName)lastName.value=nameParts.slice(1).join(' ');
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
    btn.textContent='Undo';
    btn.addEventListener('click',()=>{clearTimeout(toastTimer);toast.classList.remove('show');undo();});
    toast.appendChild(btn);
  }
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove('show'),undo?5200:2600);
}

function openPage(name){
  pages.forEach(page=>page.classList.toggle('active',page.id===`page-${name}`));
  navItems.forEach(item=>item.classList.toggle('active',item.dataset.page===name));
  document.querySelector('#sidebar').classList.remove('open');
  document.querySelector('#mobile-overlay').classList.remove('show');
  window.scrollTo({top:0,behavior:'smooth'});
}

function route(){
  const page = location.hash.replace('#','') || 'dashboard';
  openPage(document.querySelector(`#page-${page}`) ? page : 'dashboard');
}
/* routing pauses while zen focus mode owns the screen */
window.addEventListener('hashchange',()=>{if(!zen.active)route()});
navItems.forEach(item=>item.addEventListener('click',()=>openPage(item.dataset.page)));
document.querySelectorAll('[data-page-link]').forEach(btn=>btn.addEventListener('click',()=>{location.hash=btn.dataset.pageLink}));

function priorityClass(priority){return priority.toLowerCase()}
function formatDate(value){return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB',{day:'numeric',month:'short'})}

function renderDashboardTasks(){
  const list=document.querySelector('#dashboard-task-list');
  /* auto-ranked "Up next" queue: overdue first, then due date × priority */
  const queue=CORE.rankTasks(tasks,TODAY).slice(0,5);
  list.innerHTML=queue.length
    ? queue.map(({task,reason})=>`<div class="task-row"><button class="task-check ${task.status==='Completed'?'checked':''}" data-complete="${task.id}" aria-label="Toggle ${task.title}"></button><div class="task-info"><strong>${task.title}</strong><small>${reason} · ${task.category}${task.repeat?' · weekly':''}</small></div><span class="priority-pill ${priorityClass(task.priority)}" title="${task.priority} priority">${CORE.priorityChip(task.priority)}</span></div>`).join('')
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
const FOCUS_MINS_KEY='planify.focus.mins';
const FOCUS_MINS_BASE=870; // seeded demo total → 14.5 hrs
const FOCUS_DAYS_KEY='planify.focus.days';
const FOCUS_SESSIONS_KEY='planify.focus.sessions';
const FOCUS_SESSIONS_BASE=34;
/* seeded 14-day history (sums to the 870 min total above) so the
   Insights chart, streaks and week review have real data on first run */
const FOCUS_DAYS_SEED=[45,90,0,60,75,50,0,80,65,95,40,70,55,145];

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
  if(greet)greet.textContent=`${part}, ${USER_NAME}`;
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
  const completed=11+done;      // 11 seeded completions + the live board
  const total=12+tasks.length;  // 12 seeded tasks + the live board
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
      ? review.slipped.slice(0,6).map(s=>`<li><strong>${s.title}</strong><small>${s.daysOverdue}d overdue</small></li>`).join('')
      : '<li class="slip-empty">Nothing overdue — nice week.</li>';
  }
}
renderInsights();
document.querySelector('#insights-refresh')?.addEventListener('click',()=>{
  renderInsights();
  showToast('Insights refreshed');
});

/* ---- Your agenda: next 5 days from today + that day's timeline ---- */
let dashSelectedDate=null;
function dayHasEvents(day){return tasks.some(t=>t.deadline===day)||meetings.some(m=>m.date===day);}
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
    rows.push(`<div class="time-row"><time>${m.time}</time><div class="event ${m.tone==='orange'?'orange-event':'violet-event'}"><small>${m.time} — ${endLabel}</small><strong>${m.title}</strong><span>with ${m.with}</span></div></div>`);
  });
  tasks.filter(t=>t.deadline===day&&t.status!=='Completed').forEach(t=>{
    rows.push(`<div class="time-row allday"><time></time><div class="event green-event"><small>All day · deadline</small><strong>${t.title}</strong><span>${t.priority} priority · ${t.category}</span></div></div>`);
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
function notificationItems(){
  const items=[];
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
    list.innerHTML=items.map(i=>`<div class="notif-item"><span class="notif-ico ${i.tone}"><svg class="ico" aria-hidden="true"><use href="${i.icon}"/></svg></span><div><strong>${i.title}</strong><small>${i.sub}</small></div></div>`).join('');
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

/* ---- desktop reminders: real Web Notifications for deadlines + meetings ---- */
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
function syncReminderUI(){
  const btn=document.querySelector('#notif-enable');
  const status=document.querySelector('#notif-status');
  if(!btn||!status)return;
  if(typeof Notification==='undefined'){
    btn.hidden=true;
    status.textContent='This browser does not support desktop reminders.';
    return;
  }
  if(Notification.permission==='granted'){
    btn.hidden=true;
    status.textContent='Desktop reminders are on — deadlines and meetings, once per event.';
  }else if(Notification.permission==='denied'){
    btn.hidden=true;
    status.textContent='Blocked — allow notifications for this site in your browser settings.';
  }else{
    btn.hidden=false;
    status.textContent='Deadline + meeting alerts, once per event.';
  }
}
function checkReminders(force){
  if(typeof Notification==='undefined'||Notification.permission!=='granted')return 0;
  const due=CORE.planReminders({tasks,meetings,now:new Date(),seen:reminderSeen()});
  due.forEach(r=>{
    try{new Notification(r.title,{body:r.body,tag:r.key});}catch{}
    markReminderSeen(r.key);
  });
  if(due.length&&force)showToast(`${due.length} reminder${due.length>1?'s':''} sent`);
  return due.length;
}
document.querySelector('#notif-enable')?.addEventListener('click',async()=>{
  if(typeof Notification==='undefined'){showToast('This browser does not support desktop reminders');return;}
  try{
    const perm=await Notification.requestPermission();
    syncReminderUI();
    if(perm==='granted'){showToast('Desktop reminders enabled');checkReminders(true);}
    else showToast('Reminders stay off until permission is granted');
  }catch{showToast('Could not request reminder permission');}
});
syncReminderUI();
window.__reminders={
  check:()=>checkReminders(false),
  state:()=>({permission:typeof Notification==='undefined'?'unsupported':Notification.permission,seen:reminderSeen().length})
};
setInterval(()=>checkReminders(false),60000);

function filteredTasks(){
  const search=(document.querySelector('#task-search')?.value||'').toLowerCase();
  const priority=document.querySelector('#priority-filter')?.value||'all';
  const sort=document.querySelector('#task-sort')?.value||'smart';
  const list=tasks.filter(t=>(t.title.toLowerCase().includes(search)||t.description.toLowerCase().includes(search))&&(priority==='all'||t.priority===priority));
  return CORE.sortTasks(list,sort);
}

function renderTasks(){
  const statuses=['To do','In progress','Completed'];
  const data=filteredTasks();
  // FLIP: remember card positions so status changes glide instead of teleporting
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const prevRects=new Map();
  if(!reduceMotion)document.querySelectorAll('#kanban .kanban-card[data-task-id]').forEach(c=>prevRects.set(c.dataset.taskId,c.getBoundingClientRect()));
  document.querySelector('#kanban').innerHTML=statuses.map(status=>`<section class="kanban-column" data-status="${status}"><div class="column-head"><div><i></i><strong>${status}</strong><span>${data.filter(t=>t.status===status).length}</span></div><button class="card-menu" aria-label="Options"><svg class="ico" aria-hidden="true"><use href="#i-dots"/></svg></button></div>${data.filter(t=>t.status===status).map(task=>`<article class="kanban-card" draggable="true" tabindex="0" data-task-id="${task.id}" aria-label="${task.title}, ${task.priority} priority, due ${formatDate(task.deadline)}. Arrow keys move it between columns."><span class="category">${task.category}${task.repeat?' · <svg class="ico" aria-hidden="true" style="width:11px;height:11px;vertical-align:-1px"><use href="#i-repeat"/></svg>':''}</span><h3>${task.title}</h3><p>${task.description}</p><div class="kanban-foot"><time><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg> ${formatDate(task.deadline)}</time><span class="priority-pill ${priorityClass(task.priority)}" title="${task.priority} priority">${CORE.priorityChip(task.priority)}</span></div></article>`).join('')||'<p style="color:var(--muted);font-size:.72rem;text-align:center;padding:25px">No tasks here</p>'}</section>`).join('');
  document.querySelector('#task-table-body').innerHTML=data.map(task=>`<tr><td><strong>${task.title}</strong>${task.repeat?' <svg class="ico" aria-hidden="true" style="width:12px;height:12px;color:var(--green)"><use href="#i-repeat"/></svg>':''}</td><td><select class="row-status" data-status-for="${task.id}" aria-label="Status for ${task.title}">${statuses.map(s=>`<option value="${s}"${s===task.status?' selected':''}>${s}</option>`).join('')}</select></td><td><span class="priority-pill ${priorityClass(task.priority)}" title="${task.priority} priority">${CORE.priorityChip(task.priority)}</span></td><td>${formatDate(task.deadline)}</td><td><button class="card-menu" data-delete-task="${task.id}">Delete</button></td></tr>`).join('');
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
}

/* ---- recurring tasks: completing a weekly task schedules next week's copy ---- */
let recurringSeq=0;
function spawnRecurring(task){
  if(!task||!task.repeat)return null;
  const spawned=CORE.recurringCopy(task,Date.now()+(recurringSeq++));
  tasks.push(spawned);
  return spawned;
}
function unspawnRecurring(spawned){
  if(!spawned)return;
  const i=tasks.indexOf(spawned);
  if(i>-1)tasks.splice(i,1);
}

/* Task transition function (Updated By Gusnam)*/
function transitionTask(task, nextStatus, message) {
  const prev = task.status;

  if (prev === nextStatus) {
    return { undo: null, changed: false };
  }

  task.status = nextStatus;
  renderTasks();

  // Save the new status in the database for logged-in users.
  if (tasksAreRemote) {
    
    taskApi('update', {
      id: String(task.id),
      title: task.title,
      description: task.description || 'No description added.',
      status: toDatabaseStatus(nextStatus),
      priority: toDatabasePriority(task.priority),
      due_date: task.deadline,
      category: task.category || 'Study',
      repeat: task.repeat ? '1' : '0'
    }).catch(error => {
      task.status = prev;
      renderTasks();
      showToast('Could not save task status: ' + error.message);
    });

  }

  const spawned = nextStatus === 'Completed'
    ? spawnRecurring(task)
    : null;

  if (nextStatus === 'Completed') {
    playTaskSound();
  }

  const finalMessage = spawned
    ? 'Task completed — next week’s copy is scheduled'
    : message;

  return {
    changed: true,
    message: finalMessage,
    undo: () => {
      task.status = prev;
      unspawnRecurring(spawned);
      renderTasks();

      // The next step will also persist undo actions.
    }
  };
}

document.addEventListener('click',e=>{
  const complete=e.target.closest('[data-complete]');
  if(complete){const task=tasks.find(t=>t.id===Number(complete.dataset.complete));if(task){const next=task.status==='Completed'?'To do':'Completed';const t=transitionTask(task,next,next==='Completed'?'Task completed — nice work!':'Task moved back to your list');if(t.changed)showToast(t.message,t.undo);}}
  
  // delete task (Updated By Gusnam)
  const del = e.target.closest('[data-delete-task]');

  if (del) {
    const index = tasks.findIndex(
      t => t.id === Number(del.dataset.deleteTask)
    );

    if (index === -1) return;

    const removed = tasks[index];

    if (tasksAreRemote) {
      taskApi('delete', { id: String(removed.id) })
        .then(async () => {
          await loadTasksFromDatabase();
          showToast('Task deleted');
        })
        .catch(error => showToast(error.message));
    } else {
      tasks.splice(index, 1);
      renderTasks();

      showToast('Task deleted', () => {
        tasks.splice(index, 0, removed);
        renderTasks();
      });
    }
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
});
kanbanEl.addEventListener('dragend',e=>{
  e.target.closest('.kanban-card')?.classList.remove('dragging');
  kanbanEl.querySelectorAll('.kanban-column.drop-target').forEach(c=>c.classList.remove('drop-target'));
  draggedId=null;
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

function openModal(id){document.querySelector(id).hidden=false;document.body.style.overflow='hidden'}
function closeModals(){document.querySelectorAll('.modal').forEach(m=>m.hidden=true);document.body.style.overflow=''}
document.querySelectorAll('[data-action="new-task"]').forEach(b=>b.addEventListener('click',()=>openModal('#task-modal')));
document.querySelectorAll('[data-action="new-slot"]').forEach(b=>b.addEventListener('click',()=>openModal('#slot-modal')));
document.querySelectorAll('[data-close-modal]').forEach(b=>b.addEventListener('click',closeModals));


// new task form: validate, send to API, refresh board, reset form, close modal, show toast (By Gusnam)
document.querySelector('#task-form').addEventListener('submit', async e => {
  e.preventDefault();

  const title = document.querySelector('#new-task-title').value.trim();
  const description =
    document.querySelector('#new-task-description').value.trim() ||
    'No description added.';

  const deadline = document.querySelector('#new-task-deadline').value;
  const priority = document.querySelector('#new-task-priority').value;
  const status = document.querySelector('#new-task-status').value;
  const category = document.querySelector('#new-task-category').value;
  const repeat = document.querySelector('#new-task-repeat').checked ? 1 : 0;


  try {
    if (!tasksAreRemote) {
      tasks.unshift({
        id: Date.now(),
        title,
        description,
        deadline,
        priority,
        status,
        category,
        repeat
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
      category: document.querySelector('#new-task-category').value,
      repeat: document.querySelector('#new-task-repeat').checked ? '1' : '0'
    });


    await loadTasksFromDatabase();

    e.target.reset();
    closeModals();
    showToast('Task created successfully');
  } catch (error) {
    showToast(error.message);
  }
});


document.querySelector('#slot-form').addEventListener('submit',e=>{e.preventDefault();const date=document.querySelector('#slot-date').value;const start=document.querySelector('#slot-start').value;const end=document.querySelector('#slot-end').value;if(end<=start){showToast('End time must be after the start time');return}e.target.reset();closeModals();showToast(`Availability published for ${formatDate(date)}, ${start}–${end}`);});

function buildCalendar(){
  const grid=document.querySelector('#month-grid');
  const monthLabel=new Date(calYear,calMonth,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  document.querySelector('#cal-title').textContent=monthLabel;
  document.querySelector('#cal-eyebrow').textContent=monthLabel;

  // events keyed by ISO date: task deadlines + booked meetings
  const events={};
  tasks.forEach(t=>{(events[t.deadline]=events[t.deadline]||[]).push({kind:'task',label:t.title,time:'',sub:`${t.priority} priority · ${t.category}`})});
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
    const chips=dayEvents.slice(0,2).map(ev=>`<span class="calendar-event ${ev.kind}">${ev.label}</span>`).join('');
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

  const dayTasks=tasks.filter(t=>t.deadline===calSelected).map(t=>({kind:'task',label:t.title,time:t.deadline===calSelected?'All day':'',sub:`${t.priority} priority · ${t.category}`}));
  const dayMeetings=meetings.filter(m=>m.date===calSelected).map(m=>({kind:'meeting',label:m.title,time:m.time,sub:`with ${m.with}`,tone:m.tone}));
  const items=[...dayMeetings.sort((a,b)=>a.time.localeCompare(b.time)),...dayTasks];

  const box=document.querySelector('#agenda-events');
  if(!items.length){
    box.innerHTML=`<div class="agenda-empty"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><strong>Nothing scheduled</strong><p>A clear day — enjoy it or plan something new.</p></div>`;
    return;
  }
  box.innerHTML=items.map(ev=>`<div class="agenda-item ${ev.kind==='task'?'task-agenda':(ev.tone==='orange'?'orange-event':'violet-event')}">${ev.time?`<time>${ev.time}</time>`:'<time>·</time>'}<div><strong>${ev.label}</strong><small>${ev.sub}</small></div></div>`).join('');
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
  tasks.forEach(t=>{(byDate[t.deadline]=byDate[t.deadline]||[]).push({kind:'task',label:t.title})});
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
    return `<div class="week-allday-cell">${items.map(t=>`<span class="calendar-event task">${t.label}</span>`).join('')}</div>`;
  }).join('')}</div>`;
  const times=`<div class="week-times">${Array.from({length:H1-H0},(_,i)=>`<span style="top:${i*HRS}px">${String(H0+i).padStart(2,'0')}:00</span>`).join('')}</div>`;
  const cols=isos.map(iso=>{
    const evs=(byDate[iso]||[]).filter(e=>e.kind==='meeting').map(m=>{
      const [hh,mm]=m.time.split(':').map(Number);
      if(hh<H0||hh>=H1)return '';
      const top=(hh-H0)*HRS+Math.round(mm/60*HRS);
      return `<div class="week-event ${m.tone==='orange'?'orange':''}" style="top:${top}px"><strong>${m.label}</strong><small>${m.time} · with ${m.with}</small></div>`;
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
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Planify//Front-end prototype//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Planify'];
  meetings.forEach(m=>{
    const start=new Date(`${m.date}T${m.time}:00`);
    const end=new Date(start.getTime()+60*60*1000);
    lines.push('BEGIN:VEVENT',`UID:planify-meeting-${m.id}@planify`,`DTSTAMP:${stamp}`,
      `DTSTART:${fmtLocal(start)}`,`DTEND:${fmtLocal(end)}`,
      `SUMMARY:${icsEscape(m.title)}`,`DESCRIPTION:${icsEscape('with '+m.with)}`,'END:VEVENT');
  });
  tasks.forEach(t=>{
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

/* ---- ICS import: pull a class schedule from Google/Outlook (.ics) ----
   timed events become meetings, all-day events become tasks, and anything
   already present (same title + day) is skipped. */
let importSeq=0;
const icsFileInput=document.querySelector('#ics-file');
document.querySelector('#cal-import')?.addEventListener('click',()=>icsFileInput?.click());
if(icsFileInput)icsFileInput.addEventListener('change',async()=>{
  const file=icsFileInput.files&&icsFileInput.files[0];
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
    icsFileInput.value='';
  }
});

function renderProviders(list=providers){
  const grid=document.querySelector('#provider-grid');
  if(!list.length){
    grid.innerHTML=`<div class="provider-empty"><strong>No providers match your search</strong>Try a different name, role or skill — or clear the search to see everyone.</div>`;
    return;
  }
  grid.innerHTML=list.map(p=>`<article class="provider-card ${selectedProvider?.id===p.id?'selected':''}" data-provider="${p.id}"><div class="provider-top"><div class="avatar" style="background:${p.color}">${p.initials}</div><div><h3>${p.name}</h3><p>${p.role}</p></div><span class="rating"><svg class="ico" aria-hidden="true"><use href="#i-star"/></svg> ${p.rating}</span></div><p>${p.bio}</p><div class="skill-row">${p.skills.map(s=>`<span>${s}</span>`).join('')}</div><div class="provider-foot"><span class="available-now">● Available this week</span><span>${p.slots.length} slots <svg class="ico" aria-hidden="true"><use href="#i-arrow-r"/></svg></span></div></article>`).join('');
}

function filteredProviders(){
  const q=document.querySelector('#provider-search').value.toLowerCase();
  return providers.filter(p=>{
    const chipOK=selectedChip==='all'||p.tags.includes(selectedChip);
    const textOK=`${p.name} ${p.role} ${p.skills.join(' ')}`.toLowerCase().includes(q);
    return chipOK&&textOK;
  });
}

function renderBookingSummary(){
  const box=document.querySelector('#booking-summary');
  if(!selectedProvider){box.innerHTML=emptyBookingHTML;return;}
  // next 7 bookable days starting today
  const days=[];
  for(let i=0;i<7;i++){const d=new Date();d.setDate(d.getDate()+i);days.push(isoDate(d));}
  if(!days.includes(bookDate))bookDate=days[0];
  const dateLabel=new Date(`${bookDate}T12:00:00`).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  box.innerHTML=`<div class="selected-provider"><div class="avatar" style="background:${selectedProvider.color}">${selectedProvider.initials}</div><div><strong>${selectedProvider.name}</strong><small>${selectedProvider.role}</small></div></div><p class="slot-date">Choose a day</p><div class="date-strip">${days.map(d=>`<button type="button" class="date-day ${d===bookDate?'selected':''}" data-book-date="${d}"><span>${new Date(`${d}T12:00:00`).toLocaleDateString('en-GB',{weekday:'short'})}</span><strong>${new Date(`${d}T12:00:00`).getDate()}</strong></button>`).join('')}</div><p class="slot-date">${dateLabel}</p><div class="slots">${selectedProvider.slots.map(s=>`<button class="slot ${selectedSlot===s?'selected':''}" data-slot="${s}">${s}</button>`).join('')}</div><p class="slot-date">Meeting details</p><label class="settings-form"><textarea id="booking-note" rows="3" placeholder="What would you like to discuss?"></textarea></label><button class="primary-button full booking-confirm" id="confirm-booking" ${selectedSlot?'':'disabled'}>Confirm appointment</button>`;
}

document.querySelector('#provider-grid').addEventListener('click',e=>{const card=e.target.closest('[data-provider]');if(!card)return;selectedProvider=providers.find(p=>p.id===Number(card.dataset.provider));selectedSlot=null;renderProviders(filteredProviders());renderBookingSummary();});
document.querySelector('#booking-summary').addEventListener('click',e=>{
  const day=e.target.closest('[data-book-date]');
  if(day){bookDate=day.dataset.bookDate;selectedSlot=null;renderBookingSummary();return;}
  const slot=e.target.closest('[data-slot]');
  if(slot){selectedSlot=slot.dataset.slot;renderBookingSummary();return;}
  if(e.target.id==='confirm-booking'&&selectedSlot){
    const note=document.querySelector('#booking-note').value.trim();
    meetings.push({id:'m'+Date.now(),date:bookDate,time:selectedSlot,title:note?note.slice(0,40):`Meeting with ${selectedProvider.name}`,with:selectedProvider.name,tone:'violet'});
    const label=new Date(`${bookDate}T12:00:00`).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
    showToast(`Appointment booked with ${selectedProvider.name} — ${label} at ${selectedSlot}`);
    selectedSlot=null;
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

function renderAvailability(){document.querySelector('#availability-days').innerHTML=availability.map((d,i)=>`<div class="availability-day"><strong>${d.day}</strong><label class="switch-row"><input data-day-toggle="${i}" type="checkbox" ${d.enabled?'checked':''} aria-label="Enable ${d.day}"><span></span></label><div class="hours"><input type="time" value="${d.start}" aria-label="${d.day} start time" ${d.enabled?'':'disabled style="opacity:.4"'}><span>to</span><input type="time" value="${d.end}" aria-label="${d.day} end time" ${d.enabled?'':'disabled style="opacity:.4"'}></div><button class="remove-hour" aria-label="Remove ${d.day} hours"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button></div>`).join('')}
document.querySelector('#availability-days').addEventListener('change',e=>{if(e.target.matches('[data-day-toggle]')){availability[Number(e.target.dataset.dayToggle)].enabled=e.target.checked;renderAvailability();showToast('Availability updated');}});
document.querySelector('#copy-link').addEventListener('click',async()=>{try{await navigator.clipboard.writeText('https://planify.ma/abderrahmane')}catch{}showToast('Booking link copied');});

// ---- Settings: tab switching ----
document.querySelector('.settings-nav').addEventListener('click',e=>{
  const tab=e.target.closest('[data-settings-tab]');
  if(!tab)return;
  document.querySelectorAll('.settings-nav button').forEach(b=>b.classList.toggle('active',b===tab));
  document.querySelectorAll('[data-settings-panel]').forEach(panel=>{
    panel.hidden=panel.dataset.settingsPanel!==tab.dataset.settingsTab;
  });
});

// ---- Settings: profile form ----
const settingsForm=document.querySelector('#settings-form');
const profileUniversity=settingsForm.elements.namedItem('university');
const profileEmail=settingsForm.elements.namedItem('email');
const profileEmailHint=document.querySelector('#profile-email-hint');
/* the University select is fed from the shared university list */
if(profileUniversity&&window.planifyUniversityOptions){
  profileUniversity.innerHTML=window.planifyUniversityOptions('emsi');
}
function syncProfileEmail(){
  const id=profileUniversity?profileUniversity.value:'';
  const info=window.planifyUniversityHint?window.planifyUniversityHint(id):{placeholder:'you@example.com',hint:'Any valid e-mail address.'};
  if(profileEmail){
    profileEmail.placeholder=info.placeholder;
    profileEmail.setCustomValidity('');
  }
  if(profileEmailHint)profileEmailHint.textContent=info.hint;
}
function validateProfileEmail(){
  if(!profileEmail||!window.planifyEmailError)return;
  profileEmail.setCustomValidity(window.planifyEmailError(profileUniversity?profileUniversity.value:'',profileEmail.value));
}
if(profileUniversity)profileUniversity.addEventListener('change',()=>{syncProfileEmail();validateProfileEmail();});
if(profileEmail)profileEmail.addEventListener('input',()=>{if(profileUniversity&&profileUniversity.value)validateProfileEmail();else if(profileEmail)profileEmail.setCustomValidity('');});
syncProfileEmail();

// ---- Settings: profile photo (client-side preview, 2 MB guard) ----
const photoInput=document.querySelector('#photo-input');
document.querySelector('#change-photo').addEventListener('click',()=>photoInput.click());
photoInput.addEventListener('change',()=>{
  const file=photoInput.files[0];
  if(!file)return;
  if(!/image\/(png|jpe?g)/.test(file.type)){showToast('Please choose a JPG or PNG image');photoInput.value='';return;}
  if(file.size>2*1024*1024){showToast('Image must be 2 MB or less');photoInput.value='';return;}
  const reader=new FileReader();
  reader.onload=()=>{
    const avatar=document.querySelector('#profile-avatar');
    avatar.style.backgroundImage=`url(${reader.result})`;
    avatar.textContent='';
    showToast('Profile photo updated');
  };
  reader.readAsDataURL(file);
});

// ---- Settings: notifications ----
document.querySelector('[data-settings-panel="notifications"]').addEventListener('change',e=>{
  const row=e.target.closest('.notif-row');
  if(!row)return;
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
const mqDark=window.matchMedia('(prefers-color-scheme: dark)');
let themeChoice=store.get('planify.theme','light');
/* two palettes: light mode and dark mode each keep their own accent choice.
   The legacy single key seeds both, so an existing choice migrates cleanly. */
let accentLight=store.get('planify.accent.light',store.get('planify.accent','green'));
let accentDark=store.get('planify.accent.dark',store.get('planify.accent','green'));
let densityChoice=store.get('planify.density','comfortable');
let textsizeChoice=store.get('planify.textsize','default');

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

document.querySelector('#theme-toggle').addEventListener('click',()=>{
  themeChoice=document.documentElement.dataset.theme==='dark'?'light':'dark';
  applyTheme();
  showToast(themeChoice==='dark'?'Dark mode on':'Light mode on');
});
document.querySelector('#theme-segment').addEventListener('click',e=>{
  const b=e.target.closest('[data-theme-choice]');
  if(!b)return;
  themeChoice=b.dataset.themeChoice;
  applyTheme();
  showToast(themeChoice==='system'?'Theme follows your system':themeChoice==='dark'?'Dark mode on':'Light mode on');
});
mqDark.addEventListener('change',()=>{if(themeChoice==='system')applyTheme();});
document.querySelector('#accent-swatches').addEventListener('click',e=>{
  const b=e.target.closest('[data-accent-choice]');
  if(!b)return;
  accentLight=b.dataset.accentChoice;
  applyAccent();
  showToast('Accent colour updated for light mode');
});
document.querySelector('#accent-swatches-dark').addEventListener('click',e=>{
  const b=e.target.closest('[data-accent-dark-choice]');
  if(!b)return;
  accentDark=b.dataset.accentDarkChoice;
  applyAccent();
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
  {id:'gong',    name:'Deep Gong',    hint:'Long, low resonance'}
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

function tone(ctx,dest,{freq,to,dur,type='sine',gain=.3,at=0,attack=.006}){
  const t0=ctx.currentTime+at;
  const osc=ctx.createOscillator();
  const g=ctx.createGain();
  osc.type=type;
  osc.frequency.setValueAtTime(freq,t0);
  if(to)osc.frequency.exponentialRampToValueAtTime(to,t0+dur);
  g.gain.setValueAtTime(.0001,t0);
  g.gain.exponentialRampToValueAtTime(Math.max(.001,gain),t0+attack);
  g.gain.exponentialRampToValueAtTime(.0001,t0+attack+dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0+attack+dur+.06);
}
function renderCue(ctx,dest,id){
  switch(id){
    case 'ding':
      tone(ctx,dest,{freq:1568,dur:.45,type:'triangle',gain:.32});
      tone(ctx,dest,{freq:3136,dur:.28,gain:.1,attack:.004});
      break;
    case 'bell':
      [[523.25,.26,.9],[784,.18,.8],[1046.5,.13,.7],[1568,.07,.6]].forEach(([f,g,d],i)=>
        tone(ctx,dest,{freq:f,dur:d,gain:g,at:i*.02}));
      break;
    case 'chord':
      [523.25,659.25,783.99].forEach((f,i)=>tone(ctx,dest,{freq:f,dur:.85,type:'triangle',gain:.16,at:i*.09}));
      break;
    case 'droplet':
      tone(ctx,dest,{freq:1245,to:392,dur:.32,gain:.34});
      break;
    case 'rise':
      tone(ctx,dest,{freq:220,to:880,dur:.5,type:'sawtooth',gain:.13,attack:.03});
      break;
    case 'pop':
      tone(ctx,dest,{freq:392,to:740,dur:.14,type:'square',gain:.18});
      break;
    case 'alarm':
      [0,.26].forEach(at=>{
        tone(ctx,dest,{freq:880,dur:.14,gain:.24,at,attack:.01});
        tone(ctx,dest,{freq:660,dur:.14,gain:.2,at:at+.14,attack:.01});
      });
      break;
    case 'sparkle':
      [1046.5,1318.5,1174.7,1568,1318.5,1760].forEach((f,i)=>
        tone(ctx,dest,{freq:f,dur:.5,type:'triangle',gain:.13,at:i*.055,attack:.004}));
      break;
    case 'gong':
      tone(ctx,dest,{freq:130.8,dur:1.6,gain:.3,attack:.01});
      tone(ctx,dest,{freq:196,dur:1.4,gain:.16,attack:.02});
      tone(ctx,dest,{freq:261.6,dur:1.2,gain:.09,at:.05,attack:.02});
      break;
    default: /* chime */
      tone(ctx,dest,{freq:880,dur:.9,gain:.26});
      tone(ctx,dest,{freq:1174.7,dur:.8,gain:.18,at:.14});
      tone(ctx,dest,{freq:1760,dur:.65,gain:.07,at:.14});
      break;
  }
}
function playCue(id){
  const ctx=getAudioCtx();
  if(!ctx)return false;
  try{
    const master=ctx.createGain();
    master.gain.value=(soundVolume/100)*.6;
    const lp=ctx.createBiquadFilter();
    lp.type='lowpass';
    lp.frequency.value=9000;
    lp.connect(master);
    master.connect(ctx.destination);
    renderCue(ctx,lp,id||soundCue);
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

/* ---------- Focus timer (pomodoro) ---------- */
const TIMER_DURATIONS={focus:25*60,'break':5*60};
let timerMode='focus';
let timerLeft=TIMER_DURATIONS.focus;
let timerTick=null;
let timerRunning=false;
let focusSessions=0;
const timerTimeEl=document.querySelector('#timer-time');
const timerStateEl=document.querySelector('#timer-state');
const timerToggleEl=document.querySelector('#timer-toggle');
const timerToggleLabel=document.querySelector('#timer-toggle-label');

function syncTimerModeButtons(){
  document.querySelectorAll('[data-timer-mode]').forEach(b=>{
    const on=b.dataset.timerMode===timerMode;
    b.classList.toggle('active',on);
    b.setAttribute('aria-pressed',String(on));
  });
}
function renderTimer(){
  const m=Math.floor(timerLeft/60),s=timerLeft%60;
  timerTimeEl.textContent=`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  timerStateEl.textContent=timerRunning
    ?(timerMode==='focus'?'Focusing…':'On a break')
    :(timerLeft===TIMER_DURATIONS[timerMode]
      ?(timerMode==='focus'?'Ready to focus':'Ready for a break')
      :'Paused');
  timerToggleLabel.textContent=timerRunning?'Pause':'Start';
  timerToggleEl.querySelector('use').setAttribute('href',timerRunning?'#i-pause':'#i-play');
  const done=focusSessions%4;
  document.querySelectorAll('#timer-dots i').forEach((dot,i)=>{
    dot.classList.toggle('done',i<done);
    dot.classList.toggle('active',timerRunning&&timerMode==='focus'&&i===done);
  });
}
function stopTimer(){clearInterval(timerTick);timerTick=null;timerRunning=false}
function finishSession(){
  stopTimer();
  playFinishSound();
  if(timerMode==='focus'){
    focusSessions++;
    addFocusMins(25);
    showToast('Focus block complete — 25 min added to Focus time');
    timerMode='break';
  }else{
    showToast('Break over — ready for another focus block');
    timerMode='focus';
  }
  timerLeft=TIMER_DURATIONS[timerMode];
  syncTimerModeButtons();
  renderTimer();
}
function startTimer(){
  if(timerRunning)return;
  timerRunning=true;
  timerTick=setInterval(()=>{
    timerLeft--;
    if(timerLeft<=0){finishSession();return}
    renderTimer();
  },1000);
  renderTimer();
}
timerToggleEl.addEventListener('click',()=>{if(timerRunning){stopTimer();renderTimer()}else{startTimer()}});
document.querySelector('#timer-reset').addEventListener('click',()=>{stopTimer();timerLeft=TIMER_DURATIONS[timerMode];renderTimer()});
document.querySelectorAll('[data-timer-mode]').forEach(btn=>btn.addEventListener('click',()=>{
  stopTimer();
  timerMode=btn.dataset.timerMode;
  timerLeft=TIMER_DURATIONS[timerMode];
  syncTimerModeButtons();
  renderTimer();
}));
renderTimer();
/* test seam: lets the suites drive a session to completion without waiting 25 min */
window.__focusTimer={
  finish:finishSession,
  state:()=>({mode:timerMode,left:timerLeft,running:timerRunning,sessions:focusSessions})
};

/* ---------- Focus session (chooser) + zen focus mode ---------- */
let fsTaskId=0;   // 0 → just the timer
let fsMins=25;

function openFocusSession(){
  const list=document.querySelector('#fs-task-list');
  const openTasks=tasks.filter(t=>t.status!=='Completed').slice(0,4);
  list.innerHTML=`<button type="button" class="fs-choice${fsTaskId===0?' active':''}" data-task="0" role="radio" aria-checked="${fsTaskId===0}">Just the timer</button>`+
    openTasks.map(t=>`<button type="button" class="fs-choice${fsTaskId===t.id?' active':''}" data-task="${t.id}" role="radio" aria-checked="${fsTaskId===t.id}">${t.title}</button>`).join('');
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
  zen.phase='countdown';
  clearInterval(zen.tick);
  zen.tick=setInterval(()=>{
    zen.left--;
    if(zen.left<=0){completeZen();return;}
    renderZenClock();
  },1000);
  renderZenClock();
}
function renderZenClock(){
  const m=Math.floor(zen.left/60),s=zen.left%60;
  document.querySelector('#zen-clock').textContent=`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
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
    const prev=task.status;
    task.status='Completed';
    const spawned=spawnRecurring(task);
    playTaskSound();
    renderTasks();
    undo=()=>{task.status=prev;unspawnRecurring(spawned);renderTasks();};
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
function resetLeaveButton(){
  const btn=document.querySelector('#zen-leave');
  btn.classList.remove('danger');
  btn.textContent='Leave focus mode';
}
function leaveZenNow(){
  const task=zen.task;
  closeZen();
  if(task&&task.status!=='Completed'){
    task.status='In progress';
    renderTasks();
    showToast(`Focus session ended early — “${task.title}” marked In progress`);
  }else{
    showToast('Focus session ended early');
  }
}
function closeZen(){
  clearInterval(zen.tick);zen.tick=null;
  clearTimeout(zen.welcomeTimer);
  clearTimeout(zen.confirmTimer);
  zen.active=false;zen.phase='idle';zen.confirmLeave=false;zen.pendingToast=null;
  document.querySelector('#zen-overlay').hidden=true;
  document.body.classList.remove('zen-on');
}
document.querySelector('#zen-begin').addEventListener('click',showZenStage);
document.querySelector('#zen-leave').addEventListener('click',()=>{
  if(!zen.active)return;
  if(!zen.confirmLeave){
    zen.confirmLeave=true;
    const btn=document.querySelector('#zen-leave');
    btn.classList.add('danger');
    btn.textContent='Click again to confirm — task marked In progress';
    zen.confirmTimer=setTimeout(()=>{zen.confirmLeave=false;resetLeaveButton();},4000);
    return;
  }
  leaveZenNow();
});
/* test seam: the suites drive the flow without waiting on wall-clock time */
window.__zen={
  start:(mins,taskId)=>{const task=taskId?tasks.find(t=>t.id===taskId)||null:null;startZen(mins||25,task,true);},
  welcome:()=>startZen(25,null,false),
  state:()=>({active:zen.active,phase:zen.phase,mins:zen.mins,left:zen.left,taskId:zen.taskId,confirmLeave:zen.confirmLeave}),
  clock:()=>document.querySelector('#zen-clock').textContent,
  fastForward:()=>{if(zen.active&&zen.phase==='countdown'){zen.left=0;completeZen();}},
  leave:()=>{if(zen.active){zen.confirmLeave=true;clearTimeout(zen.confirmTimer);leaveZenNow();}}
};

document.querySelector('#menu-button').addEventListener('click',()=>{document.querySelector('#sidebar').classList.add('open');document.querySelector('#mobile-overlay').classList.add('show')});
document.querySelector('#mobile-overlay').addEventListener('click',()=>{document.querySelector('#sidebar').classList.remove('open');document.querySelector('#mobile-overlay').classList.remove('show')});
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
  {name:'Book a meeting',hash:'booking',icon:'#i-search'},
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
    const group=item.group!==lastGroup?`<div class="palette-group">${item.group}</div>`:'';
    lastGroup=item.group;
    return `${group}<button type="button" class="palette-item" role="option" data-palette-index="${i}" aria-selected="${i===paletteIndex}"><svg class="ico" aria-hidden="true"><use href="${item.icon}"/></svg><span>${item.label}</span>${item.hint?`<small>${item.hint}</small>`:''}</button>`;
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
    const done=()=>{intro.remove();route();};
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

  const hash=location.hash.replace('#','');
  if(hash&&document.querySelector(`#page-${hash}`))finish(true);
}
initIntro();

renderTasks();buildCalendar();renderProviders();renderAvailability();renderGreeting();renderInsights();route();

/* Gusnam made his touch here also */
/* Session management (login, logout, token refresh)*/
(async function initializeTaskBackend() {
  const session = await checkSessionStatus();

  if (session?.authenticated) {
    try {
      await loadTasksFromDatabase();
      showToast('Your tasks have been loaded');
    } catch (error) {
      console.error('Task loading failed:', error);
      showToast('Could not load your tasks. Please refresh.');
    }
  }
})();