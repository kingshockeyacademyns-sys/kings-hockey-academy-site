import {academyTeams,academyTeamName} from './academy-teams.mjs?v=1';
import {independentJerseyConfig,decorateIndependentJerseys,assignIndependentJerseys,balanceIndependentGoalies} from './tryout-independent-jerseys.mjs?v=2';
import {renderJerseys,printJerseyHandout} from './tryout-jersey-ui.mjs?v=3';
import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ages, positions, blankStore, newEvent, validate, removeItem, isUntouchedExample } from './tryout-lab-model.mjs?v=2';
import {pruneScoring} from './tryout-scoring-model.mjs?v=2';
import {createScoring} from './tryout-scoring-ui.mjs?v=9';
import {createResults} from './tryout-results-ui.mjs?v=4';
import {createSelectionBoard} from './tryout-selection-ui.mjs?v=10';
import {pruneSelection} from './tryout-selection-model.mjs';
import {parseRosterCsv,randomTestNumber} from './tryout-csv.mjs?v=2';
import {createWorkspaceSync} from './tryout-workspace-sync.mjs';
import {applyCriteria} from './tryout-linked-model.mjs?v=2';
import {renderCriteriaSettings} from './tryout-criteria-ui.mjs?v=2';

const $ = selector => document.querySelector(selector);
const makeId = () => crypto.randomUUID();
const labels = {sessions:'Sessions', players:'Players', evaluators:'Evaluators'};
const singular = {sessions:'session', players:'player', evaluators:'evaluator'};
let store = blankStore(), key = '', selected = '', tab = 'sessions', editing = null, mode = 'setup', actor = '', labClient, workspaceSync, syncState='', criteriaDirty=false;
const event = () => {const item=store.events.find(item => item.id === selected);return item && decorateIndependentJerseys(applyCriteria(item));};
const dialog = $('[data-dialog]'), form = $('[data-form]');
const scoring = createScoring($('[data-scoring]'), event, (change, message) => {
  const next = copy();
  change(next.events.find(item => item.id === selected));
  return save(next, message);
});
const results = createResults($('[data-results-content]'), event, (change, message) => {
  const next = copy();
  change(next.events.find(item => item.id === selected));
  return save(next, message);
});
const selection = createSelectionBoard($('[data-selection-content]'), event, (change, message) => {
  const next = copy();
  change(next.events.find(item => item.id === selected));
  return save(next, message);
}, () => actor,{
  getNames:async (source,ids)=>{
    if(syncState!=='saved' || source.id!==selected)throw new Error('Wait for the workspace to finish saving.');
    const {data,error}=await labClient.rpc('kha_lab_jersey_handout',{p_event:source.id,p_players:ids});
    if(error)throw new Error('Player names could not be retrieved. Import the player CSV first.');
    const names=new Map((data || []).map(r=>[r.id,r.name]));
    if(ids.some(id=>!names.get(id)?.trim()))throw new Error('Some player names are unavailable. Import those players from a CSV first.');
    return names;
  }
});
const canLeave = () => {
  if(criteriaDirty && !confirm('Discard unsaved scoring criteria?'))return false;
  if(!scoring.canLeave() || !results.canLeave() || !selection.canLeave())return false;
  criteriaDirty=false;return true;
};
function notice(message) {
  $('[data-notice]').textContent = message;
  $('[data-notice]').hidden = !message;
}
function save(next, message) {
  try {
    workspaceSync.save(next);
    store = next;
    render();
    notice(message);
    return true;
  } catch {
    notice('Could not save the local recovery copy. Check browser storage and try again.');
    return false;
  }
}
function syncStatus(message,state) {
  syncState=state;
  $('[data-sync-status]').textContent=message;
  $('[data-sync-retry]').hidden=state!=='error';
  $('[data-sync-local]').hidden=state!=='conflict';
  $('[data-sync-cloud]').hidden=state!=='conflict';
}
$('[data-sync-retry]').addEventListener('click',()=>{if(canLeave()) void workspaceSync.retry();});
$('[data-sync-local]').addEventListener('click',()=>{if(canLeave() && confirm('Replace the account copy with this browser copy?')) void workspaceSync.resolve(true);});
$('[data-sync-cloud]').addEventListener('click',()=>{if(canLeave() && confirm('Use the account copy? The browser copy will be backed up locally.')) void workspaceSync.resolve(false);});
$('[data-sync-export]').addEventListener('click',()=>{
  const blob=new Blob([JSON.stringify(store,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), link=element('a');
  link.href=url; link.download='kings-tryout-workspace.json'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener('beforeunload',e=>{if(syncState==='saving' || syncState==='error' || syncState==='conflict'){e.preventDefault();e.returnValue='';}});
const copy = () => structuredClone(store);
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function render() {
  const overview=$('[data-independent-overview]');overview.replaceChildren();
  const team=$('[data-overview-team]').value, age=$('[data-overview-age]').value;
  const visible=store.events.filter(e=>(!team || (e.team || 'Independent')===team) && (!age || e.age===age));
  if(!visible.length)overview.append(element('p','No matching independent evaluations.'));
  for(const item of visible){
    const card=button('',()=>{if(item.id!==selected && canLeave()){selected=item.id;mode='setup';tab='sessions';notice('');render();}});
    card.setAttribute('aria-current',String(item.id===selected));
    card.append(element('strong',item.name),element('small',(item.team?academyTeamName(item.team)+' · ':'')+item.age+' · '+item.players.length+' players'));overview.append(card);
  }
  const select = $('[data-event]');
  select.replaceChildren();
  if (!store.events.length) select.append(new Option('No test tryouts', ''));
  for (const item of store.events) select.append(new Option(item.name, item.id));
  select.value = selected;
  const item = event();
  $('[data-empty]').hidden = !!item;
  $('[data-detail]').hidden = !item;
  if (!item) return;
  $('[data-title]').textContent = item.name;
  $('[data-summary]').textContent = [item.age, item.season, item.level, 'Roster target: '+item.capacity].filter(Boolean).join(' · ');
  $('[data-stats]').replaceChildren(...Object.keys(labels).map(k => element('span', item[k].length+' '+labels[k].toLowerCase())));
  $('[data-setup]').hidden = mode !== 'setup';
  $('[data-evaluation]').hidden = mode !== 'evaluation';
  $('[data-results]').hidden = mode !== 'results';
  $('[data-selection]').hidden = mode !== 'selection';
  for (const node of document.querySelectorAll('[data-mode]')) node.setAttribute('aria-current', String(node.dataset.mode === mode));
  if (mode === 'evaluation') {
    if(item.players.some(p=>p.active!==false && !p.jerseyNumber)) {
      const root=$('[data-scoring]');root.replaceChildren(element('p','Assign jerseys to all players before entering scores.'),
        button('Open jersey setup',()=>{mode='setup';tab='jerseys';render();}));
    } else scoring.render();
  }
  if (mode === 'results') results.render();
  if (mode === 'selection') selection.render();
  for (const node of document.querySelectorAll('[data-tab]')) {
    node.setAttribute('aria-current', String(node.dataset.tab === tab));
  }
  if(tab==='jerseys') {
    $('[data-section-title]').textContent='Jerseys & player handout';
    $('[data-help]').textContent='Private jersey groups for this independent tryout.';
    $('[data-add]').hidden=true;
    renderJerseys($('[data-items]'),{event:item,config:independentJerseyConfig(item),
      save:async groups=>{
        if(syncState!=='saved')return 'Wait for the workspace to finish saving.';
        try {
          const next=copy(), target=next.events.find(e=>e.id===selected);
          assignIndependentJerseys(target,groups);
          return save(next,'Jersey assignments saved.')?'':'Could not save jersey assignments.';
        } catch(err){return err.message;}
      },
      balance:async()=>{
        if(syncState!=='saved' || !canLeave())return 'Wait for the current save to finish.';
        try {
          const next=copy(), target=next.events.find(e=>e.id===selected);
          const moved=balanceIndependentGoalies(target);
          return save(next,'Goalies balanced. '+moved+' jersey assignment(s) changed.')?'':'Could not save assignments.';
        } catch(err){return err.message;}
      },
      handout:async()=>{
        if(syncState!=='saved')return 'Wait for the workspace to finish saving.';
        const rows=item.players.filter(p=>p.active!==false && p.jerseyNumber);
        if(!rows.length)return 'Assign jersey numbers before printing.';
        const {data,error}=await labClient.rpc('kha_lab_jersey_handout',{p_event:item.id,p_players:rows.map(p=>p.id)});
        if(error)return 'Player names could not be retrieved. Import the player CSV first.';
        const names=new Map(data.map(r=>[r.id,r.name]));
        if(rows.some(p=>!names.has(p.id)))return 'Some player names are unavailable. Import those players from a CSV to print the handout.';
        const groups=item.jerseyGroups;
        const handout=(item.jerseyAssignments || []).filter(a=>names.has(a.playerId))
          .sort((a,b)=>a.group-b.group || a.number-b.number)
          .map(a=>({color:groups[a.group-1].color,number:a.number,name:names.get(a.playerId)}));
        printJerseyHandout(item.name+' · '+item.age,handout);return '';
      }});
    return;
  }
  if(tab==='criteria') {
    $('[data-section-title]').textContent='Scoring criteria';
    $('[data-help]').textContent='Customize this independent evaluation form.';
    $('[data-add]').hidden=true;
    renderCriteriaSettings($('[data-items]'),item,criteria=>{
      const next=copy(), target=next.events.find(e=>e.id===selected);
      target.scoringCriteria=criteria;applyCriteria(target);criteriaDirty=false;save(next,'Scoring criteria saved.');
    });
    return;
  }
  $('[data-add]').hidden=false;
  $('[data-section-title]').textContent = labels[tab];
  $('[data-help]').textContent = {
    sessions:'Schedule each test skate and assign evaluators.',
    players:'Import a CSV to assign private, automatic numbers. Names and numbers cannot be edited here.',
    evaluators:'Add test evaluators, then assign them to sessions.'
  }[tab];
  $('[data-add]').textContent = tab === 'players' ? 'Import player CSV' : 'Add '+singular[tab]+' +';
  const list = $('[data-items]');
  list.replaceChildren();
  const items = [...item[tab]];
  if (tab === 'sessions') items.sort((a,b) => (a.date+a.start).localeCompare(b.date+b.start));
  if (!items.length) list.append(element('p', 'No '+tab+' added yet.'));
  for (const row of items) {
    const line = element('article', undefined, 'lab-item');
    const info = element('div');
    info.append(element('strong', tab === 'players' ? playerLabel(row) : row.name));
    const details = tab === 'sessions'
      ? [row.date, row.start+'–'+row.end, row.activity, row.location, (row.evaluatorIds || []).length+' evaluators']
      : tab === 'players' ? [row.position, row.group && 'Group '+row.group] : [row.role];
    info.append(element('small', details.filter(Boolean).join(' · ')));
    const actions = element('div', undefined, 'lab-actions');
    if (tab !== 'players') actions.append(button('Edit', () => openForm(tab, row)));
    const rowEventId = selected, rowKind = tab;
    actions.append(button('Remove', async () => {
      if (!confirm('Remove this test '+singular[tab]+' and its associated scores, attendance or selection decisions?')) return;
      if (rowKind === 'players' && row.privateImport) {
        const {error} = await labClient.rpc('kha_lab_remove_player',{p_event:rowEventId,p_player:row.id});
        if (error) { notice('Could not remove the private player record. Please try again.'); return; }
      }
      const next = copy();
      const target = next.events.find(e => e.id === rowEventId);
      if (!target) return;
      removeItem(target, rowKind, row.id);
      pruneScoring(target, rowKind, row.id);
      pruneSelection(target, rowKind, row.id);
      save(next, 'Test '+singular[rowKind]+' removed.');
    }));
    line.append(info, actions);
    list.append(line);
  }
}
function field(name, label, value = '', type = 'text', options = null, required = true) {
  const wrapper = element('label', label);
  let input;
  if (options) {
    input = element('select');
    for (const option of options) input.append(new Option(option, option));
  } else {
    input = element('input');
    input.type = type;
    if (type === 'text') input.maxLength = 100;
  }
  input.name = name;
  input.required = required;
  input.value = value ?? '';
  wrapper.append(input);
  $('[data-fields]').append(wrapper);
  return input;
}
function openForm(kind, row = null) {
  editing = {kind, id:row?.id || null};
  const value = row || {};
  $('[data-form-title]').textContent = (row ? 'Edit ' : 'Add ')+(kind === 'event' ? 'test tryout' : singular[kind]);
  $('[data-fields]').replaceChildren();
  $('[data-form-error]').hidden = true;
  if (kind === 'event') {
    field('name','Tryout name',value.name);
    field('season','Season',value.season);
    const team=field('team','Team (optional)',value.team || 'Independent','text',['Independent',...Object.keys(academyTeams)]);
    for(const option of team.options)if(academyTeams[option.value])option.textContent=academyTeams[option.value];
    field('age','Age group',value.age || 'U13','text',ages);
    field('level','Level',value.level,'text',null,false);
    const capacity = field('capacity','Roster target',value.capacity || 18,'number');
    capacity.min = 1; capacity.max = 100;
  } else if (kind === 'sessions') {
    field('name','Session name',value.name);
    field('date','Date',value.date,'date');
    field('start','Start time',value.start,'time');
    field('end','End time',value.end,'time');
    field('activity','Activity',value.activity || 'Skills','text',['Skills','Small-area games','Scrimmage','Other']);
    field('location','Rink',value.location,'text',null,false);
    const group = element('fieldset');
    group.append(element('legend','Assigned evaluators'));
    for (const evaluator of event().evaluators) {
      const label = element('label', evaluator.name);
      const input = element('input');
      input.type = 'checkbox'; input.name = 'evaluatorIds'; input.value = evaluator.id;
      input.checked = (value.evaluatorIds || []).includes(evaluator.id);
      label.prepend(input); group.append(label);
    }
    if (!event().evaluators.length) group.append(element('p','Add evaluators first to assign them.'));
    $('[data-fields]').append(group);
  } else {
    field('name','Fictional evaluator name',value.name);
    field('role','Role',value.role || 'Independent evaluator','text',['Independent evaluator','Head coach','Assistant coach','Coordinator']);
  }
  dialog.showModal();
}
form.addEventListener('submit', e => {
  e.preventDefault();
  if (!editing) return;
  const {kind,id} = editing;
  const data = new FormData(form);
  const values = Object.fromEntries([...data].filter(([name]) => name !== 'evaluatorIds').map(([name,v]) => [name,String(v).trim()]));
  if (kind === 'event') { values.capacity = Number(values.capacity); if(values.team==='Independent')values.team=''; }
  if (kind === 'sessions') values.evaluatorIds = data.getAll('evaluatorIds');
  const error = validate(kind, values, event(), id);
  if (error) { $('[data-form-error]').textContent = error; $('[data-form-error]').hidden = false; return; }
  const next = copy();
  let nextSelected = selected;
  if (kind === 'event') {
    if (id) Object.assign(next.events.find(item => item.id === id), values);
    else { nextSelected = makeId(); next.events.push(newEvent(values,nextSelected)); }
  } else {
    const event = next.events.find(item => item.id === selected);
    const target = event[kind];
    if (id && kind === 'players') {
      const old = target.find(item => item.id === id);
      if ((old.position === 'Goalie') !== (values.position === 'Goalie') && (event.evaluations || []).some(r => r.playerId === id)) {
        if (!confirm('Changing between goalie and skater will remove this player’s incompatible test evaluations. Continue?')) return;
        event.evaluations = event.evaluations.filter(r => r.playerId !== id);
      }
    }
    if (id && kind === 'sessions') {
      const removed = (event.evaluations || []).filter(r => r.sessionId === id && !values.evaluatorIds.includes(r.evaluatorId));
      if (removed.length && !confirm('Removing assigned evaluators will also remove their scores for this session. Continue?')) return;
      event.evaluations = (event.evaluations || []).filter(r => r.sessionId !== id || values.evaluatorIds.includes(r.evaluatorId));
    }
    if (id) Object.assign(target.find(item => item.id === id), values);
    else target.push({id:makeId(), ...values});
  }
  const previous = selected;
  selected = nextSelected;
  if (save(next,'Test setup saved.')) { dialog.close(); editing = null; }
  else { selected = previous; $('[data-form-error]').textContent = 'Could not save. Check browser storage.'; $('[data-form-error]').hidden = false; }
});
$('[data-cancel]').addEventListener('click', () => dialog.close());
$('[data-new-event]').addEventListener('click', () => { if (canLeave()) openForm('event'); });
$('[data-edit-event]').addEventListener('click', () => { if (canLeave()) openForm('event', event()); });
$('[data-delete-event]').addEventListener('click', async () => {
  if (!canLeave()) return;
  if (!event() || !confirm('Delete this test tryout and all its test entries?')) return;
  const targetId = selected;
  if (event().hasPrivateImport || event().players.some(p=>p.privateImport)) {
    const {error} = await labClient.rpc('kha_lab_delete_imports',{p_event:targetId});
    if (error) { notice('Could not delete private player records. Please try again.'); return; }
  }
  const next = copy();
  next.events = next.events.filter(item => item.id !== targetId);
  const previous = selected;
  if (selected === targetId) selected = next.events[0]?.id || '';
  if (!save(next, 'Test tryout deleted.')) selected = previous;
});
$('[data-event]').addEventListener('change', e => {
  if (!canLeave()) { e.target.value = selected; return; }
  selected = e.target.value; notice(''); render();
});
for (const node of document.querySelectorAll('[data-mode]')) node.addEventListener('click', () => {
  if (node.dataset.mode === mode || !canLeave()) return;
  mode = node.dataset.mode; notice(''); render();
  if (mode === 'evaluation') $('[data-evaluation]').scrollIntoView({block:'start',behavior:'smooth'});
});
for (const node of document.querySelectorAll('[data-tab]')) node.addEventListener('click', () => {
  if(node.dataset.tab===tab || !canLeave())return;
  tab = node.dataset.tab; notice(''); render();
});
$('[data-items]').addEventListener('input',()=>{if(tab==='criteria')criteriaDirty=true;});
window.addEventListener('beforeunload',e=>{if(criteriaDirty){e.preventDefault();e.returnValue='';}});
$('[data-add]').addEventListener('click', () => {
  if (tab === 'players') { openImport(); return; }
  openForm(tab);
});

const importDialog = $('[data-import-dialog]'), importForm = $('[data-import-form]');
let importPlayers = null, importParsed = null, importBatch = '', importBusy = false;
function openImport() {
  importPlayers = null; importParsed = null; importBatch = ''; importForm.reset();
  $('[data-import-team-label]').hidden = true;
  $('[data-import-age-label]').hidden = true;
  $('[data-import-preview]').textContent = '';
  $('[data-import-error]').hidden = true;
  $('[data-import-submit]').disabled = true;
  importDialog.showModal();
}
function previewImport() {
  if (!importParsed) return;
  const team = $('[data-import-team]').value, age = $('[data-import-age]').value;
  const entries = importParsed.entries.filter(e=>(!team || e.team===team) && (!age || e.age===age));
  importPlayers = entries.map(e=>e.player);
  importBatch = makeId();
  const goalies = entries.filter(e=>e.player.position==='Goalie').length;
  const missing = entries.filter(e=>e.unspecified).length;
  const warnings = [];
  if (age && age !== event()?.age) warnings.push('CSV age '+age+' differs from this tryout ('+event()?.age+').');
  if (missing) warnings.push(missing+' blank position(s) will be treated as Skater.');
  if (goalies>0 && goalies<3) warnings.push('A small goalie group may make identities easier to infer.');
  if (entries.length<3) warnings.push('Select at least 3 players.');
  $('[data-import-preview]').textContent = entries.length+' players · '+(entries.length-goalies)+' skaters · '+goalies+' goalies. '+warnings.join(' ');
  $('[data-import-submit]').disabled = entries.length<3;
}
function sourceOptions(selector, values, preferred) {
  const select = $(selector);
  select.replaceChildren(...(values.length ? values : ['']).map(v=>new Option(v || 'Not specified',v)));
  if (values.includes(preferred)) select.value=preferred;
}
$('[data-import-team]').addEventListener('change',previewImport);
$('[data-import-age]').addEventListener('change',previewImport);
$('[data-import-file]').addEventListener('change', async e => {
  importPlayers = null; importParsed = null; importBatch = ''; $('[data-import-submit]').disabled = true;
  const file = e.target.files[0], error = $('[data-import-error]');
  error.hidden = true; $('[data-import-preview]').textContent = '';
  if (!file) return;
  try {
    if (file.size > 1024*1024) throw new Error('Choose a CSV smaller than 1 MB.');
    const parsed = parseRosterCsv(await file.text());
    if (e.target.files[0] !== file) return;
    importParsed = parsed;
    sourceOptions('[data-import-team]',parsed.teams,'');
    sourceOptions('[data-import-age]',parsed.ages,event()?.age);
    $('[data-import-team-label]').hidden = parsed.teams.length<2;
    $('[data-import-age-label]').hidden = parsed.ages.length<2;
    previewImport();
  } catch (err) { error.textContent = err.message; error.hidden = false; }
});
$('[data-import-cancel]').addEventListener('click', () => { if (!importBusy) importDialog.close(); });
importDialog.addEventListener('cancel', e => { if (importBusy) e.preventDefault(); });
importDialog.addEventListener('close', () => { importPlayers = null; importParsed = null; importBatch = ''; importForm.reset(); });
importForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!importPlayers || importBusy || !event()) return;
  const sourceAge = $('[data-import-age]').value;
  const goalieCount = importPlayers.filter(p=>p.position==='Goalie').length;
  const skaterCount = importPlayers.length-goalieCount;
  const warnings = [];
  if (sourceAge && sourceAge !== event().age) warnings.push('CSV age '+sourceAge+' differs from the '+event().age+' test tryout.');
  if ((goalieCount>0 && goalieCount<3) || (skaterCount>0 && skaterCount<3))
    warnings.push('Small position groups may make identities easier to infer.');
  if (warnings.length && !confirm(warnings.join('\n')+'\nContinue importing?')) return;
  const targetId = selected;
  importBusy = true;
  $('[data-import-submit]').disabled = true;
  $('[data-import-file]').disabled = true;
  const errorBox = $('[data-import-error]'); errorBox.hidden = true;
  try {
    const {data,error} = await labClient.rpc('kha_lab_import_players',{p_event:targetId,p_batch:importBatch,p_players:importPlayers});
    if (error || !Array.isArray(data)) throw new Error('Import could not be completed. Check your access and try again.');
    const next = copy(), target = next.events.find(item=>item.id===targetId);
    if (!target) throw new Error('This test tryout is no longer available.');
    target.hasPrivateImport = true;
    const existing = new Set(target.players.map(p=>p.id));
    for (const row of data) if (!existing.has(row.id)) target.players.push({id:row.id,number:row.number,position:row.position,privateImport:true});
    if(target.jerseyGroups) {
      try { assignIndependentJerseys(target,target.jerseyGroups); }
      catch { /* Existing assignments remain; add capacity in jersey setup. */ }
    }
    if (!save(next,'Players imported. Check jersey setup for assignments.')) throw new Error('Browser save failed. Retry this same import after checking storage.');
    importDialog.close();
  } catch (err) { errorBox.textContent = err.message; errorBox.hidden = false; }
  finally { importBusy = false; $('[data-import-file]').disabled = false; $('[data-import-submit]').disabled = !importPlayers; }
});

for(const [slug,name] of Object.entries(academyTeams))$('[data-overview-team]').append(new Option(name,slug));
for(const age of ages)$('[data-overview-age]').append(new Option(age,age));
for(const selector of ['[data-overview-team]','[data-overview-age]'])$(selector).addEventListener('change',()=>render());

async function initialize() {
  const client = labClient = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  if (!session) { location.replace('parent-account.html'); return; }
  const {data:role,error:roleError} = await client.rpc('kha_practice_access');
  if (roleError || role?.is_admin !== true) {
    $('[data-access]').textContent = 'Administrator access is required for this test workspace.';
    return;
  }
  key = 'kha-tryout-lab-v1:'+session.user.id;
  actor = session.user.email || session.user.id;
  workspaceSync=createWorkspaceSync(client,key,syncStatus,value=>{
    store=value; selected=store.events[0]?.id || ''; render();
  });
  const saved = await workspaceSync.open();
  if (saved !== null) {
    store = saved;
    if (store.version !== 1 || !Array.isArray(store.events)) throw new Error('Invalid saved workspace');
    let changed = false;
    const retained=store.events.filter(item=>!isUntouchedExample(item));
    const removedExamples=store.events.length-retained.length;
    if(removedExamples) { store.events=retained; changed=true; }
    for (const item of store.events) {
      const used = new Set(item.players.map(p=>p.number));
      for (const player of item.players) if ('name' in player) {
        player.number = randomTestNumber(used);
        player.position = player.position === 'Goalie' ? 'Goalie' : 'Skater';
        delete player.name;
        changed = true;
      }
    }
    if (changed) workspaceSync.save(store);
    if(removedExamples) notice('Built-in example tryouts removed.');
  }
  void workspaceSync.start();
  selected = store.events[0]?.id || '';
  render();
  $('[data-access]').hidden = true;
  $('[data-workspace]').hidden = false;
}
initialize().catch(() => { $('[data-access]').textContent = 'Could not verify access or read saved test data. Please reload.'; });
