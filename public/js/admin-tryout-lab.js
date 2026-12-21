import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ages, positions, blankStore, newEvent, validate, removeItem, exampleEvent } from './tryout-lab-model.mjs';
import {pruneScoring, criteriaFor, setAttendance, upsertEvaluation} from './tryout-scoring-model.mjs';
import {createScoring} from './tryout-scoring-ui.mjs';
import {createResults} from './tryout-results-ui.mjs';
import {createSelectionBoard} from './tryout-selection-ui.mjs';
import {pruneSelection} from './tryout-selection-model.mjs';

const $ = selector => document.querySelector(selector);
const makeId = () => crypto.randomUUID();
const labels = {sessions:'Sessions', players:'Players', evaluators:'Evaluators'};
const singular = {sessions:'session', players:'player', evaluators:'evaluator'};
let store = blankStore(), key = '', selected = '', tab = 'sessions', editing = null, mode = 'setup', actor = '';
const event = () => store.events.find(item => item.id === selected);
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
}, () => actor);
const canLeave = () => scoring.canLeave() && results.canLeave() && selection.canLeave();
function notice(message) {
  $('[data-notice]').textContent = message;
  $('[data-notice]').hidden = !message;
}
function save(next, message) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    store = next;
    render();
    notice(message);
    return true;
  } catch {
    notice('Could not save in this browser. Check storage settings and try again.');
    return false;
  }
}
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
  if (mode === 'evaluation') scoring.render();
  if (mode === 'results') results.render();
  if (mode === 'selection') selection.render();
  for (const node of document.querySelectorAll('[data-tab]')) {
    node.setAttribute('aria-current', String(node.dataset.tab === tab));
  }
  $('[data-section-title]').textContent = labels[tab];
  $('[data-help]').textContent = {
    sessions:'Schedule each test skate and assign evaluators.',
    players:'Use fictional players and unique tryout numbers.',
    evaluators:'Add test evaluators, then assign them to sessions.'
  }[tab];
  $('[data-add]').textContent = 'Add '+singular[tab]+' +';
  const list = $('[data-items]');
  list.replaceChildren();
  const items = [...item[tab]];
  if (tab === 'sessions') items.sort((a,b) => (a.date+a.start).localeCompare(b.date+b.start));
  if (!items.length) list.append(element('p', 'No '+tab+' added yet.'));
  for (const row of items) {
    const line = element('article', undefined, 'lab-item');
    const info = element('div');
    info.append(element('strong', (tab === 'players' ? '#'+row.number+' · ' : '')+row.name));
    const details = tab === 'sessions'
      ? [row.date, row.start+'–'+row.end, row.activity, row.location, (row.evaluatorIds || []).length+' evaluators']
      : tab === 'players' ? [row.position, row.group && 'Group '+row.group] : [row.role];
    info.append(element('small', details.filter(Boolean).join(' · ')));
    const actions = element('div', undefined, 'lab-actions');
    actions.append(button('Edit', () => openForm(tab, row)), button('Remove', () => {
      if (!confirm('Remove this test '+singular[tab]+' and its associated scores, attendance or selection decisions?')) return;
      const next = copy();
      const target = next.events.find(e => e.id === selected);
      removeItem(target, tab, row.id);
      pruneScoring(target, tab, row.id);
      pruneSelection(target, tab, row.id);
      save(next, 'Test '+singular[tab]+' removed.');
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
  } else if (kind === 'players') {
    field('name','Fictional player name',value.name);
    field('number','Tryout number',value.number);
    field('position','Position',value.position || 'Skater','text',positions);
    field('group','Group',value.group,'text',null,false);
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
  if (kind === 'event') values.capacity = Number(values.capacity);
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
$('[data-delete-event]').addEventListener('click', () => {
  if (!canLeave()) return;
  if (!event() || !confirm('Delete this test tryout and all its test entries?')) return;
  const next = copy();
  next.events = next.events.filter(item => item.id !== selected);
  const previous = selected;
  selected = next.events[0]?.id || '';
  if (!save(next, 'Test tryout deleted.')) selected = previous;
});
$('[data-sample]').addEventListener('click', () => {
  if (!canLeave()) return;
  const next = copy(), sample = exampleEvent(makeId);
  next.events.push(sample);
  const previous = selected;
  selected = sample.id;
  if (!save(next, 'Fictional example loaded.')) selected = previous;
});
$('[data-scored-sample]').addEventListener('click', () => {
  if (!canLeave()) return;
  const next = copy(), sample = exampleEvent(makeId);
  sample.name += ' · scored example';
  const second = {id:makeId(), name:'Jordan Example', role:'Independent evaluator'};
  sample.evaluators.push(second);
  for (const session of sample.sessions) {
    session.evaluatorIds.push(second.id);
    sample.players.forEach((player,index) => {
      setAttendance(sample,session.id,player.id,'Present');
      sample.evaluators.forEach((evaluator,i) => {
        if (index === 1 && session === sample.sessions[1] && i === 1) return;
        const value = Math.min(10, 6 + index + (session === sample.sessions[1] ? 1 : 0) + (index === 0 ? i*2 : i));
        upsertEvaluation(sample,{sessionId:session.id,playerId:player.id,evaluatorId:evaluator.id,
          status:'Submitted',scores:Object.fromEntries(criteriaFor(player).map(([key])=>[key,value])),
          notes:'Fictional example evaluation.',updatedAt:new Date().toISOString()});
      });
    });
  }
  next.events.push(sample);
  const previous = selected;
  selected = sample.id;
  if (save(next,'Scored fictional example loaded.')) { mode = 'results'; render(); }
  else selected = previous;
});
$('[data-event]').addEventListener('change', e => {
  if (!canLeave()) { e.target.value = selected; return; }
  selected = e.target.value; notice(''); render();
});
for (const node of document.querySelectorAll('[data-mode]')) node.addEventListener('click', () => {
  if (node.dataset.mode === mode || !canLeave()) return;
  mode = node.dataset.mode; notice(''); render();
});
for (const node of document.querySelectorAll('[data-tab]')) node.addEventListener('click', () => { tab = node.dataset.tab; notice(''); render(); });
$('[data-add]').addEventListener('click', () => openForm(tab));

async function initialize() {
  const client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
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
  const saved = localStorage.getItem(key);
  if (saved !== null) {
    store = JSON.parse(saved);
    if (store.version !== 1 || !Array.isArray(store.events)) throw new Error('Invalid saved workspace');
  }
  selected = store.events[0]?.id || '';
  render();
  $('[data-access]').hidden = true;
  $('[data-workspace]').hidden = false;
}
initialize().catch(() => { $('[data-access]').textContent = 'Could not verify access or read saved test data. Please reload.'; });
