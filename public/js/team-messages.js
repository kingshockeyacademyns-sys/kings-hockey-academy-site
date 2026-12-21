import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const $ = id => document.getElementById(id);
const client = window.KHA_SUPABASE_URL && window.KHA_SUPABASE_PUBLISHABLE_KEY
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const teams = {
  'nova-scotia-kings':'Nova Scotia Kings', 'nova-scotia-vipers':'Nova Scotia Vipers',
  'quebec-predators':'Quebec Predators', 'montreal-sentinels':'Montreal Sentinels'
};
const kinds = {announcement:'Team announcement',family:'Private family conversation',staff:'Staff discussion',peer:'Private parent conversation',discussion:'Group chat',direct:'Private chat'};
let composeMode=null, people=[], chosen=new Set(), groupThread=null, composeVersion=0;
let access, activeSession, threads = [], selected = null, messages = [], busy = false, readVersion = 0;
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
  if(t.kind==='direct') return (t.direct_people||[]).join(', ');
  return t.kind==='peer' ? (t.peer_name||'Parent') :
    (t.family_name||'')+(t.family_email?' · '+t.family_email:'');
}
function dateText(d) { return new Date(d).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}); }
function inboxTime(d) {
  const date=new Date(d), now=new Date();
  if(Number.isNaN(date.getTime())) return '';
  if(date.toDateString()===now.toDateString()) return date.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const yesterday=new Date(now); yesterday.setDate(now.getDate()-1);
  if(date.toDateString()===yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([],{month:'short',day:'numeric',...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
function chatIcon(group=false) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  const path=document.createElementNS(ns,'path');
  path.setAttribute('d',group
    ? 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M20 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8'
    : 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.6-4.1A8.5 8.5 0 1 1 21 11.5Z');
  svg.append(path); return svg;
}
function button(text, handler) {
  const b=el('button',text); b.type='button'; b.addEventListener('click',handler); return b;
}
function showError(e) { status(e.message || 'Something went wrong. Please try again.',true); }
function renderThreads() {
  const root=$('msg-threads'); root.replaceChildren();
  const q=$('msg-search').value.trim().toLowerCase();
  const unread=threads.filter(t=>t.unread).length;
  $('msg-unread').textContent=unread ? unread+' unread' : '';
  const visible=threads.filter(t=>(t.subject+' '+scopeName(t)+' '+kinds[t.kind]+' '+recipientText(t)).toLowerCase().includes(q));
  $('msg-count').textContent=q ? visible.length+' result'+(visible.length===1?'':'s') : threads.length+' conversation'+(threads.length===1?'':'s');
  if (!visible.length) root.append(el('p',q?'No conversations match your search.':'Your conversations will appear here.','msg-inbox-empty'));
  for (const t of visible) {
    const b=button('',()=>openThread(t.id).catch(showError));
    b.className='msg-thread'; b.setAttribute('aria-current',String(t.id===selected));
    const avatar=el('span',undefined,'msg-thread-avatar'+(t.kind==='discussion'?' group':''));
    avatar.append(chatIcon(t.kind==='discussion'||t.kind==='staff'||t.kind==='announcement'));
    const content=el('span',undefined,'msg-thread-content');
    const top=el('span',undefined,'msg-thread-top');
    const time=el('time',inboxTime(t.updated_at),'msg-thread-time');
    time.dateTime=t.updated_at; time.title=dateText(t.updated_at);
    top.append(el('strong',t.subject),time);
    const detail=el('span',scopeName(t)+' · '+kinds[t.kind],'msg-thread-detail');
    content.append(top,detail);
    if(recipientText(t)) content.append(el('span',recipientText(t),'msg-thread-recipient'));
    b.append(avatar,content);
    if(t.unread) {
      const dot=el('span',undefined,'msg-thread-unread'); dot.setAttribute('aria-label','Unread'); b.append(dot);
    }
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
  const cursor=previous?.selectionStart, cursorEnd=previous?.selectionEnd;
  const oldLog=root.dataset.threadId===selected ? root.querySelector('.msg-chat-log') : null;
  const oldTop=oldLog?.scrollTop || 0;
  const follow= !oldLog || oldLog.scrollHeight-oldLog.clientHeight-oldTop<48;
  root.replaceChildren(); root.dataset.threadId=selected || '';
  const t=threads.find(t=>t.id===selected);
  $('msg-workspace').classList.toggle('msg-chat-open',Boolean(t));
  if (!t) {
    const empty=el('div',undefined,'msg-empty-chat'), icon=el('span',undefined,'msg-empty-icon');
    icon.append(chatIcon()); empty.append(icon,el('h2','Your messages'),el('p','Select a conversation to open the chat.'));
    root.append(empty); return;
  }
  const header=el('header',undefined,'msg-chat-header');
  const back=button('← Inbox',()=>{
    clearReader(); renderThreads();
    $('msg-search').closest('aside').scrollIntoView({block:'start'});
  });
  back.className='msg-chat-back';
  const heading=el('div',undefined,'msg-chat-heading');
  heading.append(el('h2',t.subject),el('p',scopeName(t)+' · '+kinds[t.kind]+(recipientText(t)?' · '+recipientText(t):''),'msg-meta'));
  const menu=el('details',undefined,'msg-chat-menu');
  menu.append(el('summary','Options'));
  const remove=button('Delete for me',()=>deleteForMe(t.id).catch(showError));
  remove.className='msg-delete-personal';
  menu.append(remove); header.append(back,heading,menu); root.append(header);
  const list=el('div',undefined,'msg-chat-log');
  list.setAttribute('role','log'); list.setAttribute('aria-label','Conversation messages');
  if (hasOlder) {
    const older=button('Load older messages',()=>loadOlder().catch(showError));
    older.className='msg-older'; list.append(older);
  }
  let day='';
  for (const m of messages) {
    const date=new Date(m.created_at);
    const dayKey=date.toLocaleDateString();
    if(dayKey!==day) {
      day=dayKey;
      list.append(el('div',date.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}),'msg-day'));
    }
    const row=el('div',undefined,'msg-chat-row'+(m.mine?' mine':''));
    const card=el('article',undefined,'msg-bubble'+(m.mine?' mine':''));
    card.append(el('strong',m.mine?'You':m.author),el('p',m.body));
    const meta=el('div',undefined,'msg-bubble-meta');
    const time=el('time',date.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
    time.dateTime=m.created_at; time.title=dateText(m.created_at); meta.append(time);
    if (!m.mine) meta.append(button('Report',()=>reportMessage(m.id).catch(showError)));
    card.append(meta); row.append(card); list.append(row);
  }
  if(!messages.length) list.append(el('p','No messages yet.','msg-day'));
  root.append(list);
  if (t.can_post) {
    const form=el('form',undefined,'msg-chat-compose');
    const label=el('label','Reply','msg-sr-only');
    const input=el('textarea'); input.required=true; input.maxLength=4000; input.rows=2; input.placeholder='Write a message…';
    input.value=draft;
    label.htmlFor='msg-reply'; input.id='msg-reply';
    const send=el('button','Send'); send.type='submit';
    form.append(label,input,send);
    form.addEventListener('submit',async e=>{
      e.preventDefault(); if (!input.value.trim()) return;
      send.disabled=true;
      try {
        await rpc('kha_message_reply',{p_thread:t.id,p_body:input.value}); input.value='';
        await refreshThreads(); await openThread(t.id);
        const log=$('msg-reader').querySelector('.msg-chat-log');
        if(log) log.scrollTop=log.scrollHeight;
        status('');
      }
      catch(err){showError(err);send.disabled=false;}
    });
    root.append(form);
    if(focused) {input.focus({preventScroll:true}); input.setSelectionRange(cursor,cursorEnd);}
  }
  list.scrollTop=follow ? list.scrollHeight : oldTop;
}
let hasOlder=false;
async function openThread(id) {
  const changed=selected!==id;
  if(changed) {
    messages=[]; $('msg-reader').dataset.threadId='';
    $('msg-reader').replaceChildren(el('p','Loading conversation…'));
  }
  const version=++readVersion; selected=id;
  let data;
  try {data=await rpc('kha_message_read',{p_thread:id});}
  catch(error) {if(version===readVersion) clearReader(); throw error;}
  if(version!==readVersion) return;
  messages=data; hasOlder=data.length===100; renderThreads(); renderReader();
  if(changed && window.matchMedia('(max-width:700px)').matches)
    $('msg-reader').scrollIntoView({block:'start'});
  if(data.length) await rpc('kha_message_mark_read',{p_thread:id,p_at:data[data.length-1].created_at});
  await refreshThreads();
}
async function loadOlder() {
  const first=messages[0]; if(!first) return;
  const id=selected, data=await rpc('kha_message_read',{p_thread:id,p_before:first.created_at,p_before_id:first.id});
  if(id!==selected) return;
  const log=$('msg-reader').querySelector('.msg-chat-log');
  const oldHeight=log?.scrollHeight||0, oldTop=log?.scrollTop||0;
  messages=[...data,...messages]; hasOlder=data.length===100; renderReader();
  const next=$('msg-reader').querySelector('.msg-chat-log');
  if(next) next.scrollTop=oldTop+next.scrollHeight-oldHeight;
}
async function reportMessage(id) {
  const reason=window.prompt('Why are you reporting this message?'); if(!reason?.trim()) return;
  await rpc('kha_message_report',{p_message:id,p_reason:reason.slice(0,1000)}); status('Report sent to the academy.');
}
let scopeChoices=[];
function mergeScopes(scopes) {
  const byTeam=new Map();
  for(const s of scopes) {
    const key=s.team_slug+'|'+s.age_group;
    if(!byTeam.has(key) || s.role==='staff') byTeam.set(key,s);
  }
  return [...byTeam.values()];
}
function currentScope() { return scopeChoices[Number($('msg-scope').value)]; }
function renderPeople() {
  const root=$('msg-people'), query=$('msg-people-search').value.trim().toLowerCase();
  root.replaceChildren();
  for(const person of people.filter(p=>(p.label+' '+p.role).toLowerCase().includes(query))) {
    const label=el('label',undefined,'msg-person');
    const input=el('input'); input.type='checkbox'; input.checked=chosen.has(person.id);
    input.addEventListener('change',()=>{
      if(input.checked) chosen.add(person.id); else chosen.delete(person.id);
      $('msg-selected-count').textContent=chosen.size+' selected';
    });
    label.append(input,el('span',person.label+' · '+person.role)); root.append(label);
  }
  if(!root.children.length) root.append(el('p',people.length?'No matching people.':'No other people are assigned to this group.'));
  $('msg-selected-count').textContent=chosen.size+' selected';
}
async function updateComposer() {
  const version=++composeVersion, s=currentScope();
  chosen=new Set(); people=[]; groupThread=null;
  $('msg-people-search').value=''; $('msg-people').replaceChildren();
  $('msg-submit').disabled=true;
  if(!s || !composeMode) return;
  const group=composeMode==='group';
  $('msg-people-panel').hidden=group;
  $('msg-subject-label').hidden=group;
  $('msg-body-label').hidden=false;
  $('msg-body').required=true;
  $('msg-submit').textContent=group?'Start group chat':'Send message';
  $('msg-compose-help').textContent=group
    ? 'All current families and assigned staff can read and reply.'
    : 'Only the people you select can read and reply.';
  try {
    if(group) {
      const id=await rpc('kha_message_group_thread',{p_team:s.team_slug,p_age:s.age_group});
      if(version!==composeVersion) return;
      groupThread=id;
      if(id) {
        $('msg-body-label').hidden=true; $('msg-body').required=false;
        $('msg-submit').textContent='Open group chat';
      } else if(s.role!=='staff') {
        $('msg-body-label').hidden=true; $('msg-body').required=false;
        $('msg-compose-help').textContent='Assigned staff can start the group chat for this team and age group.';
        return;
      }
    } else {
      const list=await rpc('kha_message_people',{p_team:s.team_slug,p_age:s.age_group});
      if(version!==composeVersion) return;
      people=list; renderPeople();
    }
    $('msg-submit').disabled=false;
  } catch(error) { if(version===composeVersion) showError(error); }
}
function showComposer(mode) {
  const scope=$('msg-scope').value;
  composeMode=mode;
  $('msg-compose').reset();
  $('msg-scope').value=scope;
  $('msg-compose-title').textContent=mode==='group'?'Group chat':'New private chat';
  $('msg-compose').hidden=false;
  updateComposer();
  $('msg-scope').focus();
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
  scopeChoices=mergeScopes(access.scopes);
  scopeChoices.forEach((s,i)=>$('msg-scope').append(option(String(i),scopeName(s)+' · '+(s.role==='staff'?'Staff':'Family'))));
  const staffScope=scopeChoices.findIndex(s=>s.role==='staff');
  if(staffScope>=0) $('msg-scope').value=String(staffScope);
  await refreshThreads(); status('');
}
$('msg-search').addEventListener('input',renderThreads);
$('msg-new').onclick=()=>showComposer('private');
$('msg-group').onclick=()=>showComposer('group');
$('msg-cancel').onclick=()=>{ ++composeVersion; composeMode=null; $('msg-compose').hidden=true; $('msg-compose').reset(); };
$('msg-scope').onchange=updateComposer;
$('msg-people-search').oninput=renderPeople;
$('msg-compose').onsubmit=async e=>{
  e.preventDefault(); if(busy) return;
  const s=currentScope(); if(!s || !composeMode) return;
  if(composeMode==='group' && groupThread) {
    const id=groupThread;
    $('msg-compose').hidden=true; composeMode=null;
    try {
      await refreshThreads();
      if(!threads.some(t=>t.id===id)) { status('This group chat was deleted from your account. New messages will bring it back.'); return; }
      await openThread(id);
    } catch(err) { showError(err); }
    return;
  }
  if(composeMode==='group' && !confirm('Start a group chat for all families and staff in '+scopeName(s)+'?')) return;
  if(composeMode==='private') {
    if(!chosen.size) { $('msg-compose-help').textContent='Select at least one person.'; return; }
    const names=people.filter(p=>chosen.has(p.id)).map(p=>p.label).join(', ');
    if(!confirm('Send this private message to '+names+'?')) return;
  }
  busy=true; const submit=e.currentTarget.querySelector('[type=submit]'); submit.disabled=true;
  try {
    const id=composeMode==='group'
      ? await rpc('kha_message_group_send',{p_team:s.team_slug,p_age:s.age_group,p_body:$('msg-body').value})
      : await rpc('kha_message_start_direct',{p_team:s.team_slug,p_age:s.age_group,p_recipients:[...chosen],
          p_subject:$('msg-subject').value.trim()||'Private chat',p_body:$('msg-body').value});
    ++composeVersion; composeMode=null; $('msg-compose').hidden=true; $('msg-compose').reset();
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
