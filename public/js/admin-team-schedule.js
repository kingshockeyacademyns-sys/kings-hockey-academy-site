import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const teams = {'nova-scotia-kings':'Nova Scotia Kings','nova-scotia-vipers':'Nova Scotia Vipers','quebec-predators':'Quebec Predators','montreal-sentinels':'Montreal Sentinels'};
const configured=window.KHA_SUPABASE_URL?.startsWith('https://')&&window.KHA_SUPABASE_PUBLISHABLE_KEY&&!window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client=configured?createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY):null;
const form=document.querySelector('[data-team-event-form]');
const list=document.querySelector('[data-team-admin-events]');
const notice=document.querySelector('[data-team-admin-message]');
const filterTeam=document.querySelector('[data-event-filter-team]');
const filterAge=document.querySelector('[data-event-filter-age]');
const period=document.querySelector('[data-event-period]');
const library=document.querySelector('[data-schedule-library]');
const editor=document.querySelector('[data-schedule-editor]');
const scheduleParams=new URLSearchParams(location.search);
const editorMode=scheduleParams.get('mode')==='event';
const editId=scheduleParams.get('event');
const requestedTeam=scheduleParams.get('team');
const requestedAge=(scheduleParams.get('age')||'').toUpperCase();
const validAge=['U9','U11','U13','U15'].includes(requestedAge);
// A team+age URL is a private, isolated schedule view.
const scopedSchedule=Boolean(teams[requestedTeam]&&validAge);
if(filterTeam&&teams[requestedTeam])filterTeam.value=requestedTeam;
if(filterAge&&validAge)filterAge.value=requestedAge;
if(!teams[requestedTeam]&&teams[scheduleParams.get('filterTeam')])filterTeam.value=scheduleParams.get('filterTeam');
if(!validAge&&['U9','U11','U13','U15'].includes(scheduleParams.get('filterAge')))filterAge.value=scheduleParams.get('filterAge');
if(['upcoming','past','all'].includes(scheduleParams.get('period')))period.value=scheduleParams.get('period');
if(form&&teams[requestedTeam])form.elements.team_slug.value=requestedTeam;
if(form&&validAge)form.elements.age_group.value=requestedAge;
if(scopedSchedule){
  // Keep the scoped page from offering other teams or age groups.
  const keepOnly=(select,value,label)=>{if(!select)return;select.innerHTML='';const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);select.value=value;};
  keepOnly(form?.elements.team_slug,requestedTeam,teams[requestedTeam]);
  keepOnly(form?.elements.age_group,requestedAge,requestedAge);
  keepOnly(filterTeam,requestedTeam,teams[requestedTeam]);
  keepOnly(filterAge,requestedAge,requestedAge);
  [filterTeam,filterAge].forEach(select=>{if(select?.closest('label'))select.closest('label').hidden=true;});
  const heading=document.querySelector('[data-schedule-heading]');if(heading)heading.textContent=teams[requestedTeam]+' '+requestedAge+' schedule';
  // On a team-specific schedule, team and age are fixed by the page URL.
  // Keep the form controls in the DOM for FormData, but don't show dropdowns.
  document.querySelectorAll('[data-team-event-form] label').forEach(label=>{
    if(label.querySelector('[name=team_slug],[name=age_group]'))label.hidden=true;
  });
  const fixedMessage=document.querySelector('[data-schedule-fixed-message]');
  if(fixedMessage){
    fixedMessage.textContent=`This calendar is for ${teams[requestedTeam]} ${requestedAge} only. New and edited events are automatically assigned to this team and age group.`;
    fixedMessage.hidden=false;
  }
}
const cancel=document.querySelector('[data-event-cancel]');
let events=[];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const msg=(text,error=false)=>{notice.textContent=text;notice.className=`alert${error?' error':' success'} admin-message`;notice.hidden=!text;};
const timeText=value=>{if(!value)return '';const [h,m]=value.slice(0,5).split(':').map(Number);return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`;};
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
function scheduleUrl(mode='',id='',date=''){
 const params=new URLSearchParams();
 if(scopedSchedule){
  params.set('team',requestedTeam);params.set('age',requestedAge);
 }else{
  if(filterTeam.value!=='all')params.set('filterTeam',filterTeam.value);
  if(filterAge.value!=='all')params.set('filterAge',filterAge.value);
 }
 const value=date&&period.value!=='all'?(date<today()?'past':'upcoming'):period.value;
 if(value!=='upcoming')params.set('period',value);
 if(mode)params.set('mode',mode);
 if(id)params.set('event',id);
 if(date)params.set('saved','1');
 return 'admin-team-schedule.html'+(params.size?'?'+params.toString():'');
}
function updateLinks(){
 document.querySelector('[data-event-create]').href=scheduleUrl('event');
 cancel.href=scheduleUrl();
}
function resetForm(){form.reset();form.elements.id.value='';if(teams[filterTeam.value])form.elements.team_slug.value=filterTeam.value;if(filterAge.value!=='all')form.elements.age_group.value=filterAge.value;form.querySelector('[data-event-save]').textContent='SAVE EVENT ↗';}
function render(){
 const team=filterTeam.value,age=filterAge.value,range=period.value;
 const rows=events.filter(e=>(team==='all'||e.team_slug===team)&&(age==='all'||e.age_group===age)&&
  (range==='all'||(range==='past'?e.event_date<today():e.event_date>=today())));
 document.querySelector('[data-event-count]').textContent=rows.length+' event'+(rows.length===1?'':'s');
 updateLinks();
 if(!rows.length){list.innerHTML='<p class="schedule-empty">No events match this view. Try another date range or create an event.</p>';return;}
 const months=new Map();
 rows.forEach(e=>{const key=e.event_date.slice(0,7);if(!months.has(key))months.set(key,[]);months.get(key).push(e);});
 const groups=[...months].sort((a,b)=>range==='past'?b[0].localeCompare(a[0]):a[0].localeCompare(b[0]));
 list.innerHTML=groups.map(([month,items])=>{
  const label=new Date(month+'-01T12:00:00Z').toLocaleDateString('en-CA',{timeZone:'UTC',month:'long',year:'numeric'});
  return '<section class="schedule-month"><h3>'+esc(label)+'</h3>'+items.map(e=>{
   const day=new Date(e.event_date+'T12:00:00Z').toLocaleDateString('en-CA',{timeZone:'UTC',day:'2-digit'});
   const weekday=new Date(e.event_date+'T12:00:00Z').toLocaleDateString('en-CA',{timeZone:'UTC',weekday:'short'});
   const times=[timeText(e.start_time),timeText(e.end_time)].filter(Boolean).join(' – ')||'Time to be announced';
   const link=scheduleUrl('event',e.id);
   return '<details class="schedule-event"><summary><span class="schedule-event-date"><strong>'+esc(day)+'</strong><small>'+esc(weekday)+'</small></span>'+
    '<span class="schedule-event-name"><small>'+esc(teams[e.team_slug]||e.team_slug)+' · '+esc(e.age_group)+'</small><strong>'+esc(e.title)+'</strong>'+
    '<span>'+esc(times)+(e.location?' · '+esc(e.location):'')+'</span></span><span class="schedule-event-type">'+esc(e.event_type)+'</span><i class="family-payment-chevron" aria-hidden="true"></i></summary>'+
    '<div class="schedule-event-content">'+(e.details?'<p>'+esc(e.details)+'</p>':'<p>No additional details.</p>')+
    '<div><a class="button button-light" href="'+esc(link)+'">EDIT EVENT</a> <button type="button" class="button button-light schedule-delete" data-event-delete="'+esc(e.id)+'">DELETE EVENT</button></div></div></details>';
  }).join('')+'</section>';
 }).join('');
 list.querySelectorAll('[data-event-delete]').forEach(button=>button.addEventListener('click',async()=>{
  const event=events.find(e=>e.id===button.dataset.eventDelete);if(!event||!confirm('Delete "'+event.title+'" from this team schedule?'))return;
  button.disabled=true;
  let deletion=client.from('team_schedule_events').delete().eq('id',event.id);
  if(scopedSchedule)deletion=deletion.eq('team_slug',requestedTeam).eq('age_group',requestedAge);
  const {error}=await deletion;
  if(error){button.disabled=false;msg('Event could not be deleted. Confirm you are an approved admin.',true);return;}
  msg('Event deleted.');await loadEvents();
 }));
}
function editEvent(event){if(!event)return;Object.entries({id:event.id,team_slug:event.team_slug,age_group:event.age_group,event_type:event.event_type,title:event.title,event_date:event.event_date,start_time:event.start_time?.slice(0,5)||'',end_time:event.end_time?.slice(0,5)||'',location:event.location||'',details:event.details||''}).forEach(([key,value])=>form.elements.namedItem(key).value=value);form.querySelector('[data-event-save]').textContent='UPDATE EVENT ↗';document.querySelector('[data-event-editor-title]').textContent='Edit event';}
async function loadEvents(){
 list.innerHTML='<p>Loading schedule events…</p>';
 let query=client.from('team_schedule_events').select('*');if(scopedSchedule)query=query.eq('team_slug',requestedTeam).eq('age_group',requestedAge);const {data,error}=await query.order('event_date',{ascending:true}).order('start_time',{ascending:true});
 if(error){list.innerHTML='<p class="admin-program-empty">Could not load team events. This page requires an approved KHA admin account and the team schedule migration.</p>';msg('Admin access or database setup is missing.',true);return;}
 events=data||[];render();
}
form.addEventListener('submit',async event=>{
 event.preventDefault();const values=new FormData(form);const id=String(values.get('id')||'');
 const record={team_slug:String(values.get('team_slug')),age_group:String(values.get('age_group')),event_type:String(values.get('event_type')),title:String(values.get('title')).trim(),event_date:String(values.get('event_date')),start_time:values.get('start_time')||null,end_time:values.get('end_time')||null,location:String(values.get('location')||'').trim()||null,details:String(values.get('details')||'').trim()||null,updated_at:new Date().toISOString()};
 // The scoped URL is authoritative: never let a scoped schedule save to another team/age.
 if(scopedSchedule){record.team_slug=requestedTeam;record.age_group=requestedAge;}
 if(record.start_time&&record.end_time&&record.end_time<=record.start_time){msg('End time must be later than start time. For an event crossing midnight, leave the end time blank and explain it in Details.',true);return;}
 let saveResult;if(id){let update=client.from('team_schedule_events').update(record).eq('id',id);if(scopedSchedule)update=update.eq('team_slug',requestedTeam).eq('age_group',requestedAge);saveResult=await update;}else{saveResult=await client.from('team_schedule_events').insert(record);}const {error}=saveResult;
 if(error){msg(error.message||'Event could not be saved. Only approved admins can manage schedules.',true);return;}
 if(editorMode){
  if(!scopedSchedule){
   if(filterTeam.value!=='all')filterTeam.value=record.team_slug;
   if(filterAge.value!=='all')filterAge.value=record.age_group;
  }
  location.assign(scheduleUrl('','',record.event_date));return;
 }
 msg(id?'Event updated.':'Event added to the team schedule.');resetForm();await loadEvents();
});
function filterChanged(){render();history.replaceState(null,'',scheduleUrl());}
filterTeam.addEventListener('change',filterChanged);filterAge.addEventListener('change',filterChanged);period.addEventListener('change',filterChanged);
document.querySelector('[data-admin-logout]')?.addEventListener('click',async()=>{await client?.auth.signOut();location.replace('parent-account.html');});
async function initialize(){
 if(!client){msg('Supabase is not configured.',true);return;}
 const {data,error}=await client.auth.getSession();if(error||!data.session){location.replace('parent-account.html');return;}
 const {data:isAdmin,error:adminError}=await client.rpc('kha_has_admin_permission',{p_permission:'schedules.manage'});
 if(adminError||isAdmin!==true){msg('This page is restricted to approved academy administrators.',true);form.hidden=true;return;}
 document.querySelector('.schedule-workspace').hidden=false;
 document.querySelector('[data-team-admin-email]').textContent=data.session.user.email||'';
 const context=document.querySelector('[data-schedule-context]');if(context&&teams[requestedTeam]&&['U9','U11','U13','U15'].includes(requestedAge)){context.hidden=false;const teamLink=context.querySelector('[data-schedule-context-team]');const ageLink=context.querySelector('[data-schedule-context-age]');teamLink.textContent=teams[requestedTeam].toUpperCase();teamLink.href=`admin-team.html?team=${encodeURIComponent(requestedTeam)}`;ageLink.textContent=requestedAge;ageLink.href=`admin-team-age-group.html?team=${encodeURIComponent(requestedTeam)}&age=${encodeURIComponent(requestedAge)}`;}
 library.hidden=editorMode;editor.hidden=!editorMode;
 updateLinks();
 if(editorMode){
  document.querySelector('[data-event-create]').hidden=true;
  document.querySelector('[data-schedule-intro]').textContent=editId?'Update the selected team event.':'Add a practice, game or team event.';
  document.querySelector('[data-event-back]').href=scheduleUrl();
  resetForm();
  if(editId){
   form.querySelector('[data-event-save]').disabled=true;
   await loadEvents();
   const event=events.find(e=>e.id===editId);
   if(!event){msg('This event could not be found or loaded.',true);return;}
   editEvent(event);form.querySelector('[data-event-save]').disabled=false;
  }
 }else{
  await loadEvents();
  if(scheduleParams.get('saved')==='1'){msg('Event saved.');history.replaceState(null,'',scheduleUrl());}
 }
}
initialize();
