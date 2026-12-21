let activeTab='overview', teamFilter='', ageFilter='', openedGroup=null, requestVersion=0;
const ages=['U9','U11','U13','U15'];
const tabs=[['overview','Overview'],['announcements','Announcements'],['groups','Group chats'],
  ['reports','Reports'],['settings','Settings'],['activity','Activity log']];

export async function renderMessagingAdmin({root,rpc,el,button,teams,scopeName,onGlobalChange}) {
  const version=++requestVersion;
  root.replaceChildren(el('p','Loading messaging dashboard…'));
  let data,reports;
  try {
    [data,reports]=await Promise.all([
      rpc('kha_message_admin_dashboard',{p_team:teamFilter||null,p_age:ageFilter||null}),
      rpc('kha_message_reports')
    ]);
  } catch(error) {
    if(version===requestVersion) root.replaceChildren(el('h2','Messaging dashboard'),el('p',error.message),
      button('Retry',()=>renderMessagingAdmin({root,rpc,el,button,teams,scopeName,onGlobalChange})));
    return;
  }
  if(version!==requestVersion) return;
  reports=reports.filter(r=>(!teamFilter||r.team_slug===teamFilter)&&(!ageFilter||r.age_group===ageFilter));
  const ctx={root,rpc,el,button,teams,scopeName,onGlobalChange};
  const reload=()=>renderMessagingAdmin(ctx);
  root.replaceChildren();
  const head=el('div',undefined,'msg-admin-heading');
  const title=el('div'); title.append(el('p','KINGS ADMINISTRATION','msg-admin-kicker'),el('h2','Messaging dashboard'));
  head.append(title,el('span',data.enabled?'Messaging active':'Messaging paused','msg-admin-state'+(data.enabled?'':' paused')));
  root.append(head);
  const nav=el('nav',undefined,'msg-admin-tabs'); nav.setAttribute('aria-label','Messaging administration');
  for(const [key,label] of tabs) {
    const b=button(label,()=>{activeTab=key; openedGroup=null; reload();});
    b.setAttribute('aria-current',String(activeTab===key)); nav.append(b);
  }
  root.append(nav);
  const filters=el('div',undefined,'msg-admin-filters');
  function filter(label,values,value,change) {
    const wrap=el('label',label), select=el('select');
    for(const [id,name] of values) {const o=el('option',name);o.value=id;select.append(o);}
    select.value=value; select.onchange=()=>{change(select.value);openedGroup=null;reload();};
    wrap.append(select); return wrap;
  }
  filters.append(filter('Team',[['','All teams'],...Object.entries(teams)],teamFilter,v=>teamFilter=v),
    filter('Age group',[['','All ages'],...ages.map(a=>[a,a])],ageFilter,v=>ageFilter=v));
  root.append(filters);
  const body=el('div',undefined,'msg-admin-body'), notice=el('p','', 'msg-admin-notice');
  notice.setAttribute('role','status'); root.append(notice,body);
  async function action(fn,success) {
    try {await fn(); await reload(); const n=root.querySelector('.msg-admin-notice'); if(n) n.textContent=success;}
    catch(error){notice.textContent=error.message; notice.classList.add('msg-error');}
  }
  function metric(label,value,tab) {
    const b=button('',()=>{activeTab=tab;openedGroup=null;reload();});
    b.className='msg-admin-metric'; b.append(el('strong',String(value)),el('span',label)); return b;
  }
  function meta(t) {
    return scopeName(t)+' · '+new Date(t.updated_at||t.created_at).toLocaleString([],{dateStyle:'medium',timeStyle:'short'});
  }
  function entry(title,description) {
    const card=el('article',undefined,'msg-admin-entry');
    card.append(el('strong',title),el('p',description)); return card;
  }
  function field(label,tag,props={}) {
    const wrap=el('label',label), input=el(tag);
    Object.assign(input,props); wrap.append(input); return [wrap,input];
  }
  function checks(label,values,selected) {
    const box=el('fieldset',undefined,'msg-admin-checks'); box.append(el('legend',label));
    const inputs=[];
    for(const [value,name] of values) {
      const l=el('label'), i=el('input'); i.type='checkbox'; i.value=value; i.checked=value===selected;
      l.append(i,el('span',name)); box.append(l); inputs.push(i);
    }
    return [box,()=>inputs.filter(i=>i.checked).map(i=>i.value)];
  }
  if(activeTab==='overview') {
    body.append(el('h3','Overview'));
    const metrics=el('div',undefined,'msg-admin-metrics');
    metrics.append(metric('Group chats',data.group_count,'groups'),metric('Announcements',data.announcement_count,'announcements'),
      metric('Open reports',data.report_count,'reports'));
    body.append(metrics,el('h3','Recent group activity'));
    const recent=data.groups.slice(0,5);
    if(!recent.length) body.append(el('p','No group activity for this selection.'));
    for(const t of recent) body.append(entry(t.subject,meta(t)+' · '+(t.kind==='announcement'?'Announcement':'Group chat')));
  } else if(activeTab==='announcements') {
    body.append(el('h3','Send a team announcement'),el('p','Each selected team and age group receives its own announcement.'));
    const form=el('form',undefined,'msg-admin-form');
    const [teamBox,getTeams]=checks('Teams',Object.entries(teams),teamFilter);
    const [ageBox,getAges]=checks('Age groups',ages.map(a=>[a,a]),ageFilter);
    const [subjectLabel,subject]=field('Subject','input',{required:true,maxLength:160});
    const [bodyLabel,message]=field('Announcement','textarea',{required:true,maxLength:4000,rows:4});
    const send=el('button','Send announcement'); send.type='submit';
    form.append(teamBox,ageBox,subjectLabel,bodyLabel,send);
    form.onsubmit=async e=>{
      e.preventDefault(); const ts=getTeams(), as=getAges();
      if(!ts.length||!as.length) {notice.textContent='Select at least one team and age group.';return;}
      if(!confirm('Send this announcement to '+ts.length+' team(s) across '+as.length+' age group(s)?')) return;
      send.disabled=true;
      await action(()=>rpc('kha_message_admin_announce_many',{p_teams:ts,p_ages:as,p_subject:subject.value,p_body:message.value}),'Announcement sent.');
      send.disabled=false;
    };
    body.append(form,el('h3','Recent announcements'));
    const list=data.groups.filter(t=>t.kind==='announcement');
    if(!list.length) body.append(el('p','No announcements for this selection.'));
    for(const t of list) body.append(entry(t.subject,meta(t)));
  } else if(activeTab==='groups') {
    body.append(el('h3','Group chat management'));
    const groups=data.groups.filter(t=>t.kind==='discussion');
    if(!groups.length) body.append(el('p','No group chats for this selection.'));
    for(const t of groups) {
      const card=entry(t.subject,meta(t)+(t.locked_at?' · Locked':' · Open'));
      const actions=el('div',undefined,'msg-admin-actions');
      actions.append(button('Review chat',()=>{openedGroup=openedGroup===t.id?null:t.id; reload();}),
        button(t.locked_at?'Unlock':'Lock',()=>{
          if(confirm((t.locked_at?'Unlock':'Lock')+' this group chat?'))
            action(()=>rpc('kha_message_admin_lock',{p_thread:t.id,p_locked:!t.locked_at}),'Group chat updated.');
        }));
      card.append(actions);
      if(openedGroup===t.id) {
        const log=el('div',undefined,'msg-admin-log'); log.append(el('p','Loading messages…')); card.append(log);
        rpc('kha_message_admin_group_read',{p_thread:t.id}).then(items=>{
          log.replaceChildren();
          if(!items.length) log.append(el('p','No messages.'));
          for(const m of items) {
            const item=el('article'); item.append(el('strong',m.author+' · '+new Date(m.created_at).toLocaleString()),el('p',m.body)); log.append(item);
          }
        }).catch(error=>log.replaceChildren(el('p',error.message)));
      }
      body.append(card);
    }
  } else if(activeTab==='reports') {
    body.append(el('h3','Open reports'));
    if(!reports.length) body.append(el('p','No open reports for this selection.'));
    for(const r of reports) {
      const card=entry(r.subject,scopeName(r)+' · '+new Date(r.created_at).toLocaleString());
      card.append(el('p','Reason: '+r.reason),el('blockquote',r.body));
      const actions=el('div',undefined,'msg-admin-actions');
      for(const hide of [false,true]) actions.append(button(hide?'Hide message':'Resolve report',()=>{
        if(hide&&!confirm('Hide this message from participants?')) return;
        action(()=>rpc('kha_message_resolve',{p_report:r.id,p_hide:hide}),'Report updated.');
      }));
      card.append(actions); body.append(card);
    }
  } else if(activeTab==='settings') {
    body.append(el('h3','Messaging settings'),el('p',data.enabled?'Messaging is enabled across the academy.':'Messaging is paused across the academy.'));
    body.append(button(data.enabled?'Pause all messaging':'Enable all messaging',async()=>{
      if(data.enabled&&!confirm('Pause messaging for all accounts?')) return;
      try {await rpc('kha_messaging_set_enabled',{p_enabled:!data.enabled}); await onGlobalChange(); await reload();}
      catch(error){notice.textContent=error.message;}
    }));
    body.append(el('h3','Team and age group settings'));
    if(!teamFilter) body.append(el('p','Select a specific team above to change its setting.'));
    else {
      const paused=ageFilter ? data.paused.some(s=>s.team_slug===teamFilter&&s.age_group===ageFilter)
        : ages.every(a=>data.paused.some(s=>s.team_slug===teamFilter&&s.age_group===a));
      const scope=ageFilter?'this age group':'all age groups on this team';
      body.append(el('p',paused?'Sending is paused for '+scope+'.':'Sending is enabled for some or all of '+scope+'.'),
        button(paused?'Resume team messaging':'Pause team messaging',()=>{
          if(confirm((paused?'Resume':'Pause')+' messaging for '+scope+'?'))
            action(()=>rpc('kha_message_admin_scope_pause',{p_team:teamFilter,p_age:ageFilter||null,p_paused:!paused}),'Setting updated.');
        }));
    }
  } else if(activeTab==='activity') {
    body.append(el('h3','Recent administration activity'));
    if(!data.activity.length) body.append(el('p','No recorded activity for this selection.'));
    for(const a of data.activity) body.append(entry(a.action,(a.team_slug?scopeName(a):'Academy wide')+
      ' · '+a.actor+' · '+new Date(a.created_at).toLocaleString()));
  }
}
