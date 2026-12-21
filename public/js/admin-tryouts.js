import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { deleteLibraryTest, purgeLibraryTest } from './library-delete.js?v=3';
import { createRegistrationReplacement } from './registration-replacement.js?v=1';

const client = window.KHA_SUPABASE_URL && window.KHA_SUPABASE_PUBLISHABLE_KEY
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const teams = {'nova-scotia-kings':'Nova Scotia Kings','nova-scotia-vipers':'Nova Scotia Vipers','quebec-predators':'Quebec Predators','montreal-sentinels':'Montreal Sentinels'};
const scoped = new URLSearchParams(location.search).get('team');
const teamScope = Object.hasOwn(teams, scoped) ? scoped : null;
const PAYMENT_TERMS = 'Cash, e-transfer or cheque.';
const money = cents => new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(Number(cents || 0)/100);
const form = $('[data-tryout-form]');
const editorId = new URLSearchParams(location.search).get('id');
const listUrl = (saved = false) => {
  const params = new URLSearchParams();
  if (teamScope) params.set('team', teamScope);
  if (saved) params.set('saved', '1');
  return 'admin-tryouts.html' + (params.size ? '?' + params : '');
};
const editorUrl = id => {
  const params = new URLSearchParams();
  if (teamScope) params.set('team', teamScope);
  if (id) params.set('id', id);
  return 'admin-tryout-editor.html' + (params.size ? '?' + params : '');
};
let step = 0, records = [], waivers = [], editing = null, sessions = [], waiverError = false;
let noticeToast;
const notice = text => {
  const box=$('[data-message]'); box.textContent=text; box.hidden=!text;
  if (!form && text) {
    if (!noticeToast) {
      noticeToast=document.createElement('div');
      noticeToast.setAttribute('role','alert');
      noticeToast.style.cssText='position:fixed;bottom:20px;right:20px;z-index:10000;max-width:min(440px,90vw);padding:14px 18px;background:#24231c;color:#fff;border:1px solid #c79a40;box-shadow:0 4px 16px #0003;border-radius:4px;cursor:pointer';
      noticeToast.title='Click to dismiss';
      noticeToast.onclick=()=>noticeToast.remove();
      document.body.append(noticeToast);
    }
    if (!noticeToast.isConnected) document.body.append(noticeToast);
    noticeToast.textContent=text+'  ×';
  }
};
const blankSession = () => ({session_title:'',session_date:'',start_time:'',end_time:'',location:'',notes:''});
const field = (label,name,type='text',extra='') => '<label>'+label+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';

function buildForm() {
  form.innerHTML = '<ol class="tryout-step-indicators wide" data-step-indicators>'+
    ['Details','Schedule','Fee and payment','Registration form','Review'].map((name,i)=>'<li><span>'+(i+1)+'</span>'+name+'</li>').join('')+'</ol>'+
    '<div class="wide" data-step-progress></div>'+
    '<section class="wide tryout-step-panel" data-wizard-step="0"><h3>Tryout details</h3>'+
    '<div class="tryout-admin-form"><label>Team<select name="team_slug" required><option value="">Choose team</option>'+
    Object.entries(teams).map(([slug,name])=>'<option value="'+slug+'">'+name+'</option>').join('')+'</select></label>'+
    field('Title','title','text','required maxlength="140"')+
    '<label class="wide">Description<textarea name="description" maxlength="2000" rows="3"></textarea></label>'+
    '<label>Age group<select name="age_group" required><option value="">Choose one age group</option>'+['U9','U11','U13','U15'].map(age=>'<option value="'+age+'">'+age+'</option>').join('')+'</select></label></div></section>'+
    '<section class="wide tryout-step-panel" data-wizard-step="1" hidden><h3>Schedule</h3><p>Families register for the full programme. These sessions will also appear in Academy evaluations.</p><div data-session-list></div><button type="button" data-add-session>Add session</button>'+
    '<label data-amendment hidden>Reason for schedule amendment<textarea name="amendment" maxlength="1000" rows="3"></textarea><small>Existing registration snapshots stay unchanged. Notify affected families of schedule changes.</small></label></section>'+
    '<section class="wide tryout-step-panel" data-wizard-step="2" hidden><h3>Fee and payment</h3><p>One fee covers the complete tryout programme.</p>'+
    '<div class="tryout-admin-form">'+field('Total fee (CAD, 0 for free)','fee','number','min="0" max="100000" step="0.01" required value="0"')+
    field('Payment due (local time, optional)','payment_due_at','datetime-local')+
    '<p class="wide"><strong>Accepted payments</strong><br>'+PAYMENT_TERMS+'</p></div></section>'+
    '<section class="wide tryout-step-panel" data-wizard-step="3" hidden><h3>Registration form</h3><strong>Active waivers</strong><div class="tryout-checks" data-waiver-options></div>'+
    '<label>Additional questions, one per line<textarea name="questions" maxlength="6000" rows="5"></textarea></label></section>'+
    '<section class="wide tryout-step-panel" data-wizard-step="4" hidden><h3>Review and publish</h3><div data-preview></div><p class="tryout-evaluation-note"><strong>Academy evaluations</strong><br>An evaluation workspace is created automatically when you save. Registered players and sessions will sync to it.</p><label><input type="checkbox" name="publish" checked> Publish when saved</label></section>'+
    '<div class="wide tryout-actions"><button type="button" data-wizard-back>Back</button><button type="button" data-wizard-next>Continue</button><button class="button button-gold" type="submit" data-wizard-save hidden>Save tryout</button><button type="button" data-reset>Reset</button></div>';
  if (teamScope) { form.elements.team_slug.value=teamScope; form.elements.team_slug.disabled=true; }
  form.querySelector('[data-add-session]').onclick=()=>{readSessions(); sessions.push(blankSession()); drawSessions();};
  form.querySelector('[data-wizard-back]').onclick=()=>{if(step>0){readSessions(); step--; drawStep();}};
  form.querySelector('[data-wizard-next]').onclick=()=>{if(validateStep()){readSessions(); step++; drawStep();}};
  form.querySelector('[data-reset]').onclick=()=>editing&&records[0]?void edit(records[0]):reset();
  form.addEventListener('submit',save);
  drawWaivers();
}
function readSessions() {
  sessions=[...form.querySelectorAll('[data-session]')].map(node=>Object.fromEntries(
    [...node.querySelectorAll('[data-session-field]')].map(input=>[input.dataset.sessionField,input.value.trim()])));
}
function drawSessions() {
  const box=form.querySelector('[data-session-list]');
  box.innerHTML=sessions.map((s,i)=>'<fieldset data-session><legend>Session '+(i+1)+'</legend><div class="tryout-admin-form">'+
    [['Session label','session_title','text'],['Date','session_date','date'],['Start','start_time','time'],['End','end_time','time'],['Location','location','text'],['Notes (optional)','notes','text']].map(([label,key,type])=>
      '<label>'+label+'<input data-session-field="'+key+'" type="'+type+'" value="'+esc(s[key])+'" '+(['session_date','start_time','end_time','location'].includes(key)?'required':'')+' maxlength="'+(key==='location'?180:160)+'"></label>').join('')+
    '</div><div class="tryout-actions"><button type="button" data-move="-1" '+(i===0?'disabled':'')+'>Move up</button><button type="button" data-move="1" '+(i===sessions.length-1?'disabled':'')+'>Move down</button><button type="button" data-remove>Remove</button></div></fieldset>').join('');
  [...box.querySelectorAll('[data-session]')].forEach((node,i)=>{
    node.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{readSessions();const j=i+Number(b.dataset.move);[sessions[i],sessions[j]]=[sessions[j],sessions[i]];drawSessions();});
    node.querySelector('[data-remove]').onclick=()=>{readSessions();sessions.splice(i,1);drawSessions();};
  });
}
function drawWaivers(selected=[]) {
  form.querySelector('[data-waiver-options]').innerHTML=waiverError?'Waivers could not be loaded. Refresh before saving.':
    waivers.length?waivers.map(w=>'<label><input type="checkbox" name="waiver_ids" value="'+esc(w.id)+'" '+(selected.includes(w.id)?'checked':'')+'> '+esc(w.title)+'</label>').join(''):'No active waivers.';
}
function drawStep() {
  form.querySelectorAll('[data-wizard-step]').forEach(n=>n.hidden=Number(n.dataset.wizardStep)!==step);
  form.querySelectorAll('[data-step-indicators] li').forEach((item,index)=>{
    item.classList.toggle('is-complete',index<step);
    if(index===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
  });
  form.querySelector('[data-step-progress]').textContent='Step '+(step+1)+' of 5 · '+['Details','Schedule','Fee and payment','Registration form','Review'][step];
  form.querySelector('[data-wizard-back]').hidden=step===0;
  form.querySelector('[data-wizard-next]').hidden=step===4;
  form.querySelector('[data-wizard-save]').hidden=step!==4;
  if(step===4) {
    const d=details();
    form.querySelector('[data-preview]').innerHTML='<h4>'+esc(d.title)+'</h4><p>'+esc(teams[d.team_slug])+' · '+esc(d.age_groups.join(', '))+'</p><p>'+esc(d.description)+'</p><ul>'+
      sessions.map(s=>'<li>'+esc([s.session_title,s.session_date,s.start_time,s.end_time,s.location].filter(Boolean).join(' · '))+'</li>').join('')+
      '</ul><p>Programme fee: '+money(d.fee_cents)+'</p><p>Due: '+esc(d.payment_due_at||'Not specified')+'</p><p>'+esc(d.payment_terms||'')+'</p><p>Questions: '+esc(d.questions.join(' · '))+'</p><p>Waivers: '+esc(waivers.filter(w=>d.waiver_ids.includes(w.id)).map(w=>w.title).join(', ')||'None')+'</p>';
  }
}
function validateStep() {
  const panel=form.querySelector('[data-wizard-step="'+step+'"]');
  for(const input of panel.querySelectorAll('input,select,textarea')) if(!input.reportValidity()) return false;
  if(step===1) {
    if(!form.querySelector('[data-session]')) {notice('Add at least one session.');return false;}
    for(const node of form.querySelectorAll('[data-session]')) {
      const start=node.querySelector('[data-session-field="start_time"]').value,end=node.querySelector('[data-session-field="end_time"]').value;
      if(end<=start){notice('Each session must end after it starts.');return false;}
    }
  }
  if(step===3&&details().questions.length>12){notice('Use no more than 12 questions.');return false;}
  if(waiverError){notice('Reload the waiver list before saving.');return false;}
  notice(''); return true;
}
function details() {
  const fd=new FormData(form),slug=teamScope||fd.get('team_slug');
  const due=fd.get('payment_due_at');
  return {team_slug:slug,team_name:teams[slug],title:String(fd.get('title')||'').trim(),
    description:String(fd.get('description')||'').trim(),age_groups:fd.get('age_group')?[fd.get('age_group')]:[],
    questions:String(fd.get('questions')||'').split('\n').map(s=>s.trim()).filter(Boolean),
    waiver_ids:fd.getAll('waiver_ids'),fee_cents:Math.round(Number(fd.get('fee'))*100),
    payment_due_at:due?new Date(due).toISOString():null,payment_terms:PAYMENT_TERMS};
}
function reset() {
  editing=null;step=0; sessions=[blankSession()];form.reset();
  if(teamScope) form.elements.team_slug.value=teamScope;
  form.querySelector('[data-amendment]').hidden=true;
  drawSessions();drawWaivers();drawStep();$('[data-form-heading]').textContent='CREATE A TRYOUT';notice('');
}
function localDate(value) {
  if(!value)return '';
  const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
async function edit(t) {
  reset();editing=t.id;step=0;
  for(const key of ['team_slug','title','description']) form.elements[key].value=t[key]||'';
  form.elements.fee.value=Number(t.fee_cents||0)/100;
  form.elements.payment_due_at.value=localDate(t.payment_due_at);
  form.elements.questions.value=(t.questions||[]).join('\n');
  form.elements.age_group.value=(t.age_groups||[]).length===1?t.age_groups[0]:'';
  drawWaivers(t.waiver_ids||[]);
  const {data,error}=await client.from('tryout_sessions').select('*').eq('tryout_id',t.id).order('session_number');
  if(error){notice(error.message);return false;}
  sessions=(data||[]).filter(s=>!s.is_cancelled).map(s=>({...s,start_time:s.start_time?.slice(0,5),end_time:s.end_time?.slice(0,5)}));
  if(!sessions.length)sessions=[{...blankSession(),location:t.location||''}];
  const {count,error:countError}=await client.from('tryout_submissions').select('id',{count:'exact',head:true}).eq('tryout_id',t.id);
  if(countError){notice(countError.message);return false;}
  form.querySelector('[data-amendment]').hidden=!count;
  form.elements.publish.checked=!!t.is_published;
  drawSessions();drawStep();$('[data-form-heading]').textContent='Edit tryout';return true;
}
async function save(event) {
  event.preventDefault();if(step!==4)return;
  readSessions();
  const button=form.querySelector('[data-wizard-save]');button.disabled=true;
  try {
    const {data:id,error}=await client.rpc('kha_save_tryout',{p_id:editing,p_details:details(),p_sessions:sessions,p_amendment_reason:form.elements.amendment.value.trim()||null});
    if(error)throw error;
    const isOpen=records.find(t=>t.id===id)?.is_open??true;
    editing=id;
    const savedRecord={id,is_open:isOpen,is_published:form.elements.publish.checked,...details()};
    records=[savedRecord];
    const {error:stateError}=await client.rpc('kha_set_tryout_state',{p_id:id,p_published:form.elements.publish.checked,p_open:isOpen});
    if(stateError)throw new Error('Tryout saved, but its publication state could not be changed: '+stateError.message);
    location.assign(listUrl(true));
  } catch(error){notice(error.message);} finally{button.disabled=false;}
}
let statusFilter='all', teamFilter=teamScope||'all';
const statusOf=t=>!t.is_published?'private':t.is_open?'open':'closed';
function renderTryouts() {
  const root=$('[data-tryout-list]');
  const counts={all:records.length,open:0,closed:0,private:0};
  records.forEach(t=>counts[statusOf(t)]++);
  $('[data-tryout-count]').textContent=records.length+' tryout'+(records.length===1?'':'s');
  document.querySelectorAll('[data-tryout-filter]').forEach(button=>{
    button.querySelector('span').textContent=counts[button.dataset.tryoutFilter];
    button.setAttribute('aria-pressed',String(button.dataset.tryoutFilter===statusFilter));
  });
  const visible=records.filter(t=>(statusFilter==='all'||statusOf(t)===statusFilter)&&(teamFilter==='all'||t.team_slug===teamFilter));
  root.innerHTML=visible.length?visible.map(t=>{
    const status=statusOf(t),label={private:'Private',open:'Open',closed:'Closed'}[status];
    return '<article class="tryout-work-card"><div class="tryout-work-main"><div class="tryout-card-status '+status+'">'+label+'</div>'+
      '<h3>'+esc(t.title)+'</h3><p>'+esc(t.team_name||teams[t.team_slug]||'Team')+'</p>'+
      '<div class="tryout-card-facts"><span>'+esc((t.age_groups||[]).join(', '))+'</span><span>'+money(t.fee_cents)+'</span></div>'+
      '<details class="tryout-card-details"><summary>Tryout details</summary><p>'+esc(t.description||'')+'</p><p>'+esc(t.dates||'')+'</p><p>'+esc(t.location||'')+'</p><p>Accepted payments: '+PAYMENT_TERMS+'</p></details></div>'+
      '<div class="tryout-card-actions"><button type="button" class="tryout-primary" data-action="view" data-id="'+esc(t.id)+'">Submissions</button>'+
      '<a class="tryout-evaluation-link" href="admin-academy-evaluations.html?tryout='+encodeURIComponent(t.id)+'">Evaluations</a>'+
      '<button type="button" data-action="edit" data-id="'+esc(t.id)+'">Edit</button>'+
      '<details class="tryout-more"><summary>More actions</summary><div>'+
      ['publish','open',...(t.is_published?['archive']:t.is_open?['archive','delete']:['delete','purge'])].map(action=>'<button type="button" data-action="'+action+'" data-id="'+esc(t.id)+'">'+({publish:t.is_published?'Unpublish':'Publish',open:t.is_open?'Close registration':'Reopen registration',archive:'Close & archive',delete:'Delete permanently',purge:'Delete test with financial records'}[action])+'</button>').join('')+
      '</div></details></div></article>';
  }).join(''):'<p class="tryout-empty">No tryouts match this view.</p>';
  root.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{
    const t=records.find(r=>r.id===b.dataset.id);if(!t)return;
    const action=b.dataset.action;
    if(action==='edit'){location.assign(editorUrl(t.id));return;}
    if(action==='view')return showSubmissions(t);
    b.disabled=true;
    if(action==='delete'||action==='purge'){
      try {
        const result=await (action==='purge'?purgeLibraryTest:deleteLibraryTest)(client,'tryout',t);
        if(result.error){notice(result.error.message);return;}
        if(result.cancelled)return;
        await load();notice('Tryout permanently deleted.');
      } catch(error) { notice(error.message||'The tryout could not be deleted.'); }
      finally { b.disabled=false; }
      return;
    }
    const result=await client.rpc('kha_set_tryout_state',{
      p_id:t.id,p_published:action==='archive'?false:action==='publish'?!t.is_published:t.is_published,
      p_open:action==='archive'?false:action==='open'?!t.is_open:t.is_open
    });
    if(result.error){notice(result.error.message);b.disabled=false;}else{await load();notice(action==='archive'?'Tryout archived. Family history remains available.':'Tryout updated.');}
  });
}
async function load() {
  let query=client.from('tryout_opportunities').select('*').order('created_at',{ascending:false});
  if(teamScope)query=query.eq('team_slug',teamScope);
  const {data,error}=await query;if(error){notice(error.message);return;}
  records=data||[];renderTryouts();
}
async function showSubmissions(t) {
  const panel=$('[data-submissions-panel]'),root=$('[data-submissions-list]');panel.hidden=false;
  $('[data-submissions-title]').textContent=t.title+' · Submissions';root.textContent='Loading…';panel.scrollIntoView({behavior:'smooth'});
  const {data,error}=await client.from('tryout_submissions').select('*').eq('tryout_id',t.id).order('created_at',{ascending:false});
  if(error){root.textContent=error.message;return;}
  const cancelledIds=(data||[]).filter(s=>s.registration_status==='cancelled').map(s=>s.id);
  const replacements=new Map();
  for(let offset=0;offset<cancelledIds.length;offset+=500){
    const result=await client.rpc('kha_tryout_replacement_states',{p_ids:cancelledIds.slice(offset,offset+500)});
    if(result.error){root.textContent='Cancellation status could not be verified.';return;}
    (result.data||[]).forEach(r=>replacements.set(r.original_id,r.replacement_id));
  }
  root.innerHTML=data?.length?data.map(s=>'<article class="tryout-submission"><strong>'+esc(s.player_first+' '+s.player_last)+'</strong><p>'+esc(s.age_group)+' · '+esc(s.guardian_name)+' · '+esc(s.email)+'</p><p>Fee at registration: '+money(s.fee_snapshot_cents)+' · '+esc(s.registration_status)+'</p><details><summary>Registration details</summary><pre>'+esc(JSON.stringify(s,null,2))+'</pre></details>'+
    (s.registration_status==='active'?'<button type="button" data-cancel-registration="'+esc(s.id)+'">Cancel registration</button>':
      replacements.has(s.id)?'<p>Replacement created</p>':'<button type="button" data-replacement="'+esc(s.id)+'">Create replacement registration</button>')+'</article>').join(''):'No submissions yet.';
  root.querySelectorAll('[data-replacement]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{
      if(await createRegistrationReplacement(client,'tryout',b.dataset.replacement)){
        notice('Replacement created. The original remains cancelled.');await showSubmissions(t);
      }
    }catch(error){notice(error.message||'The replacement could not be created.');}
    finally{b.disabled=false;}
  });
  root.querySelectorAll('[data-cancel-registration]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Enter the reason for cancelling this registration.');if(!reason?.trim())return;
    const reference=prompt('Enter the reference for any remaining refund already returned. Leave blank if the full amount was already refunded or no payment was received.');
    if(reference===null||!confirm('Cancel this registration and retain its financial history?'))return;
    const {error}=await client.rpc('kha_cancel_tryout_registration',{p_id:b.dataset.cancelRegistration,p_reason:reason.trim(),p_refund_reference:reference.trim()||null});
    if(error)notice(error.message);else{notice('Registration cancelled.');await showSubmissions(t);}
  });
}
async function start() {
  if(!client){notice('Supabase is not configured.');return;}
  const {data:{session}}=await client.auth.getSession();
  if(!session){location.replace('parent-account.html');return;}
  const {data:allowed,error}=await client.rpc('kha_has_admin_permission',{p_permission:'tryouts.manage'});
  if(error||!allowed){location.replace('parent-account.html');return;}
  if(form) {
    document.querySelectorAll('[data-back-to-tryouts]').forEach(a=>a.href=listUrl());
    const result=await client.from('waivers').select('id,title').eq('is_active',true).order('created_at');
    waivers=result.data||[];waiverError=!!result.error;
    buildForm();reset();
    if(editorId) {
      const {data:record,error:recordError}=await client.from('tryout_opportunities').select('*').eq('id',editorId).maybeSingle();
      if(recordError||!record||(teamScope&&record.team_slug!==teamScope)) {
        notice(recordError?.message||'This tryout could not be found.');return;
      }
      records=[record];
      if(!await edit(record))return;
    }
    $('[data-editor-content]').hidden=false;
    return;
  }
  $('[data-create-tryout]').href=editorUrl();
  document.querySelectorAll('[data-tryout-filter]').forEach(b=>b.onclick=()=>{statusFilter=b.dataset.tryoutFilter;renderTryouts();});
  const teamFilterEl=$('[data-tryout-team-filter]');teamFilterEl.value=teamFilter;if(teamScope)teamFilterEl.disabled=true;
  teamFilterEl.onchange=()=>{teamFilter=teamFilterEl.value;renderTryouts();};
  await load();
  if(new URLSearchParams(location.search).get('saved')==='1')notice('Tryout saved.');
}
start();
