import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const teams = {
  'nova-scotia-kings': { name: 'Nova Scotia Kings', city: 'Pictou County' },
  'nova-scotia-vipers': { name: 'Nova Scotia Vipers', city: 'Greater Halifax' },
  'quebec-predators': { name: 'Quebec Predators', city: 'Quebec City' },
  'montreal-sentinels': { name: 'Montreal Sentinels', city: 'Montreal' }
};
const allowedGroups = ['U9','U11','U13','U15'];
const teamLogos = {
  'nova-scotia-kings': 'nova-scotia-kings.png',
  'nova-scotia-vipers': 'nova-scotia-vipers.png',
  'quebec-predators': 'quebec-predators.png',
  'montreal-sentinels': 'montreal-sentinels.png'
};
const params = new URLSearchParams(location.search);
const teamSlug = params.get('team');
const ageGroup = (params.get('age_group') || '').toUpperCase();
const team = teams[teamSlug];
const pageType = document.body.dataset.privateTeamPage;
const message = document.querySelector('[data-team-message]');
const privateContent = document.querySelector('[data-team-private]');
const loginLink = document.querySelector('[data-team-login]');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let currentTeamStaff = [];
let teamPageClient = null;
const showMessage = (text, kind='') => { message.textContent=text; message.className=`alert${kind ? ` ${kind}` : ''}`; message.hidden=!text; };

function links() {
  const query = `team=${encodeURIComponent(teamSlug)}&age_group=${encodeURIComponent(ageGroup)}`;
  document.querySelector('[data-team-roster-tab]').href = `team-roster.html?${query}`;
  document.querySelector('[data-team-schedule-tab]').href = `team-schedule.html?${query}`;
  document.querySelector('[data-team-back]').href = `teams/${teamSlug}.html`;
}

async function initialize() {
  if (!team || !allowedGroups.includes(ageGroup)) {
    showMessage('This team or age group could not be found.', 'error');
    return;
  }
  document.title = `${team.name} ${ageGroup} ${pageType} | Kings Hockey Academy`;
  document.querySelector('[data-team-heading]').innerHTML = `${esc(team.name)}<br><em>${ageGroup} ${pageType === 'roster' ? 'ROSTER' : 'SCHEDULE'}.</em>`;
  document.querySelector('[data-team-subtitle]').textContent = `${team.city} · ${ageGroup} · Private family access`;
  links();

  const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY;
  if (!configured) { showMessage('The family access system is not connected. Please contact the academy.', 'error'); return; }
  const client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  teamPageClient = client;
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) { showMessage('Your sign-in could not be checked. Refresh or sign in again.', 'error'); return; }
  if (!sessionData.session) {
    showMessage('Sign in with your family account to view this private team page.');
    loginLink.hidden = false;
    return;
  }
  // Check staff membership independently from player/family access. Coaches
  // must not need a child attached to their account to open team pages.
  const { data: staffAccess, error: staffAccessError } = await client.rpc('kha_is_team_staff_for_team_age_group', {
    p_team_slug: teamSlug, p_age_group: ageGroup
  });
  const isTeamStaff = !staffAccessError && staffAccess === true;

  const adminPermission = pageType === 'roster' ? 'rosters.view' : 'schedules.view';
  const adminManagePermission = pageType === 'roster' ? 'rosters.manage' : 'schedules.manage';
  const [{ data: adminCanView }, { data: adminCanManage }, { data: staffCanView }, { data: staffCanManage }] = await Promise.all([
    client.rpc('kha_has_admin_permission', { p_permission: adminPermission }),
    client.rpc('kha_has_admin_permission', { p_permission: adminManagePermission }),
    client.rpc('kha_team_staff_has_responsibility', { p_team_slug: teamSlug, p_age_group: ageGroup, p_responsibility: pageType === 'roster' ? 'roster.view' : 'schedule.view' }),
    client.rpc('kha_team_staff_has_responsibility', { p_team_slug: teamSlug, p_age_group: ageGroup, p_responsibility: pageType === 'roster' ? 'roster.manage' : 'schedule.manage' }),
  ]);
  const hasAssignedFeatureAccess = adminCanView === true || adminCanManage === true || staffCanView === true || staffCanManage === true;
  const { data: isAdmin } = await client.rpc('kha_is_admin');
  if (isAdmin === true && adminCanView !== true && adminCanManage !== true) {
    showMessage('Your administrator account does not have access to this section.');
    return;
  }
  if (isTeamStaff && !hasAssignedFeatureAccess) {
    showMessage('Your active team assignment does not include access to this section. Contact the academy administrator.');
    return;
  }

  const { data: rosterProbe, error: accessError } = await client.rpc('get_team_roster', { p_team_slug: teamSlug, p_age_group: ageGroup });
  if (accessError) {
    showMessage('This account has not been granted access to this team age group. Contact the academy administrator.');
    return;
  }
  const { data: rosterDetails, error: rosterDetailsError } = await client.rpc('get_team_roster_private_details', {
    p_team_slug: teamSlug, p_age_group: ageGroup
  });
  if (rosterDetailsError) {
    showMessage('Player print details could not be loaded. Apply the latest roster details database update and refresh.', 'error');
    return;
  }
  const detailsByPlayer = new Map((rosterDetails || []).map(row => [row.player_id, row]));
  const rosterWithLeadership = (rosterProbe || []).map(player => ({
    ...player,
    date_of_birth: detailsByPlayer.get(player.player_id)?.date_of_birth || null,
    leadership_role: detailsByPlayer.get(player.player_id)?.leadership_role || null
  }));
  privateContent.hidden = false;
  if (pageType === 'roster') {
    const adminAccess = adminCanView === true || adminCanManage === true;
    const canManageRoster = staffCanManage === true || adminCanManage === true;
    const downloadButton = document.querySelector('[data-roster-download]');
    const accessLabel = document.querySelector('[data-team-access-label]');
    if (isTeamStaff && accessLabel) accessLabel.textContent = canManageRoster ? 'TEAM STAFF ROSTER MANAGEMENT' : 'TEAM STAFF ACCESS';
    if (downloadButton && (staffCanView === true || staffCanManage === true || adminAccess)) {
      downloadButton.hidden = false;
      downloadButton.addEventListener('click', () => void downloadOfficialRoster(rosterWithLeadership));
    }
    await renderRoster(rosterWithLeadership, canManageRoster);
    await renderTeamStaff(client);
  }
  else {
    scheduleCanManage = staffCanManage === true || adminCanManage === true;
    if (scheduleCanManage) document.querySelector('[data-schedule-manager]').hidden = false;
    await loadSchedule(client);
  }
}

async function renderTeamStaff(client) {
  const target = document.querySelector('[data-team-staff-list]');
  if (!target) return;
  target.innerHTML = '<p>Loading team staff…</p>';
  const { data, error } = await client.functions.invoke('manage-team-staff', {
    body: { action: 'public_list', team_slug: teamSlug, age_group: ageGroup }
  });
  if (error || data?.error) { target.innerHTML = '<p class="private-team-empty">Team staff could not be loaded.</p>'; return; }
  const staff = Array.isArray(data?.staff) ? data.staff : [];
  const labels = { head_coach: 'Head Coach', assistant_coach: 'Assistant Coach', team_manager: 'Team Manager', team_staff: 'Team Staff' };
  // One entry per registered account; combine multiple assignments into one
  // printable/display row while retaining the staff member's role labels.
  const grouped = new Map();
  for (const person of staff) {
    const email = String(person.email || '').trim();
    const key = email.toLowerCase() || String(person.display_name || 'Team Staff').toLowerCase();
    if (!grouped.has(key)) grouped.set(key, { ...person, roles: [] });
    const entry = grouped.get(key);
    const role = labels[person.staff_role] || 'Team Staff';
    if (!entry.roles.includes(role)) entry.roles.push(role);
  }
  currentTeamStaff = [...grouped.values()].map(person => ({
    display_name: person.display_name || 'Team Staff',
    email: person.email || '',
    roles: person.roles.slice()
  }));
  if (!currentTeamStaff.length) { target.innerHTML = '<p class="private-team-empty">No active staff assignments are listed for this age group.</p>'; return; }
  target.innerHTML = currentTeamStaff.map(person => {
    const email = String(person.email || '').trim();
    const contact = email
      ? `<a class="team-staff-email" href="mailto:${esc(email)}" aria-label="Email ${esc(person.display_name || 'team staff')}" title="Email ${esc(person.display_name || 'team staff')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5.5h17v13h-17z"/><path d="m4 6 8 7 8-7"/></svg></a>`
      : '';
    return `<article class="team-staff-card"><div class="team-staff-details"><h4>${esc(person.display_name || 'Team Staff')}</h4><p>${esc(person.roles.join(' · '))}</p></div>${contact}</article>`;
  }).join('');
}

function compareJerseyNumbers(a, b) {
  const rawA = String(a.jersey_number ?? '').trim();
  const rawB = String(b.jersey_number ?? '').trim();
  const hasA = rawA !== '';
  const hasB = rawB !== '';
  if (hasA !== hasB) return hasA ? -1 : 1; // Unnumbered players appear last.
  if (hasA && hasB) {
    const numA = Number(rawA);
    const numB = Number(rawB);
    const numericA = Number.isFinite(numA);
    const numericB = Number.isFinite(numB);
    if (numericA && numericB && numA !== numB) return numA - numB;
    if (numericA !== numericB) return numericA ? -1 : 1;
    const textOrder = rawA.localeCompare(rawB, undefined, { numeric: true, sensitivity: 'base' });
    if (textOrder) return textOrder;
  }
  const lastOrder = String(a.last_name || '').localeCompare(String(b.last_name || ''), undefined, { sensitivity: 'base' });
  return lastOrder || String(a.first_name || '').localeCompare(String(b.first_name || ''), undefined, { sensitivity: 'base' });
}

async function renderRoster(data, canManage = false) {
  const list = document.querySelector('[data-roster-list]');
  const sortedPlayers = [...(Array.isArray(data) ? data : [])].sort(compareJerseyNumbers);
  if (!sortedPlayers.length) list.innerHTML = '<p class="private-team-empty">No players have been assigned to this roster yet.</p>';
  else list.innerHTML = sortedPlayers.map(player => {
    const leadership = player.leadership_role === 'captain' ? '<span class="roster-leadership-badge">CAPTAIN</span>' :
      player.leadership_role === 'alternate_captain' ? '<span class="roster-leadership-badge">ALTERNATE CAPTAIN</span>' : '';
    const editor = canManage ? `<form class="private-roster-edit" data-roster-edit="${esc(player.player_id)}">
      <label>Jersey number<input type="number" name="jersey_number" min="0" max="99" step="1" inputmode="numeric" value="${esc(player.jersey_number || '')}" placeholder="—"></label>
      <label>Position<select name="position"><option value="">Unassigned</option>${['Centre', 'Left Wing', 'Right Wing', 'Defence', 'Goalie', 'Forward'].map(position => `<option value="${esc(position)}" ${player.position === position ? 'selected' : ''}>${esc(position)}</option>`).join('')}</select></label>
      <label>Leadership<select name="leadership_role"><option value="" ${!player.leadership_role ? 'selected' : ''}>None</option><option value="captain" ${player.leadership_role === 'captain' ? 'selected' : ''}>Captain</option><option value="alternate_captain" ${player.leadership_role === 'alternate_captain' ? 'selected' : ''}>Alternate Captain</option></select></label>
      <button class="button button-gold" type="submit">SAVE ROSTER DETAILS</button>
      <p class="roster-edit-feedback" data-roster-edit-feedback aria-live="polite"></p>
    </form>` : '';
    return `<article class="private-roster-card"><span class="private-roster-number">${player.jersey_number ? `#${esc(player.jersey_number)}` : '—'}</span><div class="private-roster-player"><h3>${esc(player.first_name)} ${esc(player.last_name)}</h3><p>${esc(player.position || 'POSITION TBC')}</p><div class="private-roster-leadership">${leadership}</div></div>${editor}</article>`;
  }).join('');
  if (canManage) {
    list.querySelectorAll('[data-roster-edit]').forEach(form => form.addEventListener('submit', event => void saveRosterDetails(event)));
    showMessage('Team staff roster management · update jersey numbers, positions and leadership below.', 'success');
  } else {
    showMessage('Private roster · read-only family access.', 'success');
  }
}

async function saveRosterDetails(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const playerId = form.dataset.rosterEdit;
  const feedback = form.querySelector('[data-roster-edit-feedback]');
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const rawNumber = String(values.get('jersey_number') || '').trim();
  if (rawNumber && !/^\d{1,2}$/.test(rawNumber)) {
    feedback.textContent = 'Enter a jersey number from 0 to 99.';
    feedback.classList.add('is-error');
    form.elements.jersey_number.focus();
    return;
  }
  const jerseyNumber = rawNumber ? String(Number(rawNumber)) : null;
  const position = String(values.get('position') || '').trim() || null;
  const leadershipRole = String(values.get('leadership_role') || '').trim() || null;
  button.disabled = true;
  feedback.textContent = 'Saving roster details…';
  feedback.classList.remove('is-error');
  const { data, error } = await teamPageClient
    .from('team_age_group_access')
    .update({ jersey_number: jerseyNumber, position, leadership_role: leadershipRole })
    .eq('player_id', playerId)
    .eq('team_slug', teamSlug)
    .eq('age_group', ageGroup)
    .select('id')
    .maybeSingle();
  button.disabled = false;
  if (error || !data) {
    feedback.textContent = error?.code === '23505'
      ? 'This age group already has a captain or alternate captain assigned.'
      : error?.message || 'Roster details could not be saved. Confirm the roster permissions are deployed.';
    feedback.classList.add('is-error');
    return;
  }
  feedback.textContent = 'Saved.';
  const card = form.closest('.private-roster-card');
  const number = card?.querySelector('.private-roster-number');
  const positionText = card?.querySelector('.private-roster-player p');
  const leadershipBadge = card?.querySelector('.private-roster-leadership');
  if (number) number.textContent = jerseyNumber ? `#${jerseyNumber}` : '—';
  if (positionText) positionText.textContent = position || 'POSITION TBC';
  if (leadershipBadge) leadershipBadge.innerHTML = leadershipRole === 'captain'
    ? '<span class="roster-leadership-badge">CAPTAIN</span>'
    : leadershipRole === 'alternate_captain' ? '<span class="roster-leadership-badge">ALTERNATE CAPTAIN</span>' : '';
}

async function downloadOfficialRoster(roster) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) { showMessage('Allow pop-ups for this site to print the official roster.', 'error'); return; }
  printWindow.document.write('<!doctype html><title>Preparing official roster…</title><p>Preparing official roster…</p>');
  const players = (Array.isArray(roster) ? roster : []).slice().sort(compareJerseyNumbers);
  const logo = new URL(`assets/${teamLogos[teamSlug] || 'kha-logo.png'}`, location.href).href;
  const rows = players.map(player => `<tr><td>${player.jersey_number ? `#${esc(player.jersey_number)}` : '—'}</td><td>${esc(player.first_name)} ${esc(player.last_name)}</td><td>${esc(player.date_of_birth || '—')}</td><td>${esc(player.position || '—')}</td><td>${player.leadership_role === 'captain' ? 'Captain' : player.leadership_role === 'alternate_captain' ? 'Alternate Captain' : '—'}</td></tr>`).join('');
  const staffRows = currentTeamStaff.map(person => `<tr><td>${esc(person.display_name)}</td><td>${esc(person.roles.join(' · '))}</td></tr>`).join('');
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(team?.name || 'Team')} ${esc(ageGroup)} Official Roster</title><style>
  body{font:14px Arial,sans-serif;color:#171717;margin:32px}header{display:flex;align-items:center;gap:20px;border-bottom:3px solid #b58a32;padding-bottom:16px;margin-bottom:22px}header img{width:88px;height:88px;object-fit:contain}h1{margin:0 0 6px;font-size:26px;text-transform:uppercase}header p{margin:0;color:#555}h2{font-size:17px;text-transform:uppercase;letter-spacing:.06em;margin:28px 0 10px;border-bottom:2px solid #b58a32;padding-bottom:7px}table{width:100%;border-collapse:collapse}th,td{padding:10px 9px;border-bottom:1px solid #ddd;text-align:left}th{background:#f1eee7;text-transform:uppercase;font-size:11px;letter-spacing:.06em}td:first-child{font-weight:bold;width:70px}.actions{margin:18px 0}button{padding:10px 16px;background:#171717;color:#fff;border:0;cursor:pointer}.staff-table td:first-child{width:45%}.empty{color:#666;font-style:italic}@media print{body{margin:12mm}.actions{display:none}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}}
  </style></head><body><header><img src="${logo}" alt="${esc(team?.name || 'Team')} logo"><div><h1>${esc(team?.name || 'Team')} — ${esc(ageGroup)}</h1><p>Official Team Roster · Kings Hockey Academy · Printed ${new Date().toLocaleDateString()}</p></div></header><div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div><h2>Team Members</h2><table><thead><tr><th>Jersey</th><th>Player</th><th>Date of Birth</th><th>Position</th><th>Leadership</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No players assigned to this roster.</td></tr>'}</tbody></table><h2>Team Staff</h2>${staffRows ? `<table class="staff-table"><thead><tr><th>Staff Member</th><th>Role</th></tr></thead><tbody>${staffRows}</tbody></table>` : '<p class="empty">No active team staff assignments are listed for this age group.</p>'}<script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>`);
  printWindow.document.close();
}

let currentMonth = new Date();
currentMonth = new Date(currentMonth.getFullYear(),currentMonth.getMonth(),1);
let allEvents = [];
let scheduleCanManage = false;
let scheduleClient = null;
const monthTitle = document.querySelector('[data-calendar-month]');
const calendarGrid = document.querySelector('[data-calendar-grid]');
const eventList = document.querySelector('[data-team-event-list]');
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const formatDate = value => new Date(`${value}T12:00:00Z`).toLocaleDateString('en-CA',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'});
const formatTime = value => { if(!value) return ''; const [h,m]=value.slice(0,5).split(':').map(Number); const hour=h%12||12; return `${hour}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`; };

async function loadSchedule(client) {
  scheduleClient = client;
  const first = dateKey(currentMonth);
  const lastDate = new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,0);
  const last = dateKey(lastDate);
  const { data, error } = await client.from('team_schedule_events').select('id,title,event_type,event_date,start_time,end_time,location,details')
    .eq('team_slug',teamSlug).eq('age_group',ageGroup).gte('event_date',first).lte('event_date',last).order('event_date').order('start_time');
  if (error) {
    privateContent.hidden=true;
    showMessage('The team schedule could not be loaded. Please contact the academy administrator.', 'error');
    return;
  }
  allEvents = data || [];
  const today = dateKey(new Date());
  const { data: upcoming, error: upcomingError } = await client.from('team_schedule_events').select('id,title,event_type,event_date,start_time,end_time,location,details')
    .eq('team_slug',teamSlug).eq('age_group',ageGroup).gte('event_date',today).order('event_date').order('start_time').limit(30);
  const combined = new Map(allEvents.map(item => [item.id, item]));
  if (!upcomingError) for (const item of (upcoming || [])) combined.set(item.id, item);
  allEvents = [...combined.values()];
  renderCalendar();
  renderEvents(upcomingError ? (data || []) : (upcoming || []));
  showMessage(scheduleCanManage ? 'Private team schedule · authorized team management.' : 'Private team schedule · read-only family access.', 'success');
}

function renderCalendar() {
  monthTitle.textContent = currentMonth.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const start = new Date(currentMonth.getFullYear(),currentMonth.getMonth(),1);
  const offset = (start.getDay()+6)%7;
  const gridStart = new Date(start); gridStart.setDate(start.getDate()-offset);
  const headers = ['MON','TUE','WED','THU','FRI','SAT','SUN'].map(day=>`<div class="team-calendar-weekday">${day}</div>`).join('');
  let days='';
  for(let i=0;i<42;i++){
    const date=new Date(gridStart); date.setDate(gridStart.getDate()+i);
    const key=dateKey(date);
    const events=allEvents.filter(event=>event.event_date===key);
    days+=`<div class="team-calendar-day ${date.getMonth()!==currentMonth.getMonth()?'is-outside':''} ${key===dateKey(new Date())?'is-today':''}"><span>${date.getDate()}</span>${events.slice(0,2).map(event=>`<small title="${esc(event.title)}">${esc(event.title)}</small>`).join('')}${events.length>2?`<small>+${events.length-2} more</small>`:''}</div>`;
  }
  calendarGrid.innerHTML=headers+days;
}
function renderEvents(events) {
  if(!events.length){eventList.innerHTML='<p class="private-team-empty">No upcoming events have been posted for this team.</p>';return;}
  eventList.innerHTML=events.map(event=>`<article class="team-event-card"><div class="team-event-date"><strong>${esc(new Date(`${event.event_date}T12:00:00Z`).toLocaleDateString('en-CA',{timeZone:'UTC',day:'2-digit'}))}</strong><span>${esc(new Date(`${event.event_date}T12:00:00Z`).toLocaleDateString('en-CA',{timeZone:'UTC',month:'short'}).toUpperCase())}</span></div><div class="team-event-copy"><p class="eyebrow dark">${esc(event.event_type)}</p><h3>${esc(event.title)}</h3><p>${esc(formatDate(event.event_date))}${event.start_time?` · ${esc(formatTime(event.start_time))}`:''}${event.end_time?`–${esc(formatTime(event.end_time))}`:''}</p>${event.location?`<p>${esc(event.location)}</p>`:''}${event.details?`<p>${esc(event.details)}</p>`:''}${scheduleCanManage?`<div class="team-event-actions"><button type="button" data-event-edit="${esc(event.id)}">EDIT</button><button type="button" data-event-delete="${esc(event.id)}">DELETE</button></div>`:''}</div></article>`).join('');
  eventList.querySelectorAll('[data-event-edit]').forEach(button=>button.addEventListener('click',()=>editScheduleEvent(button.dataset.eventEdit)));
  eventList.querySelectorAll('[data-event-delete]').forEach(button=>button.addEventListener('click',()=>deleteScheduleEvent(button.dataset.eventDelete)));
}

const scheduleForm = document.querySelector('[data-schedule-event-form]');
const scheduleFeedback = document.querySelector('[data-schedule-feedback]');
function scheduleNotice(text, error=false){ if(scheduleFeedback){scheduleFeedback.textContent=text;scheduleFeedback.classList.toggle('is-error',error);} }
function resetScheduleForm(){ if(!scheduleForm)return; scheduleForm.reset(); scheduleForm.elements.namedItem('id').value=''; scheduleForm.querySelector('[data-schedule-save]').textContent='ADD EVENT'; scheduleForm.querySelector('[data-schedule-cancel]').hidden=true; }
function editScheduleEvent(id){ const event=allEvents.find(item=>item.id===id); if(!event)return; const f=scheduleForm.elements; ['id','title','event_type','event_date','start_time','end_time','location','details'].forEach(key=>{f.namedItem(key).value=event[key]||'';}); scheduleForm.querySelector('[data-schedule-save]').textContent='SAVE CHANGES'; scheduleForm.querySelector('[data-schedule-cancel]').hidden=false; scheduleForm.scrollIntoView({behavior:'smooth',block:'center'}); }
async function deleteScheduleEvent(id){ const event=allEvents.find(item=>item.id===id); if(!event||!confirm(`Delete “${event.title}” from this team schedule?`))return; const {error}=await scheduleClient.from('team_schedule_events').delete().eq('id',id).eq('team_slug',teamSlug).eq('age_group',ageGroup); if(error){scheduleNotice(error.message,true);return;} scheduleNotice('Schedule event deleted.'); await loadSchedule(scheduleClient); }
if(scheduleForm){ scheduleForm.addEventListener('submit',async event=>{event.preventDefault();if(!scheduleCanManage)return;const f=new FormData(scheduleForm);const id=String(f.get('id')||'');const payload={team_slug:teamSlug,age_group:ageGroup,title:String(f.get('title')||'').trim(),event_type:String(f.get('event_type')||'Other'),event_date:String(f.get('event_date')||''),start_time:f.get('start_time')||null,end_time:f.get('end_time')||null,location:String(f.get('location')||'').trim()||null,details:String(f.get('details')||'').trim()||null,updated_at:new Date().toISOString()};if(payload.start_time&&payload.end_time&&payload.end_time<=payload.start_time){scheduleNotice('End time must be later than start time. For an event crossing midnight, leave the end time blank and explain it in Details.',true);return;}if(!id)payload.created_by=(await scheduleClient.auth.getUser()).data.user.id;const button=scheduleForm.querySelector('[data-schedule-save]');button.disabled=true;try{const result=id?await scheduleClient.from('team_schedule_events').update(payload).eq('id',id).eq('team_slug',teamSlug).eq('age_group',ageGroup):await scheduleClient.from('team_schedule_events').insert(payload);if(result.error)throw result.error;scheduleNotice(id?'Schedule event updated.':'Schedule event added.');resetScheduleForm();await loadSchedule(scheduleClient);}catch(error){scheduleNotice(error.message||'The event could not be saved.',true);}finally{button.disabled=false;}});scheduleForm.querySelector('[data-schedule-cancel]').addEventListener('click',()=>{resetScheduleForm();scheduleNotice('Edit cancelled.');}); }
document.querySelector('[data-calendar-prev]')?.addEventListener('click',()=>{currentMonth=new Date(currentMonth.getFullYear(),currentMonth.getMonth()-1,1);loadSchedule(clientRef);});
document.querySelector('[data-calendar-next]')?.addEventListener('click',()=>{currentMonth=new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,1);loadSchedule(clientRef);});
document.querySelector('[data-calendar-today]')?.addEventListener('click',()=>{currentMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);loadSchedule(clientRef);});
let clientRef;
const originalInitialize=initialize;
const initWithClient=async()=>{const configured=window.KHA_SUPABASE_URL?.startsWith('https://')&&window.KHA_SUPABASE_PUBLISHABLE_KEY; if(configured) clientRef=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY); await originalInitialize();};
initialize = initWithClient;
initialize();
