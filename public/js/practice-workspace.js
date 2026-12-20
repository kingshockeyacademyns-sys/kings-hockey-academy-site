import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mountRink, rinkSvg, rinkLayouts, composeRink, nextDrillNumber, printRinkZones } from './practice-rink.js?v=36';

const kind = document.body.dataset.practiceTool;
const root = document.querySelector('[data-practice-workspace]');
const access = document.querySelector('[data-practice-access]');
const isDrill = kind === 'drill';
const title = isDrill ? 'Drill Maker' : 'Practice Planner';
const plural = isDrill ? 'drills' : 'practice plans';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = v => structuredClone(v);
const ages = ['All ages','U9','U11','U13','U15','U18'];
const teams = ['Academy / unassigned','Nova Scotia Kings','Nova Scotia Vipers','Quebec Predators','Montreal Sentinels'];
const skills = ['General','Skating','Puck control','Passing','Shooting','Defence','Goalie','Small area games','Conditioning'];
const stationLayouts={thirds:'Three zones',quarters:'Four quarters',five:'Five areas · four end zones + center ice',six:'Six areas',halves:'Two halves',
  leftHalf:'Left half + two quarters',rightHalf:'Two quarters + right half'};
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
function planStationGroup(group,slots) {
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
let filter='', archiveView=false, skillFilter='All skills', ageFilter='All ages';
let templatesOnly=false;
const message = (text,error=false) => {
  const box=root.querySelector('[data-message]');
  if(!box) return;
  box.textContent=text;box.classList.toggle('is-error',error);box.hidden=!text;
};
const fresh = () => isDrill
  ? {title:'',age:'All ages',skill:'General',minutes:10,setup:'',description:'',diagram:{surface:'full',shapes:[]}}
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
  root.innerHTML='<section class="dashboard-banner"><div><p class="dashboard-kicker">Kings Hockey Academy · Private tools</p><h1>'+(isDrill?'Drill <em>Maker.</em>':'Practice <em>Planner.</em>')+'</h1><p>'+(isDrill?'Draw, save and reuse Kings hockey drills.':'Build a timed practice using your saved Kings drills.')+'</p></div><div class="practice-actions"><button type="button" class="dashboard-refresh" data-new>New '+(isDrill?'drill':'practice')+' +</button>'+(isDrill?'<button type="button" data-new-combined>Combine drills</button>':'')+'</div></section>'+
    '<nav class="practice-tabs" aria-label="Practice tools"><a href="admin-practice-planner.html" '+(!isDrill?'aria-current="page"':'')+'>Practice Planner</a><a href="admin-drill-maker.html" '+(isDrill?'aria-current="page"':'')+'>Drill Maker</a></nav>'+
    '<p class="practice-message" data-message role="status" hidden></p><section class="practice-editor" data-editor hidden></section>'+
    '<section class="practice-library"><div class="practice-heading"><div><p class="dashboard-kicker">Library</p><h2>Saved '+plural+'</h2></div></div>'+
    '<div class="practice-filters"><label>Search<input type="search" data-search placeholder="Search by name"></label><label>Show<select data-archive-view><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select></label></div>'+
    (isDrill?'<label class="practice-template-check"><input type="checkbox" data-templates> Templates only</label>':'')+'<div data-library></div></section>';
  root.querySelector('[data-new]').onclick=()=>openEditor();
  root.querySelector('[data-new-combined]')?.addEventListener('click',()=>{if(openEditor())openComposer();});
  root.querySelector('[data-search]').oninput=e=>{filter=e.target.value.toLowerCase();renderLibrary();};
  root.querySelector('[data-archive-view]').onchange=e=>{archiveView=e.target.value;renderLibrary();};
  root.querySelector('[data-templates]')?.addEventListener('change',e=>{templatesOnly=e.target.checked;renderLibrary();});
  root.querySelector('[data-library]').onclick=async e=>{
    const b=e.target.closest('button[data-open],button[data-archive],button[data-print],button[data-duplicate],button[data-delete]');
    if(!b) return;
    const item=items.find(i=>i.id===(b.dataset.open||b.dataset.archive||b.dataset.print||b.dataset.duplicate||b.dataset.delete));
    if(!item) return;
    if(b.dataset.open) openEditor(item);
    else if(b.dataset.duplicate) openEditor(item,true);
    else if(b.dataset.print) printItem(item.title,item.content,kind);
    else if(b.dataset.delete) await deleteItem(item);
    else await archive(item);
  };
  renderLibrary();
}
function renderLibrary() {
  const host=root.querySelector('[data-library]');
  const rows=items.filter(i=>(!templatesOnly||i.content?.template)&&(archiveView==='all'||(archiveView==='archived'?i.archived:!i.archived)) &&
    [i.title,i.content?.age,i.content?.skill,i.content?.team].some(v=>String(v||'').toLowerCase().includes(filter)));
  host.innerHTML=rows.length?rows.map(i=>{
    const c=i.content||{};
    const subtitle=isDrill?[c.age,c.skill,c.minutes?c.minutes+' min':'']: [c.team,c.age,c.date,c.minutes?c.minutes+' min':''];
    return '<article class="practice-library-card"><div><small>'+esc(subtitle.filter(Boolean).join(' · '))+(c.template?' · Template':'')+(i.archived?' · Archived':'')+'</small><h3>'+esc(i.title)+'</h3></div>'+
      '<div class="practice-actions"><button type="button" data-open="'+esc(i.id)+'">Open</button><button type="button" data-duplicate="'+esc(i.id)+'">Duplicate</button><button type="button" data-print="'+esc(i.id)+'">Print</button><button type="button" data-archive="'+esc(i.id)+'">'+(i.archived?'Restore':'Archive')+'</button><button type="button" class="practice-delete" data-delete="'+esc(i.id)+'">Delete permanently</button></div></article>';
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
  const isOpen=editing?.id===item.id;
  const warning=isDrill?'Existing practice plans keep their saved copies of this drill.':'The plan and its saved version history will be removed.';
  if(!window.confirm('Permanently delete "'+item.title+'"?\n\n'+warning+
    (isDrill?' The drill and its version history will be removed from the library.':'')+
    (isOpen&&dirty?' Unsaved edits to this item will also be lost.':'')+'\n\nThis cannot be undone.')) return;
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
    renderLibrary();message('Deleted permanently.');
  } catch(e) {
    message(e?.code==='40001'?'This item changed or was already deleted. Reload the page.':
      e?.code==='PGRST202'?'Deletion is waiting for the Supabase database update.':
      'Could not delete this item. Reload and try again.',true);
  } finally {saving=false;}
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
  if(isDrill) draft.template=!!form.querySelector('[data-template]')?.checked;
}
function renderEditor() {
  const host=root.querySelector('[data-editor]');
  if(!isDrill) {
    draft.stationGroups||=[];
    for(const slot of draft.slots||[]) slot.planKey||=crypto.randomUUID();
  }
  host.hidden=false;
  const common=field('Title','title',draft.title,'required maxlength="160" placeholder="'+(isDrill?'Drill name':'Practice name')+'"');
  const fields=isDrill
    ? select('Age group','age',ages,draft.age)+select('Skill focus','skill',skills,draft.skill)+field('Duration (minutes)','minutes',draft.minutes,'type="number" min="1" max="240" required')
    : select('Team','team',teams,draft.team)+select('Age group','age',ages,draft.age)+field('Date','date',draft.date,'type="date" required')+field('Available time (minutes)','minutes',draft.minutes,'type="number" min="1" max="480" required');
  host.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">'+(editing?'Edit saved item':'New draft')+'</p><h2>'+(editing?'Edit ':'New ')+(isDrill?'drill':'practice')+'</h2></div>'+
    '<button type="button" data-close>Close</button></div>'+
    '<form data-editor-form><div class="practice-fields">'+common+'<div class="practice-field-grid">'+fields+'</div>'+
    (isDrill?'<label class="practice-template-check"><input type="checkbox" data-template '+(draft.template?'checked':'')+'> Save as reusable template</label>':'')+'</div>'+
    (isDrill?'<section class="practice-section"><div class="practice-heading"><h3>Rink diagram</h3><button type="button" data-compose>Add saved drills to full rink</button></div><div class="practice-composer" data-composer hidden></div><div data-rink></div></section>'+area('Drill setup','setup',draft.setup,25000)+area('Instructions and coaching points','description',draft.description,25000)
      :'<section class="practice-section"><div class="practice-heading"><div><p class="dashboard-kicker">Practice timeline</p><h3>Drills & timing</h3></div><div class="practice-actions"><button type="button" data-pick>Add drill +</button><button type="button" data-plan-combine>Combine plan drills</button></div></div><div class="practice-time" data-time></div><div data-plan-groups></div><div class="practice-composer" data-plan-composer hidden></div><div data-slots></div><div class="practice-picker" data-picker hidden><label>Find a drill<input type="search" data-drill-search placeholder="Search drills"></label><label class="practice-template-check"><input type="checkbox" data-pick-templates> Templates only</label><div class="practice-field-grid">'+select('Skill','pickSkill',['All skills',...skills],skillFilter)+select('Age group','pickAge',['All ages',...ages.slice(1)],ageFilter)+'</div><div data-drill-results></div><div class="practice-actions"><a href="admin-drill-maker.html" target="_blank" rel="noopener">Open Drill Maker ↗</a><button type="button" data-refresh-drills>Refresh drills</button></div></div></section>'+area('Practice notes','notes',draft.notes))+
    '<div class="practice-actions"><button type="submit" class="dashboard-refresh">Save '+(isDrill?'drill':'practice')+'</button>'+
    '<button type="button" data-print-draft>Print / PDF</button>'+(isDrill?'<button type="button" data-svg>Download SVG</button><button type="button" data-png>Download PNG</button>':'')+
    (editing?'<button type="button" data-copy>Save as copy</button>':'')+'</div></form>'+
    (editing?.content?._versions?.length?'<details class="practice-versions"><summary>Saved versions</summary>'+editing.content._versions.map((v,i)=>
      '<div><span>'+esc(new Date(v.at).toLocaleString('en-CA',{timeZone:'America/Halifax'}))+' · '+esc(v.title)+'</span><button type="button" data-version="'+i+'">Restore to draft</button></div>').join('')+'</details>':'');
  const form=host.querySelector('form');
  const updateField=e=>{
    if(e.target.closest('[data-rink],[data-picker],[data-composer],[data-plan-composer]')) return;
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
    host.querySelector('[data-compose]').onclick=openComposer;
    rink=mountRink(host.querySelector('[data-rink]'),draft.diagram||{surface:'full',shapes:[]},diagram=>{draft.diagram=diagram;dirty=true;});
    host.querySelector('[data-svg]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,false);};
    host.querySelector('[data-png]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,true);};
  } else {
    renderSlots();
    host.querySelector('[data-plan-combine]').onclick=()=>openPlanComposer();
    host.querySelector('[data-pick]').onclick=()=>{
      const picker=host.querySelector('[data-picker]');picker.hidden=!picker.hidden;
      if(!picker.hidden) {renderPicker();picker.querySelector('input').focus();}
    };
    host.querySelector('[data-drill-search]').oninput=renderPicker;
    host.querySelector('[data-pick-templates]').onchange=renderPicker;
    host.querySelector('[name=pickSkill]').onchange=e=>{skillFilter=e.target.value;renderPicker();};
    host.querySelector('[name=pickAge]').onchange=e=>{ageFilter=e.target.value;renderPicker();};
    host.querySelector('[data-refresh-drills]').onclick=async()=>{
      try {drills=await list('drill');renderPicker();message('Drill list refreshed.');}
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
      '<div class="print-rink">'+rinkSvg(combined.diagram)+'</div><p>'+combined.members.length+' drills · '+combined.minutes+' min</p></article>';
  }).join('');
  host.querySelectorAll('[data-edit-group]').forEach(b=>b.onclick=()=>openPlanComposer(Number(b.dataset.editGroup)));
  host.querySelectorAll('[data-remove-group]').forEach(b=>b.onclick=()=>{draft.stationGroups.splice(Number(b.dataset.removeGroup),1);root.querySelector('[data-plan-composer]').hidden=true;dirty=true;renderPlanGroups();});
}
function openPlanComposer(index=null) {
  const panel=root.querySelector('[data-plan-composer]');if(!panel||!draft)return;
  if(!draft.slots?.length){message('Add drills to the practice timeline first.',true);return;}
  const existing=index===null?null:draft.stationGroups[index];
  panel.hidden=false;
  panel.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">Training plan</p><h3>Combine plan drills</h3></div><button type="button" data-close-group>Close</button></div>'+
    '<p>Choose drills from this timeline for each rink area. Their timing stays in the practice plan.</p>'+
    '<label>Block name<input data-group-title maxlength="160" value="'+esc(existing?.title||'Station block')+'"></label>'+
    '<label>Rink layout<select data-group-layout>'+Object.entries(stationLayouts).map(([k,v])=>'<option value="'+k+'" '+(k===(existing?.layout||'quarters')?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>'+
    '<div data-group-slots></div><div class="print-rink" data-group-preview></div><p role="status" data-group-status></p>'+
    '<button type="button" class="dashboard-refresh" data-apply-group>Save station block</button>';
  const layout=panel.querySelector('[data-group-layout]'),host=panel.querySelector('[data-group-slots]');
  const read=()=>({title:panel.querySelector('[data-group-title]').value.trim()||'Station block',layout:layout.value,
    assignments:[...host.querySelectorAll('[data-group-slot]')].map(row=>({key:row.querySelector('select').value,
      flipX:row.querySelector('[data-gx]').checked,flipY:row.querySelector('[data-gy]').checked}))});
  const preview=()=>{
    const group=read(),keys=group.assignments.map(a=>a.key).filter(Boolean),duplicate=new Set(keys).size!==keys.length;
    const combined=planStationGroup(group,draft.slots);
    panel.querySelector('[data-group-preview]').innerHTML=combined?rinkSvg(combined.diagram):'';
    panel.querySelector('[data-group-status]').textContent=duplicate?'Choose each timeline entry once.':combined?combined.members.length+' drills combined · '+combined.minutes+' min':'Choose drills to preview the full rink.';
    panel.querySelector('[data-apply-group]').disabled=!combined||duplicate||combined.diagram.shapes.length>250;
  };
  const suggest=()=>{
    const used=new Set((draft.stationGroups||[]).filter((_,i)=>i!==index).flatMap(g=>(g.assignments||[]).map(a=>a?.key).filter(Boolean)));
    const centerOf=d=>{
      const right=d.side==='right'||d.quarter?.includes('right');
      const bottom=d.part==='bottom'||d.quarter?.includes('bottom');
      return [(d.surface==='center'||d.surface==='centerHalf') ? 0.5 : right ? 0.75 : 0.25,
        ['quarter','zoneHalf','centerHalf'].includes(d.surface) ? (bottom ? 0.75 : 0.25) : 0.5];
    };
    const pairs=rinkLayouts[layout.value].flatMap(([,x,y,w,h],slot)=>draft.slots
      .filter(s=>!used.has(s.planKey)&&stationCompatible(s.diagram,layout.value,slot))
      .map(s=>{const [sx,sy]=centerOf(s.diagram);return {slot,key:s.planKey,distance:Math.hypot(sx-(x+w/2)/1000,sy-(y+h/2)/500)};}));
    const result=Array(rinkLayouts[layout.value].length).fill(null),taken=new Set();
    for(const p of pairs.sort((a,b)=>a.distance-b.distance)) if(!result[p.slot]&&!taken.has(p.key)) {
      result[p.slot]={key:p.key};taken.add(p.key);
    }
    return result;
  };
  const render=(saved)=> {
    saved=saved||suggest();
    host.innerHTML=rinkLayouts[layout.value].map(([label],slot)=>{
      const a=saved?.[slot]||{},used=new Set((draft.stationGroups||[]).filter((_,i)=>i!==index).flatMap(g=>(g.assignments||[]).map(v=>v?.key).filter(Boolean)));
      const choices=draft.slots.filter(s=>!used.has(s.planKey)&&stationCompatible(s.diagram,layout.value,slot));
      return '<div class="practice-compose-slot" data-group-slot><label>'+esc(label)+'<select><option value="">Empty area</option>'+
        choices.map(s=>'<option value="'+esc(s.planKey)+'" '+(s.planKey===a.key?'selected':'')+'>'+esc(s.title)+'</option>').join('')+'</select></label>'+
        '<label><input type="checkbox" data-gx '+(a.flipX?'checked':'')+'> Flip left/right</label><label><input type="checkbox" data-gy '+(a.flipY?'checked':'')+'> Flip top/bottom</label></div>';
    }).join('');preview();
  };
  layout.onchange=()=>render(null);host.onchange=preview;
  panel.querySelector('[data-close-group]').onclick=()=>{panel.hidden=true;};
  panel.querySelector('[data-apply-group]').onclick=()=>{
    const group=read();group.assignments=group.assignments.map(a=>a.key?a:null);
    if(index===null)draft.stationGroups.push(group);else draft.stationGroups[index]=group;
    dirty=true;panel.hidden=true;renderPlanGroups();message('Station block added to the practice draft. Save the practice to keep it.');
  };
  render(existing?.assignments);panel.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function openComposer() {
  const panel=root.querySelector('[data-composer]');if(!panel||!draft)return;
  syncFields();
  panel.hidden=false;
  const current=draft.diagram||{surface:'full',shapes:[]};
  const layout=current.surface==='half'?'halves':'quarters';
  panel.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">Full-ice diagram</p><h3>Combine saved drills</h3></div><button type="button" data-compose-close>Close</button></div>'+
    '<p>Choose a layout and a saved drill for each area. Drills are mirrored to match the rink markings when moved to the opposite side. Use the flip options to reverse them further.</p>'+
    '<p>In six-area layouts, quarter-rink drills retain their full size and may extend past the blue line. Use Half end zone for a drill confined to the end zone.</p>'+
    '<label>Layout<select data-layout>'+Object.entries({thirds:'Three zones',quarters:'Four quarters',five:'Five areas · four end zones + center ice',six:'Six areas · four end zones + split center ice',halves:'Two halves',leftHalf:'Left half + two quarters',rightHalf:'Two quarters + right half'}).map(([v,l])=>'<option value="'+v+'" '+(v===layout?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
    (current.surface==='full'&&current.shapes?.length?'<label class="practice-template-check"><input type="checkbox" data-keep-current checked> Keep current full-rink drawings</label>':'')+
    '<div data-compose-slots></div><div class="print-rink" data-compose-preview></div><p data-compose-status role="status"></p>'+
    '<button type="button" class="dashboard-refresh" data-compose-apply>Use combined diagram</button>';
  const layoutSelect=panel.querySelector('[data-layout]'),slotHost=panel.querySelector('[data-compose-slots]');
  function readEntries() {
    return [...slotHost.querySelectorAll('[data-compose-slot]')].flatMap((row,slot)=>{
      const id=row.querySelector('[data-source]').value;
      const source=id==='current'?{title:draft.title,content:draft}:drills.find(d=>d.id===id);
      const diagram=id==='current'?current:source?.content?.diagram;
      return diagram?[{slot,diagram,title:source?.title||'Current draft',setup:source?.content?.setup||'',description:source?.content?.description||'',flipX:row.querySelector('[data-flip-x]').checked,flipY:row.querySelector('[data-flip-y]').checked}]:[];
    });
  }
  function preview() {
    const entries=readEntries(),keep=!!panel.querySelector('[data-keep-current]')?.checked;
    const combined=composeRink(layoutSelect.value,entries,keep?current:null);
    panel.querySelector('[data-compose-preview]').innerHTML=rinkSvg(combined);
    const over=combined.shapes.length>250;
    panel.querySelector('[data-compose-status]').textContent=over?'Too many objects. Choose fewer drills.':entries.length+' / '+rinkLayouts[layoutSelect.value].length+' areas filled';
    panel.querySelector('[data-compose-apply]').disabled=!entries.length||over;
    return combined;
  }
  function renderSlots() {
    const slots=rinkLayouts[layoutSelect.value];
    slotHost.innerHTML=slots.map(([label,x,y,w,h,areaType],i)=>{
      const surface=areaType||(h===250?'quarter':'half');
      const allowed=surface==='zoneHalf'?['zoneHalf','quarter']:surface==='centerHalf'?['centerHalf','center']:[surface];
      const sources=drills.filter(d=>!d.archived&&allowed.includes(d.content?.diagram?.surface));
      const currentMatches=allowed.includes(current.surface);
      const quarter=(y?'bottom':'top')+'-'+(x?'right':'left');
      const currentSlot=currentMatches&&(surface==='center'?true:surface==='centerHalf'?(current.surface==='center'||(current.part||'top')===(y?'bottom':'top')):
        surface==='zoneHalf'?(current.surface==='quarter'?(current.quarter||'top-left')===quarter:(current.side||'left')===(x?'right':'left')&&(current.part||'top')===(y?'bottom':'top')):
        surface==='quarter'?(current.quarter||'top-left')===quarter:(current.side||'left')===(x?'right':'left'));
      return '<div class="practice-compose-slot" data-compose-slot><label>'+esc(label)+'<select data-source><option value="">Choose drill</option>'+
        (currentMatches?'<option value="current" '+(currentSlot?'selected':'')+'>Current draft</option>':'')+
        sources.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.title)+'</option>').join('')+'</select></label>'+
        '<label><input type="checkbox" data-flip-x> Flip left/right</label><label><input type="checkbox" data-flip-y> Flip top/bottom</label></div>';
    }).join('');
    preview();
  }
  layoutSelect.onchange=renderSlots;
  panel.onchange=e=>{if(e.target!==layoutSelect)preview();};
  panel.querySelector('[data-compose-close]').onclick=()=>{panel.hidden=true;};
  panel.querySelector('[data-compose-apply]').onclick=()=>{
    const combined=preview(),entries=readEntries();if(!entries.length||combined.shapes.length>250)return;
    const keep=!!panel.querySelector('[data-keep-current]')?.checked;
    let number=nextDrillNumber(keep?current:null);
    let setupNumber=number;
    const setups=entries.sort((a,b)=>a.slot-b.slot).map(e=>{const n=setupNumber++;return e.setup?'Drill '+n+': '+e.title+'\n'+e.setup:'';}).filter(Boolean);
    const explanations=entries.sort((a,b)=>a.slot-b.slot).map(e=>'Drill '+(number++)+': '+e.title+(e.description?'\n'+e.description:''));
    syncFields();
    if(editing) {draft.title=(draft.title+' – full rink').slice(0,160);editing=null;delete draft._versions;}
    if(!draft.title)draft.title='Combined full-rink drill';
    draft.description=[keep?draft.description:'',...explanations].filter(Boolean).join('\n\n');
    draft.setup=[keep?draft.setup:'',...setups].filter(Boolean).join('\n\n');
    draft.diagram=combined;dirty=true;renderEditor();message('Combined diagram and numbered explanations are ready. Save as a new drill.');
  };
  renderSlots();panel.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function closeEditor() {
  if(dirty && !window.confirm('Discard your unsaved changes?')) return;
  root.querySelector('[data-editor]').hidden=true;draft=null;editing=null;dirty=false;rink=null;message('');
}
function updateTime() {
  const total=draft.slots.reduce((sum,s)=>sum+Number(s.minutes||0),0);
  const time=root.querySelector('[data-time]');
  const percent=Math.min(100,Math.max(0,total/Math.max(1,draft.minutes)*100));
  time.innerHTML='<span>'+total+' / '+draft.minutes+' minutes · '+(total>draft.minutes?(total-draft.minutes)+' over':(draft.minutes-total)+' remaining')+'</span><div class="practice-time-track" aria-hidden="true"><i style="width:'+percent+'%"></i></div>';
  time.classList.toggle('is-over',total>draft.minutes);
}
function renderSlots() {
  const host=root.querySelector('[data-slots]');
  updateTime();
  renderPlanGroups();
  const time=root.querySelector('[data-time]');
  host.innerHTML=draft.slots.length?draft.slots.map((s,i)=>
    '<article class="practice-slot"><div class="practice-heading"><div><small>Drill '+(i+1)+' · '+esc(s.skill)+'</small><h3>'+esc(s.title)+'</h3></div>'+
    '<label class="slot-minutes">Minutes<input type="number" min="1" max="240" value="'+esc(s.minutes)+'" data-minutes="'+i+'"></label></div>'+
    '<details class="practice-slot-preview"><summary>Rink diagram</summary>'+rinkSvg(s.diagram||{surface:'full',shapes:[]})+'</details>'+
    (s.setup?'<details class="practice-slot-preview"><summary>Drill setup</summary><p class="print-notes">'+esc(s.setup)+'</p></details>':'')+
    '<label>Practice notes<textarea rows="2" maxlength="2000" data-slot-note="'+i+'">'+esc(s.notes||'')+'</textarea></label>'+
    '<div class="practice-actions"><button type="button" data-up="'+i+'" '+(i===0?'disabled':'')+'>Move up</button><button type="button" data-down="'+i+'" '+(i===draft.slots.length-1?'disabled':'')+'>Move down</button><button type="button" data-remove-slot="'+i+'">Remove</button></div></article>'
  ).join(''):'<p class="practice-empty">Add a saved drill to start your timeline.</p>';
  host.oninput=e=>{
    if(e.target.dataset.minutes!==undefined) {
      draft.slots[Number(e.target.dataset.minutes)].minutes=Number(e.target.value);
      updateTime();dirty=true;
    }
    if(e.target.dataset.slotNote!==undefined) {draft.slots[Number(e.target.dataset.slotNote)].notes=e.target.value;dirty=true;}
  };
  host.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.up!==undefined) {const i=Number(b.dataset.up);[draft.slots[i-1],draft.slots[i]]=[draft.slots[i],draft.slots[i-1]];}
    else if(b.dataset.down!==undefined) {const i=Number(b.dataset.down);[draft.slots[i+1],draft.slots[i]]=[draft.slots[i],draft.slots[i+1]];}
    else if(b.dataset.removeSlot!==undefined) {
      const [removed]=draft.slots.splice(Number(b.dataset.removeSlot),1);
      for(const g of draft.stationGroups||[]) g.assignments=g.assignments.map(a=>a?.key===removed?.planKey?null:a);
      draft.stationGroups=(draft.stationGroups||[]).filter(g=>g.assignments.some(Boolean));
    }
    else return;
    dirty=true;renderSlots();
  };
}
function renderPicker() {
  const host=root.querySelector('[data-drill-results]');
  const q=root.querySelector('[data-drill-search]').value.trim().toLowerCase();
  const templates=root.querySelector('[data-pick-templates]').checked;
  const rows=drills.filter(d=>!d.archived && (!templates||d.content.template) && d.title.toLowerCase().includes(q) &&
    (skillFilter==='All skills'||d.content.skill===skillFilter) &&
    (ageFilter==='All ages'||d.content.age==='All ages'||d.content.age===ageFilter));
  host.innerHTML=rows.length?rows.map(d=>'<button type="button" class="drill-pick" data-add="'+esc(d.id)+'"><strong>'+esc(d.title)+'</strong><small>'+esc(d.content.skill)+' · '+esc(d.content.age)+' · '+esc(d.content.minutes)+' min</small><span>+</span></button>').join('')
    :'<p class="practice-empty">No matching drills. Create a drill in Drill Maker first.</p>';
  host.onclick=e=>{
    const b=e.target.closest('[data-add]');if(!b)return;
    const d=drills.find(x=>x.id===b.dataset.add);if(!d||draft.slots.length>=40)return;
    draft.slots.push({planKey:crypto.randomUUID(),drill_id:d.id,title:d.title,skill:d.content.skill,minutes:d.content.minutes||10,diagram:clone(d.content.diagram),setup:d.content.setup||'',description:d.content.description||'',notes:''});
    dirty=true;renderSlots();message('Drill added to the practice.');
  };
}
async function saveDraft(asCopy) {
  if(saving||!draft)return;
  if(!isDrill && (!draft.slots.length || draft.slots.some(s=>!Number.isInteger(s.minutes)||s.minutes<1||s.minutes>240))) {
    message('Add at least one drill and enter valid drill times.',true);return;
  }
  if(!isDrill && draft.slots.reduce((n,s)=>n+s.minutes,0)>draft.minutes) {message('The drills exceed the available practice time. Adjust the times before saving.',true);return;}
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
function printItem(name,content,type) {
  const dialog=document.createElement('dialog');
  dialog.className='practice-print-options';
  dialog.innerHTML='<form><h2>Print layout</h2><p>Choose a Kings print sheet for your '+(type==='drill'?'drill':'practice plan')+'.</p>'+
    '<label>Sheet format<select name="format"><option value="detailed">Full detail · one drill per page</option><option value="two">Compact · two drills per page</option><option value="three">Compact · three drills per page</option><option value="stations">Rink and station notes</option></select></label>'+
    '<label data-zone-options hidden>Rink divisions<select name="zones"><option value="3">Three zones</option><option value="4" selected>Four zones</option><option value="5">Five zones</option><option value="6">Six zones</option><option value="lanes">Three lanes</option></select></label>'+
    '<label class="practice-template-check"><input type="checkbox" name="writing" checked> Include space for handwritten notes</label>'+
    '<div class="practice-actions"><button type="submit" class="dashboard-refresh">Print / PDF</button><button type="button" data-cancel>Cancel</button></div></form>';
  document.body.appendChild(dialog);
  const form=dialog.querySelector('form'),zoneOptions=dialog.querySelector('[data-zone-options]');
  if(type==='plan'&&content.stationGroups?.length) {form.elements.format.value='stations';zoneOptions.hidden=false;}
  form.elements.format.onchange=()=>{zoneOptions.hidden=form.elements.format.value!=='stations';};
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
  const diagram=(d,zones)=>d?'<div class="print-rink">'+(zones?rinkSvg(d).replace('<g data-rink-shapes="">',printRinkZones(d,zones)+'<g data-rink-shapes="">'):rinkSvg(d))+'</div>':'';
  const notes=(label,value)=>value?'<section><h3>'+label+'</h3><p class="print-notes">'+esc(value)+'</p></section>':'';
  const teamLogos={'Nova Scotia Kings':'nova-scotia-kings.png','Nova Scotia Vipers':'nova-scotia-vipers.png','Quebec Predators':'quebec-predators-transparent.png','Montreal Sentinels':'montreal-sentinels-transparent.png'};
  const teamLogo=type==='plan'?teamLogos[content.team]:null;
  const printDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'long',day:'numeric'}).format(new Date());
  const printYear=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric'}).format(new Date());
  const header='<header class="print-header"><img class="print-academy-logo" src="assets/kha-email-logo.png" alt="Kings Hockey Academy"><div><p class="print-kicker">Kings Hockey Academy · '+(type==='drill'?'Drill sheet':'Practice plan')+'</p><p class="print-contact">kingshockeyacademyns@gmail.com · kingshockeyacademy.ca</p><h1>'+esc(name)+'</h1><p>'+[content.team,content.age,content.date?'Practice date: '+content.date:'',content.minutes?content.minutes+' min':''].filter(Boolean).map(esc).join(' · ')+'</p><p class="print-date">Printed '+esc(printDate)+'</p></div>'+
    (teamLogo?'<img class="print-team-logo" src="assets/'+teamLogo+'" alt="'+esc(content.team)+'">':'')+'</header>';
  const footer='<footer class="print-footer"><strong>© '+esc(printYear)+' Kings Hockey Nova Scotia. All rights reserved.</strong><br>Kings Hockey Nova Scotia is the official rights holder of Kings Hockey Academy. The academy name and logo may not be reproduced without permission.</footer>';
  const ruled=()=>'<div class="print-rule-space">'+Array.from({length:3},()=>'<div></div>').join('')+'</div>';
  const writing=label=>options.writing?'<div class="print-writing"><span>'+label+'</span>'+ruled()+'</div>':'';
  let elapsed=0;
  let items=type==='drill'?[{...content,title:name}]:(content.slots||[]).map(s=>{
    const start=elapsed;elapsed+=Number(s.minutes)||0;return {...s,range:'Minutes '+start+'–'+elapsed};
  });
  if(type==='plan'&&content.stationGroups?.length) {
    const groups=content.stationGroups.map(g=>({...planStationGroup(g,items),layout:g.layout})).filter(g=>g.members?.length);
    const byKey=new Map(groups.flatMap(g=>g.members.map(m=>[m.item.planKey,g]))),emitted=new Set();
    items=items.flatMap(s=>{
      const group=byKey.get(s.planKey);if(!group)return [s];
      if(emitted.has(group))return [];
      emitted.add(group);return [{...group,groupLayout:group.layout,range:'Combined station block'}];
    });
  }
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
    const station=options.format==='stations';
    const compact=options.format==='two'||options.format==='three';
    const count=options.zones==='lanes'?3:Number(options.zones);
    const fits=value=>{const parts=splitStations(value);return parts&&[...parts.keys()].every(n=>n>=1&&n<=count);};
    const setup=station&&fits(s.setup)?'':s.setup,description=station&&fits(s.description)?'':s.description;
    const compactText=value=>compact?String(value||'').replace(/\n\s*\n/g,'\n'):value;
    return '<article class="print-drill">'+(s.range?'<p class="print-kicker">'+esc(s.range)+'</p>':'')+
      (type==='plan'?'<h2>'+(i+1)+'. '+esc(s.title)+' · '+esc(s.minutes)+' min</h2>':
        compactCount>1?'<h2>Drill '+(i+1)+(s.blank?' · __________________': ' · '+esc(s.title))+'</h2>':'')+
      '<div class="print-drill-body">'+diagram(s.diagram,station?options.zones:null)+'<div class="print-text">'+notes('Drill setup',compactText(setup))+
      notes('Instructions and coaching points',compactText(description))+notes('Practice notes',compactText(s.notes))+(compact?writing('Notes'):'')+'</div></div>'+
      (station?stationNotes(s):compact?'':writing('Notes'))+'</article>';
  };
  const perPage=options.format==='two'?2:options.format==='three'?3:1;
  const pages=[];
  if(type==='plan'&&options.format==='stations') {
    const count=options.zones==='lanes'?3:Number(options.zones);
    const layout=options.zones==='6'?'six':options.zones==='5'?'five':options.zones==='4'?'quarters':options.zones==='3'?'thirds':null;
    const compatible=(d,slot)=>{
      if(!d||!layout)return false;
      if(layout==='six') return [2,3].includes(slot)?d.surface==='centerHalf':['quarter','zoneHalf'].includes(d.surface);
      if(layout==='five') return slot===2?d.surface==='center':['quarter','zoneHalf'].includes(d.surface);
      if(layout==='quarters') return d.surface==='quarter';
      return slot===1?d.surface==='center':d.surface==='zone';
    };
    const preference=(d)=>{
      if(d?.surface==='quarter') {
        const q=d.quarter||'top-left';
        if(layout==='six') return ({'top-left':0,'bottom-left':1,'top-right':4,'bottom-right':5})[q];
        if(layout==='five') return ({'top-left':0,'bottom-left':1,'top-right':3,'bottom-right':4})[q];
        return ({'top-left':0,'top-right':1,'bottom-left':2,'bottom-right':3})[q];
      }
      if(d?.surface==='centerHalf')return d.part==='bottom'?3:2;
      if(d?.surface==='zoneHalf')return (d.side==='right'?(layout==='five'?3:4):0)+(d.part==='bottom'?1:0);
      if(d?.surface==='zone')return d.side==='right'?2:0;
      if(d?.surface==='center')return layout==='five'?2:1;
      return undefined;
    };
    const stationGrid=(assigned)=>'<div class="print-stations">'+Array.from({length:count},(_,slot)=>{
      const a=assigned[slot],s=a?.item;
      return '<section><h3>Station '+(slot+1)+(s?' · '+esc(s.title):'')+'</h3>'+
        (s?'<p class="print-kicker">'+esc(s.range||'')+' · '+esc(s.minutes)+' min</p>':'')+
        (s&&!a.placed?diagram(s.diagram):'')+
        (s?notes('Setup',s.setup)+notes('Coaching points',s.description)+notes('Practice notes',s.notes):'')+
        (options.writing?ruled():'')+'</section>';
    }).join('')+'</div>';
    for(let i=0;i<items.length;) {
      const first=items[i],d=first.diagram;
      if(first.groupLayout) {
        const zone=({six:'6',five:'5',quarters:'4',thirds:'3'})[first.groupLayout];
        pages.push('<article class="print-drill"><p class="print-kicker">Combined station block · '+esc(first.minutes)+' min</p><h2>'+esc(first.title)+'</h2>'+
          diagram(d,zone)+'<div class="print-stations">'+first.members.map((m,n)=>
            '<section><h3>Station '+(n+1)+' · '+esc(m.item.title)+'</h3>'+
            notes('Setup',m.item.setup)+notes('Coaching points',m.item.description)+notes('Practice notes',m.item.notes)+
            (options.writing?ruled():'')+'</section>').join('')+'</div></article>');
        i++;continue;
      }
      // A saved full-rink combination already has its own station positions.
      if(d?.surface==='full'&&((d.shapes||[]).some(o=>o.type==='slotLabel')||splitStations(first.description)||splitStations(first.setup))) {
        pages.push(article(first,i));i++;continue;
      }
      if(d?.surface==='full') {
        const assigned=[{item:first,placed:true}];
        pages.push(diagram(d,options.zones)+stationGrid(assigned));i++;continue;
      }
      const batch=[];
      while(i<items.length&&batch.length<count&&!items[i].groupLayout&&items[i].diagram?.surface!=='full') batch.push(items[i++]);
      const assigned=Array(count).fill(null),remaining=[];
      for(const item of batch) {
        const preferred=preference(item.diagram);
        const slots=Array.from({length:count},(_,n)=>n).filter(n=>!assigned[n]&&compatible(item.diagram,n));
        const slot=slots.includes(preferred)?preferred:slots[0];
        if(slot===undefined)remaining.push(item);else assigned[slot]={item,placed:true};
      }
      for(const item of remaining) assigned[assigned.findIndex(a=>!a)]={item,placed:false};
      const entries=assigned.flatMap((a,slot)=>a?.placed?[{slot,diagram:a.item.diagram}]:[]);
      const combined=entries.length?composeRink(layout,entries):{surface:'full',shapes:[]};
      combined.shapes=combined.shapes.filter(o=>o.type!=='slotLabel');
      pages.push(diagram(combined,options.zones)+stationGrid(assigned));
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
  client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session},error}=await client.auth.getSession();
  if(error) throw error;
  if(!session) {location.replace('parent-account.html');return;}
  await refresh();
  shell();access.hidden=true;root.hidden=false;
  const requested=new URLSearchParams(location.search).get('id');
  if(requested) {const item=items.find(i=>i.id===requested);if(item)openEditor(item);else message('This item was not found.',true);}
}
initialize().catch(()=>{access.textContent='Administrator access is required, or the workspace could not be loaded. Please reload.';});
