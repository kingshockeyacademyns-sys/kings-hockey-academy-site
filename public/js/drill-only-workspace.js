import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mountRink, rinkSvg, rinkLayouts, composeRink, printRinkZones, flexibleSourceBounds } from './practice-rink.js?v=44';
import { arrangeStationSheets, stationCandidates, STATIONS_PER_RINK, orientPlacement } from './practice-layout.js?v=5';
import { openBlankSheets } from './blank-practice-sheets.js?v=1';
import { stationTiming, stationRounds, stationDuration, practiceTimeline } from './practice-timing.js?v=1';
import { paginatePracticePrint } from './practice-print-pages.js?v=2';

const kind = document.body.dataset.practiceTool;
const root = document.querySelector('[data-practice-workspace]');
const access = document.querySelector('[data-practice-access]');
const isDrill = kind === 'drill';
const title = isDrill ? 'Drill Maker' : 'Practice Planner';
const plural = isDrill ? 'drills' : 'practice plans';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = v => structuredClone(v);
const ages = ['All ages','U9','U11','U13','U15','U18'];
function drillAges(content={}) {
  content ||= {};
  const values=Array.isArray(content.age_groups)&&content.age_groups.length
    ? content.age_groups : String(content.age||'All ages').split(',').map(v=>v.trim());
  if(values.includes('All ages')) return ['All ages'];
  const selected=ages.slice(1).filter(age=>values.includes(age));
  return selected.length?selected:['All ages'];
}
const drillAgeLabel = content => drillAges(content).join(', ');
function ageChoices(content) {
  const selected=drillAges(content);
  return '<fieldset class="practice-age-choices"><legend>Age groups</legend><small>Select all that apply.</small><div>'+
    ages.map(age=>'<label><input type="checkbox" name="drill_ages" value="'+esc(age)+'" '+(selected.includes(age)?'checked':'')+'> '+esc(age)+'</label>').join('')+'</div></fieldset>';
}
const teams = ['Academy / unassigned','Nova Scotia Kings','Nova Scotia Vipers','Quebec Predators','Montreal Sentinels'];
const skills = ['General','Warm-up','Skating','Puck control','Passing','Shooting','Defence','Goalie','Small area games','Conditioning'];
function drillSkills(content={}) {
  content ||= {};
  const values=Array.isArray(content.skill_focuses)&&content.skill_focuses.length
    ? content.skill_focuses : String(content.skill||'General').split(',').map(v=>v.trim());
  const selected=skills.filter(s=>values.includes(s));
  return selected.length?selected:['General'];
}
const drillSkillLabel = content => drillSkills(content).join(', ');
// Existing plans use their saved skill focus to infer a section.
const phaseFor = slot => ['warmup','training'].includes(slot?.phase) ? slot.phase :
  String(slot?.skill||'').split(',').some(s=>s.trim().toLowerCase()==='warm-up') ? 'warmup' : 'training';
const phaseLabel = phase => phase==='warmup'?'On-ice warm-up':'Training drills';
const orderPhases = slots => [...slots.filter(s=>phaseFor(s)==='warmup'),...slots.filter(s=>phaseFor(s)==='training')];
let pickPhase='training';

function skillChoices(content) {
  const selected=drillSkills(content);
  return '<div class="practice-skill-select"><span>Skill focus</span><details><summary><b data-skill-label>'+esc(selected.join(', '))+'</b></summary>'+
    '<div class="practice-skill-options">'+skills.map(s=>'<label><input type="checkbox" name="drill_skills" value="'+esc(s)+'" '+(selected.includes(s)?'checked':'')+'> '+esc(s)+'</label>').join('')+'</div></details></div>';
}
function stationSurface(layout,slot) {
  const [label,x,y,w,h,surface]=rinkLayouts[layout][slot];
  return surface||(h===250?'quarter':'half');
}
function stationCompatible(diagram,layout,slot) {
  if(!diagram)return false;
  const surface=stationSurface(layout,slot);
  return surface==='zoneHalf'?['zoneHalf','quarter'].includes(diagram.surface):
    surface==='centerHalf'?diagram.surface==='centerHalf':diagram.surface===surface;
}
function stationSheetPlacements(placements,slots,version) {
  const valid=placements.filter(p=>slots.some(s=>s.planKey===p.key&&s.diagram));
  if(version!==3)return arrangeStationSheets(valid.map(p=>slots.find(s=>s.planKey===p.key)),flexibleSourceBounds);
  const counts=new Map();
  for(const p of valid) counts.set(p.sheet??0,(counts.get(p.sheet??0)||0)+1);
  if([...counts.values()].some(n=>n>STATIONS_PER_RINK)) {
    const items=valid.map(p=>slots.find(s=>s.planKey===p.key));
    return arrangeStationSheets(items,flexibleSourceBounds);
  }
  return valid.map(p=>({...p,sheet:p.sheet??0}));
}
function planStationGroup(group,slots) {
  if(!group)return null;
  const sheetGroups=new Map();
  if(group.layout==='auto') {
    for(const p of stationSheetPlacements(group.placements||[],slots,group.layoutVersion)) {
      if(!sheetGroups.has(p.sheet))sheetGroups.set(p.sheet,[]);
      sheetGroups.get(p.sheet).push(p);
    }
  }
  const groups=group.layout==='auto'?[...sheetGroups.entries()].sort((a,b)=>a[0]-b[0]).map(([,placements])=>({...group,placements})):[group];
  let number=0;
  const pages=groups.map(g=>singleStationGroup(g,slots)).filter(Boolean).map(page=>{
    for(const member of page.members)member.number=++number;
    // The diagram's labels follow the same slot order as its members.
    const labels=page.diagram.shapes.filter(s=>s.type==='slotLabel');
    labels.forEach((label,i)=>{label.text=String(page.members[i]?.number||i+1);});
    return page;
  });
  if(!pages.length)return null;
  const members=pages.flatMap(p=>p.members),timing=stationTiming(group);
  const rounds=stationRounds(group);
  return {...pages[0],title:group.title||'Station block',pages,members,timing,rounds,minutes:stationDuration(members,timing,rounds)};
}
function singleStationGroup(group,slots) {
  if(group.layout==='auto') {
    const members=(group.placements||[]).flatMap((p,slot)=>{
      const item=slots.find(s=>s.planKey===p.key),r=p.rect;
      if(!item?.diagram||!r||![r.x,r.y,r.width,r.height].every(Number.isFinite)||
        r.x<0||r.y<0||r.width<=0||r.height<=0||r.x+r.width>1000||r.y+r.height>500)return [];
      return [{slot,item,rect:r,flipX:!!p.flipX,flipY:!!p.flipY}];
    });
    if(!members.length)return null;
    // Keep slot indices aligned even if a timeline entry has been removed.
    const layout=members.map(m=>['Station',m.rect.x,m.rect.y,m.rect.width,m.rect.height]);
    const diagram=composeRink(layout,members.map((m,slot)=>({slot,diagram:m.item.diagram,flipX:m.flipX,flipY:m.flipY})));
    const numbered=key=>members.map((m,i)=>m.item[key]?'Drill '+(i+1)+': '+m.item.title+'\n'+m.item[key]:'').filter(Boolean).join('\n\n');
    return {title:group.title||'Station block',diagram,minutes:members.reduce((n,m)=>n+Number(m.item.minutes||0),0),
      setup:numbered('setup'),description:numbered('description'),notes:numbered('notes'),members};
  }
  if(!rinkLayouts[group.layout])return null;
  const members=(group.assignments||[]).flatMap((a,slot)=>{
    if(!a?.key||slot>=rinkLayouts[group.layout].length)return [];
    const item=slots.find(s=>s.planKey===a?.key);
    return item&&stationCompatible(item.diagram,group.layout,slot)?[{slot,item,flipX:!!a.flipX,flipY:!!a.flipY}]:[];
  });
  if(!members.length)return null;
  const diagram=composeRink(group.layout,members.map(m=>({slot:m.slot,diagram:m.item.diagram,flipX:m.flipX,flipY:m.flipY})));
  const numbered=key=>members.map((m,i)=>m.item[key]?'Drill '+(i+1)+': '+m.item.title+'\n'+m.item[key]:'').filter(Boolean).join('\n\n');
  return {title:group.title||'Station group',diagram,minutes:members.reduce((n,m)=>n+Number(m.item.minutes||0),0),
    setup:numbered('setup'),description:numbered('description'),notes:numbered('notes'),members};
}
const options = (values, selected) => values.map(v=>'<option'+(v===selected?' selected':'')+'>'+esc(v)+'</option>').join('');
const field = (label,name,value,attrs='') => '<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
const select = (label,name,values,value) => '<label>'+label+'<select name="'+name+'">'+options(values,value)+'</select></label>';
const area = (label,name,value,limit=5000) => '<label>'+label+'<textarea name="'+name+'" rows="3" maxlength="'+limit+'" '+(name==='setup'?'placeholder="Describe player positions, equipment and starting positions."':'')+'>'+esc(value)+'</textarea></label>';
const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const p = t=>parts.find(x=>x.type===t).value;
  return p('year')+'-'+p('month')+'-'+p('day');
};
let client, items=[], drills=[], draft=null, editing=null, rink=null, dirty=false, saving=false;
let practiceAccess={is_admin:false,is_head_coach:false};
let filter='', archiveView=false, skillFilter='All skills', ageFilter='All ages';
let libraryAge='All ages', libraryType='All types';
let templatesOnly=false;
let pickedDrills=new Set();
function drillPickerMarkup() {
  return '<dialog class="practice-picker" data-picker aria-label="Choose drills">'+
    '<div class="picker-heading"><div><p class="dashboard-kicker">Drill library</p><h2>Choose drills</h2></div><button type="button" data-picker-close>Close</button></div>'+
    '<div class="picker-filters"><label>Search<input type="search" data-drill-search placeholder="Name, skill or keyword"></label>'+
    '<div class="practice-field-grid">'+select('Skill','pickSkill',['All skills',...skills],skillFilter)+select('Age group','pickAge',['All ages',...ages.slice(1)],ageFilter)+'</div>'+
    '<div class="picker-filter-actions"><label class="practice-template-check"><input type="checkbox" data-pick-templates> Templates only</label><button type="button" data-clear-filters>Clear filters</button></div></div>'+
    '<div class="picker-results-heading"><span data-result-count role="status"></span><button type="button" data-select-shown>Select shown</button></div>'+
    '<div class="picker-results" data-drill-results></div>'+
    '<div class="picker-footer"><div><strong data-pick-count aria-live="polite">0 selected</strong><button type="button" data-clear-picked>Clear selection</button></div>'+
    '<button type="button" class="dashboard-refresh" data-add-picked>Add selected drills</button></div>'+
    '<div class="picker-links"><a href="admin-drill-maker.html" target="_blank" rel="noopener">Open Drill Maker ↗</a><button type="button" data-refresh-drills>Refresh drills</button></div></dialog>';
}
const message = (text,error=false) => {
  const box=root.querySelector('[data-message]');
  if(!box) return;
  box.textContent=text;box.classList.toggle('is-error',error);box.hidden=!text;
};
const fresh = () => isDrill
  ? {title:'',age:'All ages',age_groups:['All ages'],skill:'General',minutes:10,setup:'',description:'',diagram:{surface:'full',shapes:[]}}
  : {title:'',team:teams[0],age:'All ages',date:today(),minutes:60,notes:'',slots:[]};
async function list(type) {
  const {data,error}=await client.rpc('kha_list_practice_items',{p_kind:type});
  if(error) throw error;
  return Array.isArray(data)?data:[];
}
async function refresh() {
  items=await list(kind);
  drills=isDrill?items:await list('drill');
}
function shell() {
  root.innerHTML='<section class="dashboard-banner"><div><p class="dashboard-kicker">Kings Hockey Academy · Private tools</p><h1>'+(isDrill?'Drill <em>Maker.</em>':'Practice <em>Planner.</em>')+'</h1><p>'+(isDrill?'Draw, save and reuse Kings hockey drills.':'Build a timed practice using your saved Kings drills.')+'</p></div><div class="practice-actions"><button type="button" data-blank-sheets>Blank sheets · PDF</button><button type="button" class="dashboard-refresh" data-new>New '+(isDrill?'drill':'practice')+' +</button></div></section>'+
    (practiceAccess.is_admin?'<nav class="practice-tabs" aria-label="Practice tools"><a href="admin-practice-planner.html" '+(!isDrill?'aria-current="page"':'')+'>Practice Planner</a><a href="admin-drill-maker.html" '+(isDrill?'aria-current="page"':'')+'>Drill Maker</a></nav>':'')+
    '<p class="practice-message" data-message role="status" hidden></p><section class="practice-editor" data-editor hidden></section>'+
    '<section class="practice-library '+(isDrill?'is-drill-library':'')+'"><div class="practice-heading"><div><p class="dashboard-kicker">Library</p><h2>Saved '+plural+'</h2></div></div>'+
    '<div class="practice-filters '+(isDrill?'practice-drill-filters':'')+'"><label>Search<input type="search" data-search placeholder="Search by name"></label>'+
    (isDrill?select('Age group','libraryAge',['All ages',...ages.slice(1)],libraryAge)+select('Drill type','libraryType',['All types',...skills],libraryType):'')+
    '<label>Show<select data-archive-view><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option>'+
    (practiceAccess.is_admin&&practiceAccess.delete_version>=2?'<option value="deleted">Deleted</option>':'')+'</select></label></div>'+
    (isDrill?'<div class="drill-filter-tools"><label class="practice-template-check"><input type="checkbox" data-templates> Templates only</label><button type="button" data-reset-library-filters>Clear filters</button><small data-library-count role="status"></small></div>':'')+'<div data-library></div></section>';
  root.querySelector('[data-new]').onclick=()=>openEditor();
  root.querySelector('[data-blank-sheets]').onclick=openBlankSheets;
  root.querySelector('[data-search]').oninput=e=>{filter=e.target.value.toLowerCase();renderLibrary();};
  root.querySelector('[data-archive-view]').onchange=e=>{archiveView=e.target.value;renderLibrary();};
  root.querySelector('[data-templates]')?.addEventListener('change',e=>{templatesOnly=e.target.checked;renderLibrary();});
  root.querySelector('[name=libraryAge]')?.addEventListener('change',e=>{libraryAge=e.target.value;renderLibrary();});
  root.querySelector('[name=libraryType]')?.addEventListener('change',e=>{libraryType=e.target.value;renderLibrary();});
  root.querySelector('[data-reset-library-filters]')?.addEventListener('click',()=>{
    filter='';libraryAge='All ages';libraryType='All types';archiveView='active';templatesOnly=false;
    root.querySelector('[data-search]').value='';root.querySelector('[name=libraryAge]').value=libraryAge;
    root.querySelector('[name=libraryType]').value=libraryType;root.querySelector('[data-archive-view]').value=archiveView;
    root.querySelector('[data-templates]').checked=false;renderLibrary();
  });
  root.querySelector('[data-library]').onclick=async e=>{
    const menu=e.target.closest('details.practice-row-menu');
    root.querySelectorAll('.practice-row-menu[open]').forEach(m=>{if(m!==menu||e.target.closest('button'))m.open=false;});
    const b=e.target.closest('button[data-open],button[data-archive],button[data-print],button[data-duplicate],button[data-delete],button[data-restore-deleted],button[data-purge]');
    if(!b) return;
    const item=items.find(i=>i.id===(b.dataset.open||b.dataset.archive||b.dataset.print||b.dataset.duplicate||b.dataset.delete||b.dataset.restoreDeleted||b.dataset.purge));
    if(!item) return;
    if(b.dataset.open) openEditor(item);
    else if(b.dataset.duplicate) openEditor(item,true);
    else if(b.dataset.print) printItem(item.title,item.content,kind);
    else if(b.dataset.purge) await purgeItem(item);
    else if(b.dataset.delete) await deleteItem(item);
    else if(b.dataset.restoreDeleted) await restoreDeletedItem(item);
    else await archive(item);
  };
  document.addEventListener('click',e=>{
    if(!e.target.closest('.practice-row-menu')) root.querySelectorAll('.practice-row-menu[open]').forEach(m=>m.open=false);
  });
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape') {const menu=e.target.closest('.practice-row-menu[open]');if(menu){menu.open=false;menu.querySelector('summary').focus();}}
  });
  renderLibrary();
}
function renderLibrary() {
  const host=root.querySelector('[data-library]');
  const rows=items.filter(i=>(!templatesOnly||i.content?.template)&&
    (archiveView==='deleted'?!!i.deleted_at:archiveView==='all'?true:!i.deleted_at&&(archiveView==='archived'?i.archived:!i.archived)) &&
    (!isDrill||((libraryAge==='All ages'||drillAges(i.content).some(a=>a==='All ages'||a===libraryAge))&&
      (libraryType==='All types'||drillSkills(i.content).includes(libraryType)))) &&
    [i.title,isDrill?drillAgeLabel(i.content):i.content?.age,isDrill?drillSkillLabel(i.content):i.content?.skill,i.content?.team,
      practiceAccess.is_admin&&isDrill?i.creator_name:''].some(v=>String(v||'').toLowerCase().includes(filter)));
  const count=root.querySelector('[data-library-count]');if(count)count.textContent=rows.length+' '+(rows.length===1?'drill':'drills')+' shown';
  host.innerHTML=rows.length?rows.map(i=>{
    const c=i.content||{};
    const subtitle=isDrill?[drillAgeLabel(c),drillSkillLabel(c),c.minutes?c.minutes+' min':'',
      practiceAccess.is_admin&&i.creator_name?'Created by '+i.creator_name:'']: [c.team,c.age,c.date,c.minutes?c.minutes+' min':''];
    if(i.deleted_at&&practiceAccess.is_admin) return '<article class="practice-library-card practice-drill-row"><div class="drill-row-info"><h3>'+esc(i.title)+'</h3><small>'+esc(subtitle.filter(Boolean).join(' · '))+' · Deleted</small></div>'+
      '<div class="drill-row-actions"><button type="button" data-restore-deleted="'+esc(i.id)+'">Restore</button><button type="button" data-print="'+esc(i.id)+'">Print</button>'+(practiceAccess.delete_version>=3?'<button type="button" class="practice-delete" data-purge="'+esc(i.id)+'">Delete permanently</button>':'')+'</div></article>';
    if(i.can_edit===false) return '<article class="practice-library-card practice-drill-row"><div class="drill-row-info"><h3>'+esc(i.title)+'</h3><small>'+esc(subtitle.filter(Boolean).join(' · '))+' · Shared drill</small></div>'+
      '<div class="drill-row-actions"><button type="button" data-duplicate="'+esc(i.id)+'">Use as copy</button><button type="button" data-print="'+esc(i.id)+'">Print</button></div></article>';
    if(isDrill) return '<article class="practice-library-card practice-drill-row"><div class="drill-row-info"><h3>'+esc(i.title)+'</h3><small>'+esc(subtitle.filter(Boolean).join(' · '))+(c.template?' · Template':'')+(i.archived?' · Archived':'')+'</small></div>'+
      '<div class="drill-row-actions"><button type="button" data-open="'+esc(i.id)+'">Open</button><details class="practice-row-menu"><summary aria-label="More actions for '+esc(i.title)+'">•••</summary><div>'+
      '<button type="button" data-duplicate="'+esc(i.id)+'">Duplicate</button><button type="button" data-print="'+esc(i.id)+'">Print</button><button type="button" data-archive="'+esc(i.id)+'">'+(i.archived?'Restore':'Archive')+'</button><button type="button" class="practice-delete" data-delete="'+esc(i.id)+'">Delete</button></div></details></div></article>';
    return '<article class="practice-library-card"><div><small>'+esc(subtitle.filter(Boolean).join(' · '))+(c.template?' · Template':'')+(i.archived?' · Archived':'')+'</small><h3>'+esc(i.title)+'</h3></div>'+
      '<div class="practice-actions"><button type="button" data-open="'+esc(i.id)+'">Open</button><button type="button" data-duplicate="'+esc(i.id)+'">Duplicate</button><button type="button" data-print="'+esc(i.id)+'">Print</button><button type="button" data-archive="'+esc(i.id)+'">'+(i.archived?'Restore':'Archive')+'</button><button type="button" class="practice-delete" data-delete="'+esc(i.id)+'">Delete</button></div></article>';
  }).join(''):'<p class="practice-empty">No '+plural+' to show.</p>';
}
async function archive(item) {
  if(saving) return;
  saving=true;
  try {
    const {error}=await client.rpc('kha_save_practice_item',{p_id:item.id,p_kind:kind,p_title:item.title,p_content:item.content,p_archived:!item.archived,p_previous_updated_at:item.updated_at});
    if(error) throw error;
    await refresh();renderLibrary();message(item.archived?'Restored.':'Archived.');
  } catch {message('Could not update this item. Refresh the page and try again.',true);}
  finally {saving=false;}
}
async function deleteItem(item) {
  if(saving) return;
  if(!(practiceAccess.delete_version>=3)) {
    message('Deletion is waiting for the database update. Please try again later.',true);return;
  }
  const isOpen=editing?.id===item.id;
  const confirmation='Delete "'+item.title+'"?'+(isOpen&&dirty?' Unsaved edits will be lost.':'');
  if(!window.confirm(confirmation)) return;
  saving=true;
  try {
    const {error}=await client.rpc('kha_delete_practice_item',{
      p_id:item.id,p_kind:kind,p_previous_updated_at:item.updated_at
    });
    if(error) throw error;
    items=items.filter(i=>i.id!==item.id);
    if(isDrill)drills=items;
    if(isOpen) {
      root.querySelector('[data-editor]').hidden=true;
      draft=null;editing=null;dirty=false;rink=null;
    }
    if(practiceAccess.is_admin) {
      try { await refresh(); } catch { message('Deleted. Reload to see the Deleted list.');return; }
    }
    renderLibrary();message('Deleted.');
  } catch(e) {
    message(e?.code==='40001'?'This item changed or was already deleted. Reload the page.':
      e?.code==='PGRST202'?'Deletion is waiting for the Supabase database update.':
      'Could not delete this item. Reload and try again.',true);
  } finally {saving=false;}
}
async function purgeItem(item) {
  if(saving||!practiceAccess.is_admin||!(practiceAccess.delete_version>=3)||!item.deleted_at)return;
  if(!window.confirm('Permanently delete "'+item.title+'"? This cannot be undone. Existing plans keep their saved copies.'))return;
  saving=true;
  try {
    const {error}=await client.rpc('kha_purge_practice_item',{
      p_id:item.id,p_kind:kind,p_previous_updated_at:item.updated_at
    });
    if(error)throw error;
    await refresh();renderLibrary();message('Deleted permanently.');
  } catch {message('Could not permanently delete this item. Reload and try again.',true);}
  finally {saving=false;}
}
async function restoreDeletedItem(item) {
  if(saving||!practiceAccess.is_admin)return;
  saving=true;
  try {
    const {error}=await client.rpc('kha_restore_practice_item',{
      p_id:item.id,p_kind:kind,p_previous_updated_at:item.updated_at
    });
    if(error)throw error;
    await refresh();renderLibrary();message('Restored.');
  } catch {message('Could not restore this item. Reload and try again.',true);}
  finally {saving=false;}
}
function openEditor(item=null,duplicate=false) {
  if(dirty && !window.confirm('Discard your unsaved changes?')) return;
  editing=duplicate?null:item;draft=item?{...clone(item.content),title:item.title}:fresh();
  if(duplicate) {delete draft._versions;draft.title=(item.title+' (copy)').slice(0,160);}
  if(!isDrill && !Array.isArray(draft.slots)) draft.slots=[];
  dirty=false;message('');renderEditor();
  root.querySelector('[data-editor]').scrollIntoView({behavior:'smooth',block:'start'});
  return true;
}
function syncFields() {
  const form=root.querySelector('[data-editor-form]');
  if(!form||!draft) return;
  for(const [key,value] of new FormData(form)) {
    if(!['title','team','age','date','minutes','notes','skill','setup','description'].includes(key)) continue;
    if(key==='minutes') draft[key]=Number(value);
    else draft[key]=String(value);
  }
  if(isDrill) {
    draft.age_groups=drillAges({age_groups:new FormData(form).getAll('drill_ages')});
    draft.age=draft.age_groups.join(', ');
    draft.skill_focuses=drillSkills({skill_focuses:new FormData(form).getAll('drill_skills')});
    draft.skill=draft.skill_focuses.join(', ');
    draft.template=!!form.querySelector('[data-template]')?.checked;
  }
}
function renderEditor() {
  const host=root.querySelector('[data-editor]');
  if(!isDrill) {
    draft.stationGroups||=[];
    for(const slot of draft.slots||[]) {slot.planKey||=crypto.randomUUID();slot.phase=phaseFor(slot);}
    draft.slots=orderPhases(draft.slots||[]);
  }
  host.hidden=false;
  const common=field('Title','title',draft.title,'required maxlength="160" placeholder="'+(isDrill?'Drill name':'Practice name')+'"');
  const fields=isDrill
    ? skillChoices(draft)+field('Duration (minutes)','minutes',draft.minutes,'type="number" min="1" max="240" required')
    : select('Team','team',teams,draft.team)+select('Age group','age',ages,draft.age)+field('Date','date',draft.date,'type="date" required')+field('Available time (minutes)','minutes',draft.minutes,'type="number" min="1" max="480" required');
  host.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">'+(editing?'Edit saved item':'New draft')+'</p><h2>'+(editing?'Edit ':'New ')+(isDrill?'drill':'practice')+'</h2></div>'+
    '<button type="button" data-close>Close</button></div>'+
    '<form data-editor-form><div class="practice-fields">'+common+(isDrill?ageChoices(draft):'')+'<div class="practice-field-grid">'+fields+'</div>'+
    (isDrill?'<label class="practice-template-check"><input type="checkbox" data-template '+(draft.template?'checked':'')+'> Save as reusable template</label>':'')+'</div>'+
    (isDrill?'<section class="practice-section"><div class="practice-heading"><h3>Rink diagram</h3></div><div data-rink></div></section>'+area('Drill setup','setup',draft.setup,25000)+area('Instructions and coaching points','description',draft.description,25000)
      :'<section class="practice-section"><div class="practice-heading"><div><p class="dashboard-kicker">Practice timeline</p><h3>Drills & timing</h3></div><div class="practice-actions"><button type="button" data-pick="warmup">Add warm-up +</button><button type="button" data-pick="training">Add training drill +</button><button type="button" data-plan-combine>Combine plan drills</button></div></div><div class="practice-time" data-time></div><div data-plan-groups></div><div class="practice-composer" data-plan-composer hidden></div><div data-slots></div>'+drillPickerMarkup()+'</section>'+area('Practice notes','notes',draft.notes))+
    '<div class="practice-actions"><button type="submit" class="dashboard-refresh">Save '+(isDrill?'drill':'practice')+'</button>'+
    '<button type="button" data-print-draft>Print / PDF</button>'+(isDrill?'<button type="button" data-svg>Download SVG</button><button type="button" data-png>Download PNG</button>':'')+
    (editing?'<button type="button" data-copy>Save as copy</button>':'')+'</div></form>'+
    (editing?.content?._versions?.length?'<details class="practice-versions"><summary>Saved versions</summary>'+editing.content._versions.map((v,i)=>
      '<div><span>'+esc(new Date(v.at).toLocaleString('en-CA',{timeZone:'America/Halifax'}))+' · '+esc(v.title)+'</span><button type="button" data-version="'+i+'">Restore to draft</button></div>').join('')+'</details>':'');
  const form=host.querySelector('form');
  const skillDropdown=form.querySelector('.practice-skill-select details');
  if(skillDropdown) {
    skillDropdown.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&skillDropdown.open) {
        e.preventDefault();skillDropdown.open=false;skillDropdown.querySelector('summary').focus();
      }
    });
    skillDropdown.addEventListener('focusout',e=>{
      if(e.relatedTarget&&!skillDropdown.contains(e.relatedTarget))skillDropdown.open=false;
    });
  }
  const updateField=e=>{
    if(e.target.closest('[data-rink],[data-picker],[data-plan-composer]')) return;
    if(e.target.name==='drill_ages') {
      const choices=[...form.querySelectorAll('[name=drill_ages]')];
      const all=choices[0];
      if(e.target.checked) {
        if(e.target===all) choices.slice(1).forEach(c=>c.checked=false);
        else all.checked=false;
      }
      if(!choices.some(c=>c.checked)) all.checked=true;
    }
    if (e.target.name==='drill_skills') {
      const choices=[...form.querySelectorAll('[name=drill_skills]')],general=choices[0];
      if(e.target.checked) {
        if(e.target===general) choices.slice(1).forEach(c=>c.checked=false);
        else general.checked=false;
      }
      if(!choices.some(c=>c.checked))general.checked=true;
      form.querySelector('[data-skill-label]').textContent=choices.filter(c=>c.checked).map(c=>c.value).join(', ');
    }
    dirty=true;syncFields();
    if(!isDrill && e.target.name==='minutes') updateTime();
  };
  form.addEventListener('input',updateField);
  form.addEventListener('change',updateField);
  form.onsubmit=async e=>{e.preventDefault();syncFields();await saveDraft(false);};
  host.querySelector('[data-close]').onclick=closeEditor;
  host.querySelector('[data-print-draft]').onclick=()=>{syncFields();printItem(draft.title||'Untitled',draft,kind);};
  host.querySelector('[data-copy]')?.addEventListener('click',()=>{if(form.reportValidity()){syncFields();saveDraft(true);}});
  host.querySelectorAll('[data-version]').forEach(b=>b.onclick=()=>{
    const v=editing?.content?._versions?.[Number(b.dataset.version)];if(!v)return;
    if(dirty&&!window.confirm('Replace your unsaved draft with this version?'))return;
    draft={...clone(v.content),title:v.title,_versions:clone(editing.content._versions)};dirty=true;renderEditor();message('Version loaded as a draft. Save to apply it.');
  });
  if(isDrill) {
    rink=mountRink(host.querySelector('[data-rink]'),draft.diagram||{surface:'full',shapes:[]},diagram=>{draft.diagram=diagram;dirty=true;});
    host.querySelector('[data-svg]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,false);};
    host.querySelector('[data-png]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,true);};
  } else {
    renderSlots();
    host.querySelector('[data-plan-combine]').onclick=()=>openPlanComposer();
    host.querySelectorAll('[data-pick]').forEach(button=>button.onclick=()=>{
      pickPhase=button.dataset.pick;
      const picker=host.querySelector('[data-picker]');pickedDrills=new Set();
      skillFilter=pickPhase==='warmup'?'Warm-up':'All skills';ageFilter='All ages';
      picker.querySelector('[name=pickSkill]').value=skillFilter;
      picker.querySelector('[name=pickAge]').value=ageFilter;
      picker.querySelector('[data-drill-search]').value='';
      picker.querySelector('[data-pick-templates]').checked=false;
      picker.querySelector('h2').textContent=pickPhase==='warmup'?'Choose warm-up drills':'Choose training drills';
      renderPicker();picker.showModal();picker.querySelector('[data-drill-search]').focus();
    });
    const picker=host.querySelector('[data-picker]');
    picker.querySelector('[data-picker-close]').onclick=()=>picker.close();
    picker.querySelector('[data-drill-search]').onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
    picker.querySelector('[data-clear-filters]').onclick=()=>{
      picker.querySelector('[data-drill-search]').value='';picker.querySelector('[data-pick-templates]').checked=false;
      skillFilter='All skills';ageFilter='All ages';picker.querySelector('[name=pickSkill]').value=skillFilter;
      picker.querySelector('[name=pickAge]').value=ageFilter;renderPicker();
    };
    picker.querySelector('[data-clear-picked]').onclick=()=>{pickedDrills.clear();renderPicker();};
    picker.querySelector('[data-select-shown]').onclick=()=>{
      const shown=[...picker.querySelectorAll('[data-pick-id]')];
      const all=shown.length&&shown.every(c=>pickedDrills.has(c.value));
      for(const c of shown) {if(all)pickedDrills.delete(c.value);else if(pickedDrills.size<40-draft.slots.length) pickedDrills.add(c.value);}
      renderPicker();
    };
    picker.querySelector('[data-add-picked]').onclick=()=>{
      const chosen=[...pickedDrills].map(id=>drills.find(d=>d.id===id)).filter(Boolean).slice(0,40-draft.slots.length);
      for(const d of chosen) draft.slots.push({planKey:crypto.randomUUID(),drill_id:d.id,phase:pickPhase,title:d.title,skill:drillSkillLabel(d.content),minutes:d.content.minutes||10,diagram:clone(d.content.diagram),setup:d.content.setup||'',description:d.content.description||'',notes:''});
      draft.slots=orderPhases(draft.slots);
      picker.close();pickedDrills.clear();
      if(chosen.length) {dirty=true;renderSlots();message(chosen.length+' '+(chosen.length===1?'drill added':'drills added')+' to the practice.');}
    };
    host.querySelector('[data-drill-search]').oninput=renderPicker;
    host.querySelector('[data-pick-templates]').onchange=renderPicker;
    host.querySelector('[name=pickSkill]').onchange=e=>{skillFilter=e.target.value;renderPicker();};
    host.querySelector('[name=pickAge]').onchange=e=>{ageFilter=e.target.value;renderPicker();};
    host.querySelector('[data-refresh-drills]').onclick=async()=>{
      try {drills=await list('drill');pickedDrills=new Set([...pickedDrills].filter(id=>drills.some(d=>d.id===id&&!d.archived)));renderPicker();message('Drill list refreshed.');}
      catch {message('Could not refresh the drill list.',true);}
    };
  }
}
function renderPlanGroups() {
  const host=root.querySelector('[data-plan-groups]');if(!host||!draft)return;
  host.innerHTML=(draft.stationGroups||[]).map((g,i)=>{
    const combined=planStationGroup(g,draft.slots||[]);if(!combined)return '';
    return '<article class="practice-slot"><div class="practice-heading"><div><p class="dashboard-kicker">Combined station block</p><h3>'+esc(combined.title)+'</h3></div>'+
      '<div class="practice-actions"><button type="button" data-edit-group="'+i+'">Edit layout</button><button type="button" data-remove-group="'+i+'">Remove group</button></div></div>'+
      combined.pages.map((page,n)=>'<div class="practice-rink-sheet">'+
        (combined.pages.length>1?'<p class="dashboard-kicker">Rink diagram '+(n+1)+' / '+combined.pages.length+' · Stations '+page.members[0].number+'–'+page.members.at(-1).number+'</p>':'')+
        '<div class="print-rink">'+rinkSvg(page.diagram)+'</div></div>').join('')+
      '<p>'+combined.members.length+' drills · '+combined.minutes+' min · '+(combined.timing==='simultaneous'?'Run simultaneously · '+combined.rounds+' round(s)':'Run sequentially')+'</p></article>';
  }).join('');
  host.querySelectorAll('[data-edit-group]').forEach(b=>b.onclick=()=>openPlanComposer(Number(b.dataset.editGroup)));
  host.querySelectorAll('[data-remove-group]').forEach(b=>b.onclick=()=>{draft.stationGroups.splice(Number(b.dataset.removeGroup),1);root.querySelector('[data-plan-composer]').hidden=true;dirty=true;renderPlanGroups();updateTime();});
}
const groupKeys=g=>g.layout==='auto'?(g.placements||[]).map(p=>p.key).filter(Boolean):
  (g.assignments||[]).map(a=>a?.key).filter(Boolean);
function openPlanComposer(index=null) {
  const existing=index===null?null:draft.stationGroups[index];
  const panel=root.querySelector('[data-plan-composer]');if(!panel||!draft)return;
  const used=new Set((draft.stationGroups||[]).filter((_,i)=>i!==index).flatMap(groupKeys));
  const available=draft.slots.filter(s=>s.diagram&&!used.has(s.planKey));
  if(!available.length){message('Add an ungrouped drill to the practice timeline first.',true);return;}
  const initialPhase=existing?phaseFor(draft.slots.find(s=>groupKeys(existing).includes(s.planKey))):
    phaseFor(available.find(s=>phaseFor(s)==='training')||available[0]);
  const included=new Set(existing?groupKeys(existing):available.filter(s=>phaseFor(s)===initialPhase).map(s=>s.planKey));
  let placements=existing?.layout==='auto'?stationSheetPlacements(clone(existing.placements||[]),available,existing.layoutVersion):
    arrangeStationSheets(available.filter(s=>included.has(s.planKey)),flexibleSourceBounds);
  let selected=placements[0]?.key;
  panel.hidden=false;
  panel.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">Training plan</p><h3>Automatically arrange drills</h3></div><button type="button" data-close-group>Close</button></div>'+
    '<p>Drill sizes and saved rink locations guide the layout. Up to six stations are placed on each rink diagram. Additional diagrams are created automatically.</p>'+
    (existing&&existing.layout!=='auto'?'<p>This preview uses automatic placement. Save the block to apply it.</p>':'')+
    '<label>Block name<input data-group-title maxlength="160" value="'+esc(existing?.title||'Station block')+'"></label>'+
    '<label>Station timing<select data-group-timing><option value="simultaneous" '+((existing?stationTiming(existing):'simultaneous')==='simultaneous'?'selected':'')+'>Simultaneous stations</option><option value="sequential" '+(existing&&stationTiming(existing)==='sequential'?'selected':'')+'>Sequential drills</option></select></label>'+
    '<label data-rounds-label>Rounds<input type="number" data-group-rounds min="1" max="40" value="'+stationRounds(existing)+'"></label>'+
    '<small>Each simultaneous round uses the longest drill duration. Sequential drills use the sum.</small>'+
    '<details><summary>Choose drills to include</summary><div data-auto-includes>'+available.map(s=>
      '<label><input type="checkbox" value="'+esc(s.planKey)+'" '+(included.has(s.planKey)?'checked':'')+'> '+esc(s.title)+'</label>').join('')+'</div></details>'+
    '<div class="print-rink" data-auto-preview></div><p role="status" data-auto-status></p>'+
    '<button type="button" data-auto-reset>Auto arrange again</button>'+
    '<details><summary>Adjust a station</summary><div data-auto-adjust></div></details>'+
    '<button type="button" class="dashboard-refresh" data-apply-group>Save station block</button>';
  const adjust=panel.querySelector('[data-auto-adjust]');
  const timingSelect=panel.querySelector('[data-group-timing]'),roundsLabel=panel.querySelector('[data-rounds-label]');
  const syncRounds=()=>{roundsLabel.hidden=timingSelect.value!=='simultaneous';};
  timingSelect.onchange=syncRounds;syncRounds();
  function preview() {
    const combined=planStationGroup({layout:'auto',layoutVersion:3,placements},draft.slots);
    panel.querySelector('[data-auto-preview]').innerHTML=combined?combined.pages.map((page,n)=>
      '<div class="practice-rink-sheet">'+(combined.pages.length>1?'<p class="dashboard-kicker">Rink diagram '+(n+1)+' / '+combined.pages.length+' · Stations '+page.members[0].number+'–'+page.members.at(-1).number+'</p>':'')+
      rinkSvg(page.diagram)+'</div>').join(''):'';
    const tooMany=combined?.pages.some(page=>page.diagram.shapes.length>250);
    panel.querySelector('[data-auto-status]').textContent=tooMany?'Too many objects. Split these drills into smaller blocks.':
      placements.length+' drills arranged across '+(combined?.pages.length||0)+' rink '+(combined?.pages.length===1?'diagram.':'diagrams.');
    panel.querySelector('[data-apply-group]').disabled=!combined||!!tooMany;
    adjust.innerHTML=placements.length?'<label>Station<select data-auto-station>'+placements.map((p,i)=>
      '<option value="'+esc(p.key)+'" '+(p.key===selected?'selected':'')+'>'+ (combined?.members.find(m=>m.item.planKey===p.key)?.number||i+1)+'. '+esc(available.find(s=>s.planKey===p.key)?.title||'Drill')+'</option>').join('')+'</select></label>'+
      '<div data-auto-controls></div>':'<p>Select at least one drill.</p>';
    adjust.querySelector('[data-auto-station]')?.addEventListener('change',e=>{selected=e.target.value;preview();});
    const p=placements.find(v=>v.key===selected),controls=adjust.querySelector('[data-auto-controls]');
    if(!p||!controls)return;
    controls.innerHTML='<label><input type="checkbox" data-auto-x '+(p.flipX?'checked':'')+'> Flip left/right</label>'+
      '<label><input type="checkbox" data-auto-y '+(p.flipY?'checked':'')+'> Flip top/bottom</label>'+
      (placements.length>1?'<label>Swap position with<select data-auto-swap><option value="">Choose station</option>'+
        placements.map((v,i)=>v===p?'':'<option value="'+esc(v.key)+'">Station '+(combined?.members.find(m=>m.item.planKey===v.key)?.number||i+1)+'</option>').join('')+'</select></label>':'');
    controls.querySelector('[data-auto-x]').onchange=e=>{p.flipX=e.target.checked;preview();};
    controls.querySelector('[data-auto-y]').onchange=e=>{p.flipY=e.target.checked;preview();};
    controls.querySelector('[data-auto-swap]')?.addEventListener('change',e=>{
      const other=placements.find(v=>v.key===e.target.value);if(!other)return;
      const matching=(key,rect,sheet)=>{
        const item=available.find(s=>s.planKey===key);
        const equal=(a,b)=>Math.abs(a-b)<.01;
        const candidate=stationCandidates(item,flexibleSourceBounds).find(c=>
          ['x','y','width','height'].every(k=>equal(c.rect[k],rect[k])));
        return candidate?{...candidate,sheet}:null;
      };
      const a=matching(p.key,other.rect,other.sheet),b=matching(other.key,p.rect,p.sheet);
      if(!a||!b) {
        panel.querySelector('[data-auto-status]').textContent='These stations use different rink markings or sizes. Use Auto arrange again to find another layout.';
        e.target.value='';return;
      }
      placements=placements.map(v=>v===p?a:v===other?b:v);preview();
    });
  }
  function arrange() {
    placements=arrangeStationSheets(available.filter(s=>included.has(s.planKey)),flexibleSourceBounds);
    selected=placements[0]?.key;preview();
  }
  panel.querySelector('[data-auto-includes]').onchange=e=>{
    if(e.target.checked) {
      const slot=available.find(s=>s.planKey===e.target.value);
      const first=available.find(s=>included.has(s.planKey));
      if(first&&phaseFor(first)!==phaseFor(slot)) {
        e.target.checked=false;
        panel.querySelector('[data-auto-status]').textContent='Combine warm-up and training drills in separate blocks.';
        return;
      }
      included.add(e.target.value);
    } else included.delete(e.target.value);
    arrange();
  };
  panel.querySelector('[data-auto-reset]').onclick=arrange;
  panel.querySelector('[data-close-group]').onclick=()=>{panel.hidden=true;};
  panel.querySelector('[data-apply-group]').onclick=()=>{
    const group={title:panel.querySelector('[data-group-title]').value.trim()||'Station block',timing:timingSelect.value,rounds:stationRounds({rounds:panel.querySelector('[data-group-rounds]').value}),layout:'auto',layoutVersion:3,placements};
    if(index===null)draft.stationGroups.push(group);else draft.stationGroups[index]=group;
    dirty=true;panel.hidden=true;renderPlanGroups();updateTime();message('Station block added to the practice draft. Save the practice to keep it.');
  };
  preview();panel.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function closeEditor() {
  if(dirty && !window.confirm('Discard your unsaved changes?')) return;
  root.querySelector('[data-editor]').hidden=true;draft=null;editing=null;dirty=false;rink=null;message('');
}
function draftTimingGroups() {
  return (draft.stationGroups||[]).map(g=>({
    timing:stationTiming(g),
    rounds:stationRounds(g),
    members:groupKeys(g).map(key=>draft.slots.find(s=>s.planKey===key)).filter(Boolean).map(item=>({item}))
  })).filter(g=>g.members.length);
}
function updateTime() {
  const groups=draftTimingGroups();
  const total=practiceTimeline(draft.slots,groups).minutes;
  const warmSlots=draft.slots.filter(s=>phaseFor(s)==='warmup');
  const warmup=practiceTimeline(warmSlots,groups.filter(g=>g.members.every(m=>phaseFor(m.item)==='warmup'))).minutes;
  const time=root.querySelector('[data-time]');
  const percent=Math.min(100,Math.max(0,total/Math.max(1,draft.minutes)*100));
  time.innerHTML='<span>'+total+' / '+draft.minutes+' minutes · '+(total>draft.minutes?(total-draft.minutes)+' over':(draft.minutes-total)+' remaining')+'</span><div class="practice-time-track" aria-hidden="true"><i style="width:'+percent+'%"></i></div><small>Warm-up: '+warmup+' min · Training: '+(total-warmup)+' min</small>';
  time.classList.toggle('is-over',total>draft.minutes);
}
function renderSlots() {
  const host=root.querySelector('[data-slots]');
  const composer=root.querySelector('[data-plan-composer]');if(composer)composer.hidden=true;
  updateTime();
  renderPlanGroups();
  const time=root.querySelector('[data-time]');
  host.innerHTML=draft.slots.length?draft.slots.map((s,i)=>
    (i===0||phaseFor(s)!==phaseFor(draft.slots[i-1])?'<h4 class="practice-phase-heading">'+phaseLabel(phaseFor(s))+'</h4>':'')+
    '<article class="practice-slot"><div class="practice-heading"><div><small>Drill '+(i+1)+' · '+esc(s.skill)+'</small><h3>'+esc(s.title)+'</h3></div>'+
    '<label class="slot-minutes">Minutes<input type="number" min="1" max="240" value="'+esc(s.minutes)+'" data-minutes="'+i+'"></label></div>'+
    '<details class="practice-slot-preview"><summary>Rink diagram</summary>'+rinkSvg(s.diagram||{surface:'full',shapes:[]})+'</details>'+
    (s.setup?'<details class="practice-slot-preview"><summary>Drill setup</summary><p class="print-notes">'+esc(s.setup)+'</p></details>':'')+
    '<label>Practice notes<textarea rows="2" maxlength="2000" data-slot-note="'+i+'">'+esc(s.notes||'')+'</textarea></label>'+
    '<label>Practice section<select data-slot-phase="'+i+'"><option value="warmup" '+(phaseFor(s)==='warmup'?'selected':'')+'>On-ice warm-up</option><option value="training" '+(phaseFor(s)==='training'?'selected':'')+'>Training drills</option></select></label>'+
    '<div class="practice-actions"><button type="button" data-up="'+i+'" '+(i===0||phaseFor(s)!==phaseFor(draft.slots[i-1])?'disabled':'')+'>Move up</button><button type="button" data-down="'+i+'" '+(i===draft.slots.length-1||phaseFor(s)!==phaseFor(draft.slots[i+1])?'disabled':'')+'>Move down</button><button type="button" data-remove-slot="'+i+'">Remove</button></div></article>'
  ).join(''):'<p class="practice-empty">Add a saved drill to start your timeline.</p>';
  host.oninput=e=>{
    if(e.target.dataset.minutes!==undefined) {
      draft.slots[Number(e.target.dataset.minutes)].minutes=Number(e.target.value);
      updateTime();dirty=true;
    }
    if(e.target.dataset.slotNote!==undefined) {draft.slots[Number(e.target.dataset.slotNote)].notes=e.target.value;dirty=true;}
  };
  host.onchange=e=>{
    if(e.target.dataset.slotPhase===undefined)return;
    const slot=draft.slots[Number(e.target.dataset.slotPhase)];
    if((draft.stationGroups||[]).some(g=>groupKeys(g).includes(slot.planKey)) &&
      !window.confirm('Changing the section removes this drill from its combined station block. Continue?')) {
      e.target.value=phaseFor(slot);return;
    }
    slot.phase=e.target.value;
    for(const g of draft.stationGroups||[]) {
      if(g.layout==='auto')g.placements=(g.placements||[]).filter(p=>p.key!==slot.planKey);
      else g.assignments=(g.assignments||[]).map(a=>a?.key===slot.planKey?null:a);
    }
    draft.stationGroups=(draft.stationGroups||[]).filter(g=>groupKeys(g).length);
    draft.slots=orderPhases(draft.slots);dirty=true;renderSlots();
  };
  host.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.up!==undefined) {const i=Number(b.dataset.up);[draft.slots[i-1],draft.slots[i]]=[draft.slots[i],draft.slots[i-1]];}
    else if(b.dataset.down!==undefined) {const i=Number(b.dataset.down);[draft.slots[i+1],draft.slots[i]]=[draft.slots[i],draft.slots[i+1]];}
    else if(b.dataset.removeSlot!==undefined) {
      const [removed]=draft.slots.splice(Number(b.dataset.removeSlot),1);
      for(const g of draft.stationGroups||[]) {
        if(g.layout==='auto')g.placements=(g.placements||[]).filter(p=>p.key!==removed?.planKey);
        else g.assignments=(g.assignments||[]).map(a=>a?.key===removed?.planKey?null:a);
      }
      draft.stationGroups=(draft.stationGroups||[]).filter(g=>groupKeys(g).length);
    }
    else return;
    dirty=true;renderSlots();
  };
}
function renderPicker() {
  const picker=root.querySelector('[data-picker]');if(!picker)return;
  const host=picker.querySelector('[data-drill-results]');
  const q=picker.querySelector('[data-drill-search]').value.trim().toLowerCase();
  const templates=picker.querySelector('[data-pick-templates]').checked;
  const rows=drills.filter(d=>!d.archived && (!templates||d.content.template) &&
    [d.title,drillSkillLabel(d.content),drillAgeLabel(d.content),d.content.setup,d.content.description].some(v=>String(v||'').toLowerCase().includes(q)) &&
    (skillFilter==='All skills'||drillSkills(d.content).includes(skillFilter)) &&
    (ageFilter==='All ages'||drillAges(d.content).some(age=>age==='All ages'||age===ageFilter)))
    .sort((a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base',numeric:true}));
  const capacity=Math.max(0,40-(draft?.slots.length||0));
  host.innerHTML=rows.length?rows.map(d=>{
    const selected=pickedDrills.has(d.id),inPlan=(draft?.slots||[]).some(s=>s.drill_id===d.id);
    return '<article class="picker-card'+(selected?' is-selected':'')+'"><label><input type="checkbox" data-pick-id value="'+esc(d.id)+'" '+(selected?'checked':'')+'>'+
      '<span><strong>'+esc(d.title)+'</strong><small>'+esc(drillSkillLabel(d.content))+' · '+esc(drillAgeLabel(d.content))+' · '+esc(d.content.minutes||10)+' min</small></span></label>'+
      '<button type="button" class="picker-preview-button" data-preview-drill="'+esc(d.id)+'" aria-expanded="false">Preview</button>'+(inPlan?'<small class="picker-in-plan">Already in plan</small>':'')+
      '<div class="picker-card-preview" hidden></div></article>';
  }).join(''):'<p class="practice-empty">No matching drills. Try clearing the filters.</p>';
  picker.querySelector('[data-result-count]').textContent=rows.length+' '+(rows.length===1?'drill':'drills')+' found';
  const updateCount=()=>{
    picker.querySelector('[data-pick-count]').textContent=pickedDrills.size+' selected';
    picker.querySelector('[data-add-picked]').disabled=!pickedDrills.size;
    picker.querySelector('[data-clear-picked]').disabled=!pickedDrills.size;
    const shown=[...host.querySelectorAll('[data-pick-id]')];
    for(const c of shown)c.disabled=!c.checked&&pickedDrills.size>=capacity;
    const selectShown=picker.querySelector('[data-select-shown]');
    selectShown.textContent=shown.length&&shown.every(c=>c.checked)?'Deselect shown':'Select shown';
    selectShown.disabled=!shown.length||(!shown.some(c=>c.checked)&&pickedDrills.size>=capacity);
  };
  host.onchange=e=>{
    const c=e.target;if(!c.matches('[data-pick-id]'))return;
    if(c.checked&&pickedDrills.size<capacity)pickedDrills.add(c.value);
    else pickedDrills.delete(c.value);
    c.checked=pickedDrills.has(c.value);c.closest('.picker-card').classList.toggle('is-selected',c.checked);updateCount();
  };
  host.onclick=e=>{
    const b=e.target.closest('[data-preview-drill]');if(!b)return;
    const panel=b.closest('.picker-card').querySelector('.picker-card-preview'),d=drills.find(x=>x.id===b.dataset.previewDrill);
    panel.hidden=!panel.hidden;
    if(!panel.hidden&&d)panel.innerHTML=(d.content.diagram?rinkSvg(d.content.diagram):'')+(d.content.setup?'<p><strong>Setup</strong> '+esc(d.content.setup)+'</p>':'')+(d.content.description?'<p class="print-notes">'+esc(d.content.description)+'</p>':'');
    b.setAttribute('aria-expanded',String(!panel.hidden));b.textContent=panel.hidden?'Preview':'Hide preview';
  };
  updateCount();
}
async function saveDraft(asCopy) {
  if(saving||!draft)return;
  if(!isDrill && (!draft.slots.length || draft.slots.some(s=>!Number.isInteger(s.minutes)||s.minutes<1||s.minutes>240))) {
    message('Add at least one drill and enter valid drill times.',true);return;
  }
  if(!isDrill && practiceTimeline(draft.slots,draftTimingGroups()).minutes>draft.minutes) {message('The drills exceed the available practice time. Adjust the times before saving.',true);return;}
  saving=true;
  try {
    const content=clone(draft);delete content.title;delete content._versions;
    let historyTrimmed=false;
    if(editing&&!asCopy) {
      const previous=clone(editing.content),versions=previous._versions||[];delete previous._versions;
      if(editing.title!==draft.title||JSON.stringify(previous)!==JSON.stringify(content)) {
        const history=[{at:editing.updated_at,title:editing.title,content:previous},...versions].slice(0,5);
        content._versions=history;
        while(content._versions.length&&new TextEncoder().encode(JSON.stringify(content)).length>475000) {content._versions.pop();historyTrimmed=true;}
        if(!content._versions.length)delete content._versions;
      } else if(versions.length) content._versions=versions;
    }
    const {data:id,error}=await client.rpc('kha_save_practice_item',{
      p_id:asCopy?null:editing?.id||null,p_kind:kind,p_title:draft.title,p_content:content,
      p_archived:asCopy?false:editing?.archived||false,p_previous_updated_at:asCopy?null:editing?.updated_at||null
    });
    if(error) throw error;
    dirty=false;await refresh();renderLibrary();
    editing=items.find(i=>i.id===id)||null;
    if(editing) {draft={...clone(editing.content),title:editing.title};renderEditor();}
    message(historyTrimmed?'Saved to the library. Older versions were trimmed to fit the storage limit.':'Saved to the library.');
  } catch(e) {message(e?.code==='40001'?'This item changed. Reload before saving again.':'Could not save. Check the details and try again.',true);}
  finally {saving=false;}
}
function printArrangement(batch,zone) {
  const layouts={
    '3':[['Left end',0,0,355,500],['Center',355,0,290,500],['Right end',645,0,355,500]],
    '4':rinkLayouts.quarters,'5':rinkLayouts.five,'6':rinkLayouts.six,
    lanes:[['Top lane',0,0,1000,500/3],['Middle lane',0,500/3,1000,500/3],['Bottom lane',0,1000/3,1000,500/3]]
  };
  const layout=layouts[zone];
  if(!layout) {
    const keyed=batch.map((s,i)=>({...s,planKey:s.planKey||'print-'+i}));
    const placements=arrangeStationSheets(keyed,flexibleSourceBounds);
    return planStationGroup({layout:'auto',layoutVersion:3,placements},keyed);
  }
  const free=new Set(layout.map((_,i)=>i)),members=[];
  for(const item of batch) {
    const b=flexibleSourceBounds(item.diagram),cx=b.x+b.width/2,cy=b.y+b.height/2;
    const rank=[...free].map(slot=>{
      const [,x,y,w,h]=layout[slot];
      const direct=((cx-x-w/2)/1000)**2+((cy-y-h/2)/500)**2;
      const mirrored=((1000-cx-x-w/2)/1000)**2+((cy-y-h/2)/500)**2+.025;
      const aspect=Math.log((w/h)/(b.width/b.height));
      return {slot,score:Math.min(direct,mirrored)+.15*aspect*aspect};
    }).sort((a,b)=>a.score-b.score);
    const slot=rank[0].slot,[,x,y,width,height]=layout[slot];
    const p=orientPlacement(item,{x,y,width,height},flexibleSourceBounds);
    members.push({...p,slot,item});free.delete(slot);
  }
  members.sort((a,b)=>a.slot-b.slot);
  return {members,diagram:composeRink(layout,members.map(p=>({slot:p.slot,diagram:p.item.diagram,flipX:p.flipX,flipY:p.flipY})))};
}
function printItem(name,content,type) {
  // Practice plans use their saved station blocks and rink positions. Separate
  // partial-rink drills are fitted automatically, one phase at a time.
  if(type==='plan') {
    renderPrintItem(name,content,type,{format:'stations',zones:'auto',writing:true})
      .catch(()=>message('Could not prepare the printout. Please try again.',true));
    return;
  }
  const dialog=document.createElement('dialog');
  dialog.className='practice-print-options';
  const isPlan=type==='plan';
  dialog.innerHTML='<form><h2>Print layout</h2><p>Choose a Kings print sheet for your '+(type==='drill'?'drill':'practice plan')+'.</p>'+
    '<label>Sheet format<select name="format">'+(isPlan?'<option value="stations">Rink and station notes</option>':'')+'<option value="detailed">Full detail · one drill per page</option><option value="two">Compact · two drills per page</option><option value="three">Compact · three drills per page</option>'+(isPlan?'':'<option value="stations">Rink and station notes</option>')+'</select></label>'+
    '<label data-zone-options '+(isPlan?'':'hidden')+'>Rink layout<select name="zones">'+
      (isPlan?'<option value="saved">Follow saved practice layout</option><option value="auto">Automatically arrange separate drills</option>':'')+
      '<option value="3">Three zones</option><option value="4" '+(isPlan?'':'selected')+'>Four zones</option><option value="5">Five zones</option><option value="6">Six zones</option><option value="lanes">Three lanes</option></select></label>'+
    (isPlan?'<p class="print-layout-help" data-layout-help></p><div class="print-layout-preview" data-layout-preview hidden></div>':'')+
    '<label class="practice-template-check"><input type="checkbox" name="writing" checked> Include space for handwritten notes</label>'+
    '<div class="practice-actions"><button type="submit" class="dashboard-refresh">Print / PDF</button><button type="button" data-cancel>Cancel</button></div></form>';
  document.body.appendChild(dialog);
  const form=dialog.querySelector('form'),zoneOptions=dialog.querySelector('[data-zone-options]');
  const updateLayout=()=>{
    zoneOptions.hidden=form.elements.format.value!=='stations';
    const help=dialog.querySelector('[data-layout-help]');
    if(help) {
      help.hidden=zoneOptions.hidden;
      help.textContent=form.elements.zones.value==='saved'?'Combined blocks use their saved positions. Separate drills print individually.':
        'Saved combined blocks keep their positions. This setting applies to separate drills.';
    }
    const preview=dialog.querySelector('[data-layout-preview]');
    if(preview) {
      preview.hidden=zoneOptions.hidden;preview.innerHTML='';
      const slots=content.slots||[],first=slots[0];
      if(!preview.hidden&&first) {
        const group=(content.stationGroups||[]).find(g=>groupKeys(g).includes(first.planKey));
        const zone=form.elements.zones.value;
        const groupPreview=group?planStationGroup(group,slots):null;
        let diagram=group?groupPreview?.diagram:first.diagram;
        if(!group&&zone!=='saved'&&first.diagram&&first.diagram.surface!=='full') {
          const limit=({'3':3,'4':4,'5':5,'6':6,lanes:3})[zone]||6,batch=[];
          for(const s of slots) {
            if(batch.length>=limit||!s.diagram||s.diagram.surface==='full'||(content.stationGroups||[]).some(g=>groupKeys(g).includes(s.planKey)))break;
            batch.push(s);
          }
          if(batch.length)diagram=printArrangement(batch,zone)?.diagram;
        }
        if(diagram)preview.innerHTML='<small>First sheet preview'+(groupPreview?.pages.length>1?' · '+groupPreview.pages.length+' rink diagrams':'')+'</small>'+rinkSvg(diagram,new Set(),false,null,true);
      }
    }
  };
  form.elements.format.onchange=updateLayout;form.elements.zones.onchange=updateLayout;updateLayout();
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit=e=>{
    e.preventDefault();
    const options={format:form.elements.format.value,zones:form.elements.zones.value,writing:form.elements.writing.checked};
    dialog.close();renderPrintItem(name,content,type,options);
  };
  dialog.showModal();
}
async function renderPrintItem(name,content,type,options) {
  const sheet=document.querySelector('[data-print-sheet]')||document.body.appendChild(document.createElement('section'));
  sheet.dataset.printSheet='';sheet.className='practice-print-sheet';
  const diagram=(d,zones)=>d?'<div class="print-rink">'+(zones?rinkSvg(d,new Set(),false,null,true).replace('<g data-rink-shapes="">',printRinkZones(d,zones)+'<g data-rink-shapes="">'):rinkSvg(d,new Set(),false,null,true))+'</div>':'';
  const notes=(label,value)=>value?'<section><h3>'+label+'</h3><p class="print-notes">'+esc(value)+'</p></section>':'';
  const teamLogos={'Nova Scotia Kings':'nova-scotia-kings.png','Nova Scotia Vipers':'nova-scotia-vipers.png','Quebec Predators':'quebec-predators-transparent.png','Montreal Sentinels':'montreal-sentinels-transparent.png'};
  const teamLogo=type==='plan'?teamLogos[content.team]:null;
  const printDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'long',day:'numeric'}).format(new Date());
  const printYear=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric'}).format(new Date());
  const header='<header class="print-header"><img class="print-academy-logo" src="assets/kha-email-logo.png" alt="Kings Hockey Academy"><div><p class="print-kicker">Kings Hockey Academy · '+(type==='drill'?'Drill sheet':'Practice plan')+'</p><p class="print-contact">kingshockeyacademyns@gmail.com · kingshockeyacademy.ca</p><h1>'+esc(name)+'</h1><p>'+[content.team,type==='drill'?drillAgeLabel(content):content.age,content.date?'Practice date: '+content.date:'',content.minutes?content.minutes+' min':''].filter(Boolean).map(esc).join(' · ')+'</p><p class="print-date">Printed '+esc(printDate)+'</p></div>'+
    (teamLogo?'<img class="print-team-logo" src="assets/'+teamLogo+'" alt="'+esc(content.team)+'">':'')+'</header>';
  const footer='<footer class="print-footer"><strong>© '+esc(printYear)+' Kings Hockey Nova Scotia. All rights reserved.</strong><br>Kings Hockey Nova Scotia is the official rights holder of Kings Hockey Academy. The academy name and logo may not be reproduced without permission.</footer>';
  const ruled=()=>'<div class="print-rule-space">'+Array.from({length:3},()=>'<div></div>').join('')+'</div>';
  const writing=label=>options.writing?'<div class="print-writing"><span>'+label+'</span>'+ruled()+'</div>':'';
  if(type==='plan'&&options.format==='stations') {
    const slots=orderPhases(content.slots||[]);
    const groups=(content.stationGroups||[]).map(g=>planStationGroup(g,slots)).filter(Boolean);
    const timeline=practiceTimeline(slots,groups),blocks=[];
    const card=(s,label)=>({
      label,title:s.title,meta:[s.range,s.minutes+' min'].filter(Boolean).join(' · '),
      parts:[{label:'Setup',text:s.setup||''},{label:'Coaching points',text:s.description||''},{label:'Practice notes',text:s.notes||''}],
      writing:options.writing
    });
    for(const entry of timeline.entries) {
      if(entry.pages) {
        const phases=[...new Set(entry.members.map(m=>phaseFor(m.item)))];
        const phase=phases.length===1?phaseLabel(phases[0]):'Warm-up and training drills';
        for(const [i,page] of entry.pages.entries()) {
          const members=page.members.map(m=>entry.members.find(v=>v.item.planKey===m.item.planKey)).filter(Boolean);
          blocks.push({
            phase,title:entry.title,diagram:diagram(page.diagram),
            meta:[entry.timing==='simultaneous'?'Run simultaneously · '+entry.rounds+' round(s)':'Run sequentially',entry.range,entry.minutes+' min',
              'Rink diagram '+(i+1)+' / '+entry.pages.length].join(' · '),
            cards:members.map(m=>card(m.item,'Station '+m.number))
          });
        }
      } else {
        blocks.push({phase:phaseLabel(phaseFor(entry)),title:entry.title,meta:entry.range+' · '+entry.minutes+' min',
          diagram:diagram(entry.diagram),cards:[card(entry,'Drill')]});
      }
    }
    if(content.notes) {
      const noteCard={label:'Plan',title:'Practice notes',meta:'',parts:[{label:'Notes',text:content.notes}],writing:false};
      if(blocks.length)blocks.at(-1).cards.push(noteCard);
      else blocks.push({phase:'Practice plan',title:name,meta:'',diagram:'',cards:[noteCard]});
    }
    if(!blocks.length)blocks.push({phase:'Practice plan',title:name,meta:'',diagram:'',cards:[]});
    sheet.innerHTML=await paginatePracticePrint(blocks,header,footer);
    await Promise.all([...sheet.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
    window.print();return;
  }
  let elapsed=0;
  let items=type==='drill'?[{...content,title:name}]:orderPhases(content.slots||[]).map(s=>{
    const start=elapsed;elapsed+=Number(s.minutes)||0;return {...s,phase:phaseFor(s),range:'Minutes '+start+'–'+elapsed};
  });
  if(type==='plan'&&content.stationGroups?.length) {
    const groups=content.stationGroups.map(g=>({...planStationGroup(g,items),layout:g.layout})).filter(g=>g.members?.length);
    const byKey=new Map(groups.flatMap(g=>g.members.map(m=>[m.item.planKey,g]))),emitted=new Set();
    items=items.flatMap(s=>{
      const group=byKey.get(s.planKey);if(!group)return [s];
      if(emitted.has(group))return [];
      emitted.add(group);
      const phases=[...new Set(group.members.map(m=>phaseFor(m.item)))];
      return [{...group,phase:phases.length===1?phases[0]:'mixed',groupLayout:group.layout,range:'Combined station block'}];
    });
  }
  const phaseHeading=s=>type!=='plan'?'':'<p class="print-phase">'+(s.phase==='mixed'?'Warm-up and training drills':phaseLabel(s.phase))+'</p>';
  const compactCount=options.format==='two'?2:options.format==='three'?3:1;
  if(type==='drill'&&compactCount>1) {
    const blank={...(content.diagram||{surface:'full'}),shapes:[]};
    while(items.length<compactCount) items.push({blank:true,diagram:blank});
  }
  const splitStations=value=>{
    const text=String(value||'').trim(),parts=[...text.matchAll(/(?:^|\n\s*)Drill (\d+):\s*([^\n]*)([\s\S]*?)(?=\n\s*Drill \d+:|$)/g)];
    return parts.length&&parts[0].index===0?new Map(parts.map(m=>[Number(m[1]),{title:m[2].trim(),text:m[3].trim()}])):null;
  };
  const stationNotes=(item)=>{
    const count=options.zones==='lanes'?3:Number(options.zones);
    const setup=splitStations(item.setup),instructions=splitStations(item.description);
    return '<div class="print-stations">'+Array.from({length:count},(_,i)=>{
      const a=setup?.get(i+1),b=instructions?.get(i+1),title=a?.title||b?.title;
      return '<section><h3>Station '+(i+1)+(title?' · '+esc(title):'')+'</h3>'+
        (a?.text?notes('Setup',a.text):'')+(b?.text?notes('Coaching points',b.text):'')+
        (options.writing?ruled():'')+'</section>';
    }).join('')+'</div>';
  };
  const article=(s,i)=>{
    const station=options.format==='stations'&&type==='drill';
    const compact=options.format==='two'||options.format==='three';
    const count=options.zones==='lanes'?3:Number(options.zones);
    const fits=value=>{const parts=splitStations(value);return parts&&[...parts.keys()].every(n=>n>=1&&n<=count);};
    const setup=station&&fits(s.setup)?'':s.setup,description=station&&fits(s.description)?'':s.description;
    const compactText=value=>compact?String(value||'').replace(/\n\s*\n/g,'\n'):value;
    return '<article class="print-drill">'+phaseHeading(s)+(s.range?'<p class="print-kicker">'+esc(s.range)+'</p>':'')+
      (type==='plan'?'<h2>'+(i+1)+'. '+esc(s.title)+' · '+esc(s.minutes)+' min</h2>':
        compactCount>1?'<h2>Drill '+(i+1)+(s.blank?' · __________________': ' · '+esc(s.title))+'</h2>':'')+
      '<div class="print-drill-body">'+diagram(s.diagram,station?options.zones:null)+'<div class="print-text">'+notes('Drill setup',compactText(setup))+
      notes('Instructions and coaching points',compactText(description))+notes('Practice notes',compactText(s.notes))+(compact?writing('Notes'):'')+'</div></div>'+
      (station?stationNotes(s):compact?'':writing('Notes'))+'</article>';
  };
  const perPage=options.format==='two'?2:options.format==='three'?3:1;
  const pages=[];
  if(type==='plan'&&options.format==='stations') {
    const stationGrid=members=>'<div class="print-stations">'+members.map((m,n)=>{
      const s=m.item;
      return '<section><h3>Station '+(m.number||n+1)+' · '+esc(s.title)+'</h3>'+
        '<p class="print-kicker">'+esc(s.range||'')+' · '+esc(s.minutes)+' min</p>'+
        notes('Setup',s.setup)+notes('Coaching points',s.description)+notes('Practice notes',s.notes)+
        (options.writing?ruled():'')+'</section>';
    }).join('')+'</div>';
    for(let i=0;i<items.length;) {
      const first=items[i],d=first.diagram;
      if(first.groupLayout) {
        for(const [sheetIndex,page] of first.pages.entries()) {
          pages.push('<article class="print-drill">'+phaseHeading(first)+'<p class="print-kicker">Combined station block · '+esc(first.minutes)+' min'+
            (first.pages.length>1?' · Rink diagram '+(sheetIndex+1)+' / '+first.pages.length:'')+'</p><h2>'+esc(first.title)+'</h2>'+
            diagram(page.diagram)+stationGrid(page.members)+'</article>');
        }
        i++;continue;
      }
      if(options.zones==='saved'||d?.surface==='full'||!d) {
        pages.push(article(first,i));i++;continue;
      }
      const capacity=options.zones==='auto'?Infinity:({'3':3,'4':4,'5':5,'6':6,lanes:3})[options.zones]||6,batch=[];
      while(i<items.length&&items[i].phase===first.phase&&batch.length<capacity&&!items[i].groupLayout&&items[i].diagram&&items[i].diagram.surface!=='full') batch.push(items[i++]);
      const combined=printArrangement(batch,options.zones);
      if(options.zones==='auto') {
        for(const [sheetIndex,page] of combined.pages.entries()) {
          pages.push('<article class="print-drill">'+phaseHeading(first)+'<p class="print-kicker">Rink diagram '+(sheetIndex+1)+' / '+combined.pages.length+'</p>'+
            diagram(page.diagram)+stationGrid(page.members)+'</article>');
        }
      } else pages.push('<article class="print-drill">'+phaseHeading(first)+diagram(combined.diagram)+stationGrid(combined.members)+'</article>');
    }
    if(!pages.length)pages.push('');
    if(content.notes)pages[pages.length-1]+=notes('Practice notes',content.notes);
    sheet.innerHTML=pages.map(body=>'<div class="print-page print-format-stations">'+header+body+footer+'</div>').join('');
    await Promise.all([...sheet.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
    window.print();return;
  }
  const lineCost=s=>8+(options.writing?4:0)+[s.setup,s.description,s.notes].filter(Boolean).reduce((sum,value)=>
    sum+String(value).trim().split(/\n+/).reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/38)),0)+2,0);
  for(let i=0;i<items.length;) {
    let end=i,cost=0;
    while(end<items.length&&end-i<perPage) {
      const next=lineCost(items[end]);
      if(type==='plan'&&end>i&&cost+next>54)break;
      cost+=next;end++;
    }
    pages.push(items.slice(i,end).map((s,j)=>article(s,i+j)).join(''));i=end;
  }
  if(!pages.length) pages.push('');
  if(type==='plan'&&content.notes) pages[pages.length-1]+=notes('Practice notes',content.notes);
  sheet.innerHTML=pages.map((body,i)=>'<div class="print-page print-format-'+options.format+'">'+header+body+footer+'</div>').join('');
  await Promise.all([...sheet.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
  window.print();
}
function downloadSvg(diagram,name,png) {
  const blob=new Blob([rinkSvg(diagram)],{type:'image/svg+xml;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  const filename=(name||'kings-drill').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'')||'kings-drill';
  const save=(href,ext)=>{link.href=href;link.download=filename+'.'+ext;link.click();};
  if(!png) {save(url,'svg');setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
  const image=new Image();
  image.onload=()=>{
    const canvas=document.createElement('canvas');canvas.width=image.width||1000;canvas.height=image.height||600;
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    canvas.toBlob(result=>{if(result){const u=URL.createObjectURL(result);save(u,'png');setTimeout(()=>URL.revokeObjectURL(u),1000);}URL.revokeObjectURL(url);},'image/png');
  };
  image.onerror=()=>{URL.revokeObjectURL(url);message('Could not export this diagram.',true);};
  image.src=url;
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function initialize() {
  const api=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'kha-drill-only-unused'}});
  const form=document.querySelector('[data-drill-login]');
  const logout=document.querySelector('[data-drill-logout]');
  let token=sessionStorage.getItem('kha-drill-only-token');
  const reset=()=>{sessionStorage.removeItem('kha-drill-only-token');location.reload();};
  const actions={kha_list_practice_items:'list',kha_save_practice_item:'save',kha_delete_practice_item:'delete'};
  client={rpc:async(name,args)=>{
    if(!actions[name]||args.p_kind!=='drill')return {error:{message:'Drills only'}};
    const response=await api.rpc('kha_drill_only_action',{p_token:token,p_action:actions[name],p_args:args});
    if(response.error?.code==='28000') {dirty=false;reset();}
    return response;
  }};
  async function enter(){
    practiceAccess={is_admin:false,is_head_coach:false,delete_version:3};
    await refresh();shell();form.hidden=true;access.hidden=true;root.hidden=false;logout.hidden=false;
  }
  logout.onclick=async()=>{if(dirty&&!confirm('Discard unsaved changes and sign out?'))return;const response=await api.rpc('kha_drill_only_action',{p_token:token,p_action:'logout',p_args:{}});if(response.error&&response.error.code!=='28000'){message('Could not sign out. Try again.',true);return;}dirty=false;reset();};
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('button');button.disabled=true;
    try {
      const {data,error}=await api.rpc('kha_drill_only_login',{p_username:form.elements.username.value,p_password:form.elements.password.value});
      form.elements.password.value='';
      if(error||!data?.ok){access.textContent='Login failed. Check your details or try again later.';return;}
      token=data.token;sessionStorage.setItem('kha-drill-only-token',token);await enter();
    } catch {access.textContent='Unable to sign in. Please try again.';} finally {button.disabled=false;}
  };
  if(token){try{await enter();return;}catch{sessionStorage.removeItem('kha-drill-only-token');token=null;}}
  form.hidden=false;access.textContent='Sign in to your personal Drill Maker.';
}
initialize().catch(()=>{access.textContent='Drill Maker could not start. Please reload.';});
