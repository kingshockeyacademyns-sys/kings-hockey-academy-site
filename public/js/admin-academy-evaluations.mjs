import {applyJerseys,playerLabel} from './tryout-jersey-model.mjs?v=1';
import {renderJerseys,printJerseyHandout} from './tryout-jersey-ui.mjs?v=3';
import {academyTeams,academyTeamName} from './academy-teams.mjs?v=1';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {mergeLinked,applyCriteria} from './tryout-linked-model.mjs?v=2';
import {criteriaFor} from './tryout-scoring-model.mjs?v=2';
import {renderCriteriaSettings} from './tryout-criteria-ui.mjs?v=2';
import {createWorkspaceSync} from './tryout-workspace-sync.mjs';
import {createScoring} from './tryout-scoring-ui.mjs?v=9';
import {createResults} from './tryout-results-ui.mjs?v=4';
import {createSelectionBoard} from './tryout-selection-ui.mjs?v=10';

const $=s=>document.querySelector(s);
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
const button=(text,fn)=>{const n=el('button',text);n.type='button';n.onclick=fn;return n;};
let client, owner, sync, current='', event=null, mode='setup', section='sessions', state='', draft=false, loading=false;
let jerseyConfig=null;
let entries=[], filters={team:'',age:''};
const scopeKey=t=>t.id+'|'+t.age;
const teamName=academyTeamName;
function splitLegacy(saved,ids) {
  if(!saved)return null;
  const copy=structuredClone(saved), allowed=new Set(ids || []);
  if(copy.players)copy.players=copy.players.filter(p=>allowed.has(p.id));
  for(const key of ['evaluations','attendance'])if(copy[key])copy[key]=copy[key].filter(r=>allowed.has(r.playerId));
  if(copy.selection)for(const key of ['decisions','history'])if(copy.selection[key])copy.selection[key]=copy.selection[key].filter(r=>allowed.has(r.playerId));
  return copy;
}
const get=()=>event;
const scoring=createScoring($('[data-scoring]'),get,(change,message)=>update(change,message));
const results=createResults($('[data-results]'),get,change=>update(change));
const selection=createSelectionBoard($('[data-selection]'),get,(change,message)=>update(change,message),()=>owner,{
  live:true,
  getNames:async (source,ids)=>{
    if(state!=='saved' || source.id!==event?.id)throw new Error('Wait for the evaluation to finish saving.');
    const tryoutId=current.split('|')[0], names=new Map();
    for(let i=0;i<ids.length;i+=8) {
      const batch=await Promise.all(ids.slice(i,i+8).map(async id=>{
        const player=source.players.find(p=>p.id===id);
        const {data,error}=await client.rpc('kha_academy_evaluations_identity',{p_id:tryoutId,p_number:player.number});
        if(error || !data?.name?.trim())throw new Error('A registration name could not be retrieved.');
        return [id,data.name];
      }));
      for(const [id,name] of batch)names.set(id,name);
    }
    return names;
  }
});
function status(message,kind) {
  state=kind;$('[data-status]').textContent=message;
  $('[data-retry]').hidden=kind!=='error';
  $('[data-local]').hidden=$('[data-cloud]').hidden=kind!=='conflict';
}
function canLeave() {
  if(draft && !confirm('Discard unsaved evaluation settings?'))return false;
  if(!scoring.canLeave() || !results.canLeave() || !selection.canLeave())return false;
  draft=false;return true;
}
function update(change,message='Evaluation settings saved.') {
  if(!event)return false;
  const next=structuredClone(event);change(next);applyCriteria(next);
  try {
    sync.save({version:1,events:[next]});event=next;draft=false;render();
    $('[data-notice]').textContent=message;return true;
  } catch {$('[data-notice]').textContent='Could not save the browser recovery copy.';return false;}
}
function render() {
  $('[data-detail]').hidden=!event;
  if(!event)return;
  $('[data-title]').textContent=event.name+' · '+event.age;
  const active=event.players.filter(p=>p.active!==false).length;
  $('[data-stats]').replaceChildren(...[active+' active players',event.players.length-active+' inactive',event.sessions.length+' sessions',event.evaluators.length+' evaluators'].map(t=>el('span',t)));
  const warnings=[];
  if(event.archivedSessions.length)warnings.push(event.archivedSessions.length+' previous session(s) changed or were removed. Their scores are retained for review and excluded from current results.');
  if(event.players.some(p=>p.positionReview))warnings.push('A scored player’s registered position changed. The original scoring category is retained for review.');
  if(!event.sessions.length)warnings.push('Add sessions to the website tryout to enable scoring.');
  $('[data-warning]').textContent=warnings.join(' ');
  for(const n of document.querySelectorAll('[data-panel]'))n.hidden=n.dataset.panel!==mode;
  for(const n of document.querySelectorAll('[data-tab]'))n.setAttribute('aria-current',String(n.dataset.tab===mode));
  for(const n of document.querySelectorAll('[data-section]'))n.setAttribute('aria-current',String(n.dataset.section===section));
  for(const n of document.querySelectorAll('[data-linked-section]'))n.hidden=n.dataset.linkedSection!==section;
  if(mode==='scoring') {
    if(event.players.some(p=>p.active!==false && !p.jerseyNumber)) {
      const root=$('[data-scoring]');root.replaceChildren(el('p','Assign jerseys to all active players before entering scores.'));
      root.append(button('Open jersey setup',()=>{mode='setup';section='jerseys';render();}));
    } else scoring.render();
  }
  if(mode==='results')results.render();
  if(mode==='selection')selection.render();
  if(mode!=='setup')return;
  const sessions=$('[data-sessions]');sessions.replaceChildren();
  for(const s of event.sessions){
    const row=el('div');row.className='lab-item';const info=el('div');
    info.append(el('strong',s.name),el('small',[s.date,s.start+'–'+s.end,s.location].filter(Boolean).join(' · ')));row.append(info);sessions.append(row);
  }
  renderJerseys($('[data-jerseys]'),{event,config:jerseyConfig,
    save:async groups=>{
      if(state!=='saved' || !canLeave())return 'Wait for the current save to finish.';
      const [id,age]=current.split('|');
      const {error}=await client.rpc('kha_academy_jersey_assign',{p_id:id,p_age:age,p_groups:groups});
      if(error)return error.message;
      const value=await sync.open();
      if(value?.events?.[0])event=value.events[0];
      render();$('[data-notice]').textContent='Jersey assignments saved.';return '';
    },
    balance:async()=>{
      if(state!=='saved' || !canLeave())return 'Wait for the current save to finish.';
      const [id,age]=current.split('|');
      const {data,error}=await client.rpc('kha_academy_jersey_balance_goalies',{p_id:id,p_age:age});
      if(error)return error.message;
      const value=await sync.open();if(value?.events?.[0])event=value.events[0];
      render();$('[data-notice]').textContent='Goalies balanced. '+data.moved+' jersey assignment(s) changed.';
      return '';
    },
    handout:async()=>{
      if(state!=='saved')return 'Wait for the current save to finish.';
      const [id,age]=current.split('|');
      const {data,error}=await client.rpc('kha_academy_jersey_handout',{p_id:id,p_age:age});
      if(error)return error.message;
      if(!data?.length)return 'Assign jersey numbers before printing.';
      printJerseyHandout(teamName(entries.find(t=>scopeKey(t)===current)?.team)+' · '+event.name+' · '+event.age,data);return '';
    }});
  if(!event.sessions.length)sessions.append(el('p','No active sessions in the registration.'));
  const evaluators=$('[data-evaluators]');evaluators.replaceChildren();
  for(const e of event.evaluators) {
    const line=el('div');line.className='lab-item';line.append(el('strong',e.name));
    line.append(button('Remove',()=>{
      if((event.evaluations || []).some(r=>r.evaluatorId===e.id)){alert('This evaluator has scores and must be retained.');return;}
      if(!canLeave() || !confirm('Remove this evaluator?'))return;
      update(t=>{t.evaluators=t.evaluators.filter(x=>x.id!==e.id);
        for(const s of [...t.sessions,...t.archivedSessions])s.evaluatorIds=(s.evaluatorIds || []).filter(id=>id!==e.id);});
    }));evaluators.append(line);
  }
  renderCriteriaSettings($('[data-criteria]'),event,criteria=>update(t=>{
    if(!(t.evaluations || []).length)t.scoringCriteria=criteria;
  },'Scoring criteria saved.'));
  const identities=$('[data-identities]');identities.replaceChildren();
  for(const p of event.players) {
    const line=el('p',playerLabel(p)+' · '+p.position+(p.active===false?' · Inactive':'')+' ');
    const name=el('span');
    line.append(button('Reveal name',async()=>{
      const {data,error}=await client.rpc('kha_academy_evaluations_identity',{p_id:current.split('|')[0],p_number:p.number});
      name.textContent=error?'Unable to retrieve.':data?.name || 'Registration unavailable.';
    }),name);identities.append(line);
  }
  const archive=$('[data-archive]');archive.replaceChildren();
  const oldSessions=new Set(event.archivedSessions.map(s=>s.id));
  const inactive=new Set(event.players.filter(p=>p.active===false).map(p=>p.id));
  const historical=(event.evaluations || []).filter(r=>oldSessions.has(r.sessionId) || inactive.has(r.playerId));
  if(!historical.length)archive.append(el('p','No archived evaluations.'));
  for(const r of historical) {
    const p=event.players.find(x=>x.id===r.playerId), s=[...event.sessions,...event.archivedSessions].find(x=>x.id===r.sessionId);
    const evaluator=event.evaluators.find(x=>x.id===r.evaluatorId);
    archive.append(el('p',playerLabel(p)+' · '+(s?.name || 'Previous session')+' · '+(evaluator?.name || 'Evaluator')+
      ' · '+r.status+' · '+Object.entries(r.scores || {}).map(([k,v])=>(criteriaFor(p).find(([key])=>key===k)?.[1] || k)+': '+v).join(', ')+(r.notes?' · '+r.notes:'')));
  }
}
async function open(key) {
  const [id,age]=key.split('|');
  loading=true;
  try {
    current=key;event=null;jerseyConfig=null;mode='setup';section='sessions';
    showScopes();
    if(!key){status('No academy tryouts match this view.','saved');render();return;}
    const adapter={rpc:async(name,args)=>{
      if(name==='kha_lab_workspace_get') {
        const {data,error}=await client.rpc('kha_academy_evaluation_scope_get',{p_id:id,p_age:age});
        if(error)return {error};
        const jersey=await client.rpc('kha_academy_jersey_get',{p_id:id,p_age:age});
        if(jersey.error)return {error:jersey.error};
        jerseyConfig=jersey.data;
        if(jerseyConfig.groups?.length) {
          const assigned=new Set(jerseyConfig.assignments.map(a=>a.playerId));
          const missing=data.source.players.filter(p=>p.active!==false && !assigned.has(p.id)).length;
          const free=jerseyConfig.groups.reduce((n,g)=>n+g.capacity,0)-jerseyConfig.assignments.length;
          if(missing && free>=missing) {
            const result=await client.rpc('kha_academy_jersey_assign',{p_id:id,p_age:age,p_groups:jerseyConfig.groups});
            if(!result.error)jerseyConfig=result.data;
          }
        }
        data.source=applyJerseys(data.source,jerseyConfig);
        return {data:{revision:data.revision,payload:{version:1,events:[mergeLinked(data.source,data.legacy?splitLegacy(data.saved,data.playerIds):data.saved)]}}};
      }
      return client.rpc('kha_academy_evaluation_scope_save',{p_id:id,p_age:age,p_event:args.p_payload.events[0],p_revision:args.p_revision});
    }};
    sync=createWorkspaceSync(adapter,'kha-linked-scoped-v1:'+owner+':'+key,status,value=>{event=value.events[0];render();});
    const value=await sync.open();
    if(!value?.events?.[0])throw new Error('Could not load the evaluation.');
    event=value.events[0];void sync.start();render();
  } catch(err){$('[data-notice]').textContent=err.message;status('Could not load evaluations. Retry refresh.','error');}
  finally{loading=false;}
}
function showScopes(preferred=current) {
  const team=$('[data-team-filter]').value, age=$('[data-age-filter]').value;
  const visible=entries.filter(t=>(!team||t.team===team)&&(!age||t.age===age));
  const select=$('[data-tryout]');
  select.replaceChildren();
  const groups=new Map();
  for(const t of visible){
    if(!groups.has(t.team)){const group=el('optgroup');group.label=teamName(t.team);groups.set(t.team,group);select.append(group);}
    groups.get(t.team).append(new Option((t.age||'All ages')+' · '+t.name+(t.published?(t.open?' · Open':' · Closed'):' · Private'),scopeKey(t)));
  }
  const requested=preferred || new URLSearchParams(location.search).get('tryout') || '';
  const requestedAge=new URLSearchParams(location.search).get('age');
  const match=visible.find(t=>scopeKey(t)===requested) ||
    visible.find(t=>t.id===requested && (!requestedAge || t.age===requestedAge)) || visible[0];
  if(match)select.value=scopeKey(match);
  const cards=$('[data-scope-list]');
  cards.replaceChildren(...visible.map(t=>{
    const card=button('',async()=>{
      const key=scopeKey(t);
      if(key===current || loading)return;
      if(state!=='saved' || !canLeave())return;
      select.value=key;await open(key);showScopes();
    });
    card.setAttribute('aria-current',String(scopeKey(t)===(match?scopeKey(match):'')));
    card.append(el('strong',(t.age||'All ages')+' · '+teamName(t.team)),
      el('small',t.name+' · '+(t.published?(t.open?'Open':'Closed'):'Private')));
    return card;
  }));
  const selectedTeam=$('[data-team-filter]').value;
  for(const [slug,name] of Object.entries(academyTeams)){
    if(selectedTeam && selectedTeam!==slug)continue;
    if(visible.some(t=>t.team===slug))continue;
    const empty=el('div');empty.className='academy-empty-team';
    empty.append(el('strong',name),el('small',age?'No '+age+' evaluations yet.':'No evaluations created yet.'));
    const link=el('a','Create tryout');link.href='admin-tryout-editor.html?team='+encodeURIComponent(slug);
    empty.append(link);cards.append(empty);
  }
  select.disabled=!visible.length;
  $('[data-scope-count]').textContent=visible.length+' of '+entries.length+' team and age evaluations';
  return match?scopeKey(match):'';
}
async function list() {
  const {data,error}=await client.rpc('kha_academy_evaluation_scopes_list');
  if(error)throw new Error('Could not load academy tryouts.');
  entries=data || [];
  for(const [selector,values,label] of [
    ['[data-team-filter]',[...new Set([...Object.keys(academyTeams),...entries.map(t=>t.team).filter(Boolean)])],teamName],
    ['[data-age-filter]',[...new Set(entries.map(t=>t.age).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),v=>v]
  ]){
    const node=$(selector), previous=node.value, first=node.options[0].cloneNode(true);
    node.replaceChildren(first,...values.map(v=>new Option(label(v),v)));
    if(values.includes(previous))node.value=previous;
  }
  return showScopes();
}
for(const selector of ['[data-team-filter]','[data-age-filter]'])$(selector).onchange=async()=>{
  if(state!=='saved' || !canLeave()){
    $('[data-team-filter]').value=filters.team;$('[data-age-filter]').value=filters.age;showScopes();return;
  }
  filters={team:$('[data-team-filter]').value,age:$('[data-age-filter]').value};
  const key=showScopes();if(key!==current)await open(key);
};
$('[data-tryout]').onchange=async e=>{
  const id=e.target.value;
  if(loading || state!=='saved' || !canLeave()){e.target.value=current;return;}
  await open(id);showScopes();
};
$('[data-refresh]').onclick=async()=>{
  if(state==='saving' || loading || !canLeave())return;
  try {
    const key=await list();
    if(key!==current || !event)await open(key);
    else if(state==='error')await sync.retry();
    else {
      const value=await sync.open();
      if(value?.events?.[0]){event=value.events[0];render();}
    }
    $('[data-notice]').textContent='Registrations refreshed.';
  }catch(err){$('[data-notice]').textContent=err.message;}
};
$('[data-retry]').onclick=()=>void sync?.retry();
$('[data-local]').onclick=()=>{if(canLeave() && confirm('Replace the saved evaluation with this browser copy?'))void sync.resolve(true);};
$('[data-cloud]').onclick=()=>{if(canLeave() && confirm('Use the saved evaluation copy?'))void sync.resolve(false);};
for(const n of document.querySelectorAll('[data-tab]'))n.onclick=()=>{
  if(n.dataset.tab!==mode && canLeave()){mode=n.dataset.tab;render();}
};
for(const n of document.querySelectorAll('[data-section]'))n.onclick=()=>{
  if(n.dataset.section!==section && canLeave()){section=n.dataset.section;render();}
};
$('[data-add-evaluator]').addEventListener('input',()=>{draft=true;});
$('[data-criteria]').addEventListener('input',()=>{draft=true;});
$('[data-add-evaluator]').onsubmit=e=>{
  e.preventDefault();const input=e.currentTarget.elements.name, name=input.value.trim();
  if(!name || !event)return;
  update(t=>t.evaluators.push({id:crypto.randomUUID(),name,role:'Evaluator'}),'Evaluator added.');
  input.value='';
};
window.addEventListener('beforeunload',e=>{if(draft || state==='saving' || state==='error' || state==='conflict'){e.preventDefault();e.returnValue='';}});
async function initialize() {
  client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session}}=await client.auth.getSession();
  if(!session){location.replace('parent-account.html');return;}
  const {data:allowed,error:permissionError}=await client.rpc('kha_has_admin_permission',{p_permission:'tryouts.manage'});
  if(permissionError || allowed!==true)throw new Error('Tryout management permission required.');
  owner=session.user.id;
  const id=await list();await open(id);
  $('[data-access]').hidden=true;$('[data-workspace]').hidden=false;
  setInterval(async()=>{
    if(loading || state!=='saved' || draft || scoring.isDirty() || results.isDirty() || selection.isDirty())return;
    try {
      const id=await list();
      if(!current || id!==current){if(!draft && !scoring.isDirty() && !results.isDirty() && !selection.isDirty())await open(id);return;}
      const value=await sync.open();
      if(value?.events?.[0] && JSON.stringify(value.events[0])!==JSON.stringify(event)){event=value.events[0];render();$('[data-notice]').textContent='Registration changes synced.';}
    }catch{/* Keep the current evaluation available. */}
  },30000);
}
initialize().catch(err=>{$('[data-access]').textContent=err.message || 'Could not open academy evaluations.';});
