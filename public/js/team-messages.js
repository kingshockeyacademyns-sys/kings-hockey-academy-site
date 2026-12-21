import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const $ = id => document.getElementById(id);
const client = window.KHA_SUPABASE_URL && window.KHA_SUPABASE_PUBLISHABLE_KEY
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const teams = {
  'nova-scotia-kings':'Nova Scotia Kings', 'nova-scotia-vipers':'Nova Scotia Vipers',
  'quebec-predators':'Quebec Predators', 'montreal-sentinels':'Montreal Sentinels'
};
const kinds = {announcement:'Team announcement',family:'Private family conversation',staff:'Staff discussion',peer:'Private parent conversation',discussion:'Group discussion'};
const composeKinds = {
  discussion:'Group discussion · all families and staff can reply',
  announcement:'Team announcement · families read only',
  family:'Private family conversation · one family and staff',
  staff:'Staff discussion · assigned staff only',
  peer:'Private parent conversation · one parent'
};
let access, activeSession, threads = [], selected = null, messages = [], busy = false, readVersion = 0, familyVersion = 0;
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function status(text, error = false) {
  $('msg-status').textContent = text;
  $('msg-status').classList.toggle('msg-error', error);
}
async function rpc(name, args = {}) {
  const {data,error} = await client.rpc(name,args);
  if (error) throw new Error(error.message || 'Unable to complete the request.');
  return data;
}
async function mountAccountNavigation(session) {
  const {data: account, error} = await client.rpc('kha_my_access');
  const role = error ? {} : account || {};
  const isAdmin = access.is_admin || role.is_admin || role.is_master_admin;
  if (isAdmin) {
    const header = $('msg-admin-head');
    const actions = header.querySelector('.admin-top-actions');
    const current = actions.querySelector('a[href$="messages.html"]');
    current?.classList.add('is-current');
    current?.setAttribute('aria-current','page');
    const signout = button('Sign out', async () => {
      await client.auth.signOut();
      location.replace('parent-account.html');
    });
    signout.className = 'admin-logout';
    actions.append(signout);
    header.hidden = false;
  }
  const links = [['Dashboard','parent-account.html?view=dashboard']];
  if (role.has_family_access) links.push(
    ['Family account','parent-account.html?view=account'],
    ['Registrations','parent-account.html?view=registrations'],
    ['Payments','parent-account.html?view=payments']
  );
  if (role.has_family_access || role.team_staff?.length)
    links.push(['My Programs','parent-account.html?view=teams']);
  links.push(['Messages','messages.html']);
  if (role.is_admin || role.team_staff?.length) {
    const {data: practice, error: practiceError} = await client.rpc('kha_practice_access');
    if (!practiceError && (practice?.is_admin || (practice?.is_head_coach && practice?.delete_version >= 2)))
      links.push(['Coaching tools','coaching-tools.html']);
  }
  if (access.is_admin || role.is_admin || role.is_master_admin)
    links.push(['Admin dashboard','admin-dashboard.html']);
  $('msg-account-email').textContent = session.user.email || '';
  const nav = $('msg-account-nav');
  nav.replaceChildren();
  nav.hidden = Boolean(isAdmin && !role.has_family_access && !role.team_staff?.length);
  for (const [title, href] of links) {
    const link = el('a',title);
    link.href = href;
    if (title === 'Messages') link.setAttribute('aria-current','page');
    nav.append(link);
  }
  $('msg-account-bar').hidden = false;
}
function option(value, text) {
  const n = el('option',text); n.value = value; return n;
}
function scopeName(s) { return (teams[s.team_slug] || s.team_slug) + ' · ' + s.age_group; }
function recipientText(t) {
  return t.kind==='peer' ? (t.peer_name||'Parent') :
    (t.family_name||'')+(t.family_email?' · '+t.family_email:'');
}
function dateText(d) { return new Date(d).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}); }
function button(text, handler) {
  const b=el('button',text); b.type='button'; b.addEventListener('click',handler); return b;
}
function showError(e) { status(e.message || 'Something went wrong. Please try again.',true); }
function renderThreads() {
  const root=$('msg-threads'); root.replaceChildren();
  const q=$('msg-search').value.trim().toLowerCase();
  const unread=threads.filter(t=>t.unread).length;
  $('msg-unread').textContent=unread ? '· '+unread+' unread' : '';
  const visible=threads.filter(t=>(t.subject+' '+scopeName(t)+' '+kinds[t.kind]+' '+recipientText(t)).toLowerCase().includes(q));
  if (!visible.length) root.append(el('p',q?'No matching conversations.':'No conversations yet.'));
  for (const t of visible) {
    const b=button(t.subject,()=>openThread(t.id).catch(showError));
    b.className='msg-thread'; b.setAttribute('aria-current',String(t.id===selected));
    b.append(el('small',scopeName(t)+' · '+kinds[t.kind]+(recipientText(t)?' · '+recipientText(t):'')+(t.unread?' · Unread':'')));
    root.append(b);
  }
}
async function refreshThreads() {
  threads=await rpc('kha_message_threads');
  if(selected && !threads.some(t=>t.id===selected)) clearReader();
  renderThreads();
}
function clearReader() {
  ++readVersion; selected=null; messages=[]; hasOlder=false;
  renderReader();
}
async function deleteForMe(id) {
  if(!confirm('Delete this conversation from your account? Other participants keep their copies. New messages may appear again.')) return;
  await rpc('kha_message_delete_for_me',{p_thread:id});
  if(selected===id) clearReader();
  await refreshThreads();
  status('Conversation deleted from your account.');
}
function renderReader() {
  const root=$('msg-reader');
  const previous=root.dataset.threadId===selected ? root.querySelector('textarea') : null;
  const draft=previous?.value || '', focused=previous && document.activeElement===previous;
  const cursor=previous?.selectionStart;
  root.replaceChildren(); root.dataset.threadId=selected || '';
  const t=threads.find(t=>t.id===selected);
  if (!t) {root.append(el('p','Select a conversation to read it.')); return;}
  root.append(el('h2',t.subject),el('p',scopeName(t)+' · '+kinds[t.kind]+(recipientText(t)?' · '+recipientText(t):''),'msg-meta'));
  if (messages.length===100 || (messages.length>100 && hasOlder)) {
    root.append(button('Load older messages',()=>loadOlder().catch(showError)));
  }
  const list=el('div');
  for (const m of messages) {
    const card=el('article',undefined,'msg-bubble'+(m.mine?' mine':''));
    card.append(el('strong',m.mine?'You':m.author),el('small',dateText(m.created_at),'msg-meta'),el('p',m.body));
    if (!m.mine) card.append(button('Report',()=>reportMessage(m.id).catch(showError)));
    list.append(card);
  }
  root.append(list);
  if (t.can_post) {
    const form=el('form');
    const label=el('label','Reply');
    const input=el('textarea'); input.required=true; input.maxLength=4000; input.rows=3;
    input.value=draft;
    label.append(input); const send=el('button','Send reply'); send.type='submit';
    form.append(label,send);
    form.addEventListener('submit',async e=>{
      e.preventDefault(); if (!input.value.trim()) return;
      send.disabled=true;
      try {await rpc('kha_message_reply',{p_thread:t.id,p_body:input.value}); input.value=''; await refreshThreads(); await openThread(t.id); status('Reply sent.');}
      catch(err){showError(err);send.disabled=false;}
    });
    root.append(form);
    if(focused) {input.focus(); input.setSelectionRange(cursor,cursor);}
  }
  const remove=button('Delete for me',()=>deleteForMe(t.id).catch(showError));
  remove.className='msg-delete-personal';
  root.append(remove);
}
let hasOlder=false;
async function openThread(id) {
  if(selected!==id) {
    messages=[]; $('msg-reader').dataset.threadId='';
    $('msg-reader').replaceChildren(el('p','Loading conversation…'));
  }
  const version=++readVersion; selected=id;
  let data;
  try {data=await rpc('kha_message_read',{p_thread:id});}
  catch(error) {if(version===readVersion) clearReader(); throw error;}
  if(version!==readVersion) return;
  messages=data; hasOlder=data.length===100; renderThreads(); renderReader();
  if(data.length) await rpc('kha_message_mark_read',{p_thread:id,p_at:data[data.length-1].created_at});
  await refreshThreads();
}
async function loadOlder() {
  const first=messages[0]; if(!first) return;
  const id=selected, data=await rpc('kha_message_read',{p_thread:id,p_before:first.created_at,p_before_id:first.id});
  if(id!==selected) return;
  messages=[...data,...messages]; hasOlder=data.length===100; renderReader();
}
async function reportMessage(id) {
  const reason=window.prompt('Why are you reporting this message?'); if(!reason?.trim()) return;
  await rpc('kha_message_report',{p_message:id,p_reason:reason.slice(0,1000)}); status('Report sent to the academy.');
}
function updateKinds() {
  const s=access.scopes[Number($('msg-scope').value)];
  $('msg-kind').replaceChildren();
  const choices=s?.role==='staff'?['discussion','announcement','family','staff']:['family','peer'];
  for(const k of choices) $('msg-kind').append(option(k,composeKinds[k]));
  updateFamilies().catch(showError);
}
async function updateFamilies() {
  const version=++familyVersion;
  const s=access.scopes[Number($('msg-scope').value)];
  const peer=$('msg-kind').value==='peer' && s?.role==='family';
  const needs=peer || ($('msg-kind').value==='family' && s?.role==='staff');
  const help = {
    discussion:'All current families and assigned staff in this team and age group can read and reply.',
    announcement:'All families and assigned staff for the selected team and age group can see this announcement.',
    family:s?.role==='family'
      ? 'This sends a private message to assigned staff. To join a group, open a group discussion started by staff in your inbox.'
      : 'Only the selected family and assigned staff can see this conversation. It is reused for the same team and age group.',
    staff:'Only assigned staff for the selected team and age group can see this discussion.',
    peer:'Choose one parent from this team and age group. Only the two parent accounts can read this conversation.'
  };
  $('msg-compose-help').textContent=help[$('msg-kind').value]||'';
  $('msg-family-label').hidden=!needs; $('msg-family').required=needs;
  $('msg-family').replaceChildren();
  if(!needs) return;
  const families=await rpc(peer?'kha_message_peer_families':'kha_message_families',{p_team:s.team_slug,p_age:s.age_group});
  if(version!==familyVersion) return;
  $('msg-family').append(option('',families.length?(peer?'Select one parent':'Select a family'):'No assigned families'));
  for(const f of families) $('msg-family').append(option(f.id,f.name+
    (peer?(f.players?' · Player: '+f.players:''):(f.email?' · '+f.email:''))));
}
async function adminPanel() {
  $('msg-admin').hidden=!access.is_admin;
  if(!access.is_admin) return;
  const toggle=$('msg-toggle');
  toggle.textContent=access.enabled?'Pause messaging':'Enable messaging';
  toggle.onclick=async()=>{
    if(access.enabled && !confirm('Pause messaging for all accounts? Existing conversations will remain stored.')) return;
    toggle.disabled=true;
    try {await rpc('kha_messaging_set_enabled',{p_enabled:!access.enabled}); await initialize();}
    catch(e){showError(e);} finally{toggle.disabled=false;}
  };
  const reports=await rpc('kha_message_reports'); const root=$('msg-reports'); root.replaceChildren();
  if(!reports.length) root.append(el('p','No open reports.'));
  for(const r of reports) {
    const card=el('article',undefined,'msg-report');
    card.append(el('strong',r.subject+' · '+scopeName(r)),el('p','Reason: '+r.reason),el('p',r.body));
    for(const hide of [false,true]) card.append(button(hide?'Hide message':'Resolve report',async()=>{
      if(hide && !confirm('Hide this message from participants?')) return;
      try {await rpc('kha_message_resolve',{p_report:r.id,p_hide:hide}); await adminPanel(); status('Report updated.');}
      catch(e){showError(e);}
    }));
    root.append(card);
  }
}
async function initialize() {
  if(!client) {status('Messaging is unavailable.',true); return;}
  const {data:{session}}=await client.auth.getSession();
  if(!session) {status('Sign in to your account to use messaging.'); const a=el('a','Go to sign in'); a.href='parent-account.html'; $('msg-status').append(' ',a); return;}
  activeSession=session;
  access=await rpc('kha_messaging_access');
  await mountAccountNavigation(session);
  $('msg-workspace').hidden=!access.enabled || !access.scopes.length;
  $('msg-new').hidden=!access.scopes.length;
  await adminPanel();
  if(!access.enabled) {threads=[]; clearReader(); renderThreads(); status('Messaging is currently paused.'); return;}
  if(!access.scopes.length) {threads=[]; clearReader(); renderThreads(); status('No team assignments are available for messaging.'); return;}
  $('msg-scope').replaceChildren();
  access.scopes.forEach((s,i)=>$('msg-scope').append(option(String(i),scopeName(s)+' · '+(s.role==='staff'?'Staff':'Family'))));
  const staffScope=access.scopes.findIndex(s=>s.role==='staff');
  if(staffScope>=0) $('msg-scope').value=String(staffScope);
  updateKinds(); await refreshThreads(); status('');
}
$('msg-search').addEventListener('input',renderThreads);
$('msg-new').onclick=()=>{ $('msg-compose').hidden=false; $('msg-subject').focus(); };
$('msg-cancel').onclick=()=>{ $('msg-compose').hidden=true; $('msg-compose').reset(); };
$('msg-scope').onchange=updateKinds;
$('msg-kind').onchange=()=>updateFamilies().catch(showError);
$('msg-compose').onsubmit=async e=>{
  e.preventDefault(); if(busy) return;
  const s=access.scopes[Number($('msg-scope').value)]; if(!s) return;
  if(['announcement','discussion'].includes($('msg-kind').value) &&
    !confirm('Send this '+kinds[$('msg-kind').value].toLowerCase()+' to all families and assigned staff in '+scopeName(s)+'?')) return;
  if(($('msg-kind').value==='family' && s.role==='staff') || $('msg-kind').value==='peer') {
    const recipient=$('msg-family').selectedOptions[0];
    if(!recipient?.value || !confirm('Send this private message to '+recipient.textContent+'?')) return;
  }
  busy=true; const submit=e.currentTarget.querySelector('[type=submit]'); submit.disabled=true;
  try {
    const id=$('msg-kind').value==='peer'
      ? await rpc('kha_message_start_peer',{p_team:s.team_slug,p_age:s.age_group,p_recipient:$('msg-family').value,
          p_subject:$('msg-subject').value,p_body:$('msg-body').value})
      : await rpc('kha_message_start',{p_kind:$('msg-kind').value,p_team:s.team_slug,p_age:s.age_group,
      p_subject:$('msg-subject').value,p_body:$('msg-body').value,
      p_family:$('msg-kind').value==='family' && s.role==='staff'?$('msg-family').value||null:null});
    $('msg-compose').hidden=true; $('msg-compose').reset(); updateKinds();
    await refreshThreads(); await openThread(id); status('Message sent.');
  } catch(err){showError(err);} finally{busy=false;submit.disabled=false;}
};
initialize().catch(showError);
async function refreshInbox() {
  if(document.hidden || !activeSession || busy) return;
  const latest=await rpc('kha_messaging_access');
  if(!access || latest.enabled!==access.enabled || JSON.stringify(latest.scopes)!==JSON.stringify(access.scopes)) {
    access=latest;
    // Hide content while validating the new scope. Keep an unaffected thread open.
    $('msg-workspace').hidden=true;
    if(latest.enabled && latest.scopes.length) await refreshThreads();
    else {threads=[]; clearReader(); renderThreads();}
    await initialize();
    return;
  }
  if(!access.enabled || !access.scopes.length) return;
  const previous=threads.find(t=>t.id===selected)?.updated_at;
  await refreshThreads();
  const current=threads.find(t=>t.id===selected)?.updated_at;
  if(selected && current && previous!==current) await openThread(selected);
}
function refreshSafely() {
  return refreshInbox().catch(()=>{
    threads=[]; clearReader(); renderThreads();
    $('msg-workspace').hidden=true;
    status('Unable to verify message access. Reconnecting…',true);
    access=null;
  });
}
setInterval(refreshSafely,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refreshSafely();});
