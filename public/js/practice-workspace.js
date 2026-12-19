import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mountRink, rinkSvg } from './practice-rink.js?v=10';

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
const options = (values, selected) => values.map(v=>'<option'+(v===selected?' selected':'')+'>'+esc(v)+'</option>').join('');
const field = (label,name,value,attrs='') => '<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
const select = (label,name,values,value) => '<label>'+label+'<select name="'+name+'">'+options(values,value)+'</select></label>';
const area = (label,name,value) => '<label>'+label+'<textarea name="'+name+'" rows="3" maxlength="5000">'+esc(value)+'</textarea></label>';
const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const p = t=>parts.find(x=>x.type===t).value;
  return p('year')+'-'+p('month')+'-'+p('day');
};
let client, items=[], drills=[], draft=null, editing=null, rink=null, dirty=false, saving=false;
let filter='', archiveView=false, skillFilter='All skills', ageFilter='All ages';
const message = (text,error=false) => {
  const box=root.querySelector('[data-message]');
  if(!box) return;
  box.textContent=text;box.classList.toggle('is-error',error);box.hidden=!text;
};
const fresh = () => isDrill
  ? {title:'',age:'All ages',skill:'General',minutes:10,description:'',diagram:{surface:'full',shapes:[]}}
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
  root.innerHTML='<section class="dashboard-banner"><div><p class="dashboard-kicker">Kings Hockey Academy · Private tools</p><h1>'+(isDrill?'Drill <em>Maker.</em>':'Practice <em>Planner.</em>')+'</h1><p>'+(isDrill?'Draw, save and reuse Kings hockey drills.':'Build a timed practice using your saved Kings drills.')+'</p></div><button type="button" class="dashboard-refresh" data-new>New '+(isDrill?'drill':'practice')+' +</button></section>'+
    '<nav class="practice-tabs" aria-label="Practice tools"><a href="admin-practice-planner.html" '+(!isDrill?'aria-current="page"':'')+'>Practice Planner</a><a href="admin-drill-maker.html" '+(isDrill?'aria-current="page"':'')+'>Drill Maker</a></nav>'+
    '<p class="practice-message" data-message role="status" hidden></p><section class="practice-editor" data-editor hidden></section>'+
    '<section class="practice-library"><div class="practice-heading"><div><p class="dashboard-kicker">Library</p><h2>Saved '+plural+'</h2></div></div>'+
    '<div class="practice-filters"><label>Search<input type="search" data-search placeholder="Search by name"></label><label>Show<select data-archive-view><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select></label></div><div data-library></div></section>';
  root.querySelector('[data-new]').onclick=()=>openEditor();
  root.querySelector('[data-search]').oninput=e=>{filter=e.target.value.toLowerCase();renderLibrary();};
  root.querySelector('[data-archive-view]').onchange=e=>{archiveView=e.target.value;renderLibrary();};
  root.querySelector('[data-library]').onclick=async e=>{
    const b=e.target.closest('button[data-open],button[data-archive],button[data-print]');
    if(!b) return;
    const item=items.find(i=>i.id===(b.dataset.open||b.dataset.archive||b.dataset.print));
    if(!item) return;
    if(b.dataset.open) openEditor(item);
    else if(b.dataset.print) printItem(item.title,item.content,kind);
    else await archive(item);
  };
  renderLibrary();
}
function renderLibrary() {
  const host=root.querySelector('[data-library]');
  const rows=items.filter(i=>(archiveView==='all'||(archiveView==='archived'?i.archived:!i.archived)) &&
    [i.title,i.content?.age,i.content?.skill,i.content?.team].some(v=>String(v||'').toLowerCase().includes(filter)));
  host.innerHTML=rows.length?rows.map(i=>{
    const c=i.content||{};
    const subtitle=isDrill?[c.age,c.skill,c.minutes?c.minutes+' min':'']: [c.team,c.age,c.date,c.minutes?c.minutes+' min':''];
    return '<article class="practice-library-card"><div><small>'+esc(subtitle.filter(Boolean).join(' · '))+(i.archived?' · Archived':'')+'</small><h3>'+esc(i.title)+'</h3></div>'+
      '<div class="practice-actions"><button type="button" data-open="'+esc(i.id)+'">Open</button><button type="button" data-print="'+esc(i.id)+'">Print</button><button type="button" data-archive="'+esc(i.id)+'">'+(i.archived?'Restore':'Archive')+'</button></div></article>';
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
function openEditor(item=null) {
  if(dirty && !window.confirm('Discard your unsaved changes?')) return;
  editing=item;draft=item?{...clone(item.content),title:item.title}:fresh();
  if(!isDrill && !Array.isArray(draft.slots)) draft.slots=[];
  dirty=false;message('');renderEditor();
  root.querySelector('[data-editor]').scrollIntoView({behavior:'smooth',block:'start'});
}
function syncFields() {
  const form=root.querySelector('[data-editor-form]');
  if(!form||!draft) return;
  for(const [key,value] of new FormData(form)) {
    if(!['title','team','age','date','minutes','notes','skill','description'].includes(key)) continue;
    if(key==='minutes') draft[key]=Number(value);
    else draft[key]=String(value);
  }
}
function renderEditor() {
  const host=root.querySelector('[data-editor]');
  host.hidden=false;
  const common=field('Title','title',draft.title,'required maxlength="160" placeholder="'+(isDrill?'Drill name':'Practice name')+'"');
  const fields=isDrill
    ? select('Age group','age',ages,draft.age)+select('Skill focus','skill',skills,draft.skill)+field('Duration (minutes)','minutes',draft.minutes,'type="number" min="1" max="240" required')
    : select('Team','team',teams,draft.team)+select('Age group','age',ages,draft.age)+field('Date','date',draft.date,'type="date" required')+field('Available time (minutes)','minutes',draft.minutes,'type="number" min="1" max="480" required');
  host.innerHTML='<div class="practice-heading"><div><p class="dashboard-kicker">'+(editing?'Edit saved item':'New draft')+'</p><h2>'+(editing?'Edit ':'New ')+(isDrill?'drill':'practice')+'</h2></div>'+
    '<button type="button" data-close>Close</button></div>'+
    '<form data-editor-form><div class="practice-fields">'+common+'<div class="practice-field-grid">'+fields+'</div></div>'+
    (isDrill?'<section class="practice-section"><h3>Rink diagram</h3><div data-rink></div></section>'+area('Instructions and coaching points','description',draft.description)
      :'<section class="practice-section"><div class="practice-heading"><div><p class="dashboard-kicker">Practice timeline</p><h3>Drills & timing</h3></div><button type="button" data-pick>Add drill +</button></div><p class="practice-time" data-time></p><div data-slots></div><div class="practice-picker" data-picker hidden><label>Find a drill<input type="search" data-drill-search placeholder="Search drills"></label><div class="practice-field-grid">'+select('Skill','pickSkill',['All skills',...skills],skillFilter)+select('Age group','pickAge',['All ages',...ages.slice(1)],ageFilter)+'</div><div data-drill-results></div><div class="practice-actions"><a href="admin-drill-maker.html" target="_blank" rel="noopener">Open Drill Maker ↗</a><button type="button" data-refresh-drills>Refresh drills</button></div></div></section>'+area('Practice notes','notes',draft.notes))+
    '<div class="practice-actions"><button type="submit" class="dashboard-refresh">Save '+(isDrill?'drill':'practice')+'</button>'+
    '<button type="button" data-print-draft>Print</button>'+(isDrill?'<button type="button" data-svg>Download SVG</button><button type="button" data-png>Download PNG</button>':'')+
    (editing?'<button type="button" data-copy>Save as copy</button>':'')+'</div></form>';
  const form=host.querySelector('form');
  const updateField=e=>{
    if(e.target.closest('[data-rink],[data-picker]')) return;
    dirty=true;syncFields();
    if(!isDrill && e.target.name==='minutes') updateTime();
  };
  form.addEventListener('input',updateField);
  form.addEventListener('change',updateField);
  form.onsubmit=async e=>{e.preventDefault();syncFields();await saveDraft(false);};
  host.querySelector('[data-close]').onclick=closeEditor;
  host.querySelector('[data-print-draft]').onclick=()=>{syncFields();printItem(draft.title||'Untitled',draft,kind);};
  host.querySelector('[data-copy]')?.addEventListener('click',()=>{if(form.reportValidity()){syncFields();saveDraft(true);}});
  if(isDrill) {
    rink=mountRink(host.querySelector('[data-rink]'),draft.diagram||{surface:'full',shapes:[]},diagram=>{draft.diagram=diagram;dirty=true;});
    host.querySelector('[data-svg]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,false);};
    host.querySelector('[data-png]').onclick=()=>{syncFields();downloadSvg(draft.diagram,draft.title,true);};
  } else {
    renderSlots();
    host.querySelector('[data-pick]').onclick=()=>{
      const picker=host.querySelector('[data-picker]');picker.hidden=!picker.hidden;
      if(!picker.hidden) {renderPicker();picker.querySelector('input').focus();}
    };
    host.querySelector('[data-drill-search]').oninput=renderPicker;
    host.querySelector('[name=pickSkill]').onchange=e=>{skillFilter=e.target.value;renderPicker();};
    host.querySelector('[name=pickAge]').onchange=e=>{ageFilter=e.target.value;renderPicker();};
    host.querySelector('[data-refresh-drills]').onclick=async()=>{
      try {drills=await list('drill');renderPicker();message('Drill list refreshed.');}
      catch {message('Could not refresh the drill list.',true);}
    };
  }
}
function closeEditor() {
  if(dirty && !window.confirm('Discard your unsaved changes?')) return;
  root.querySelector('[data-editor]').hidden=true;draft=null;editing=null;dirty=false;rink=null;message('');
}
function updateTime() {
  const total=draft.slots.reduce((sum,s)=>sum+Number(s.minutes||0),0);
  const time=root.querySelector('[data-time]');
  time.textContent=total+' / '+draft.minutes+' minutes · '+(total>draft.minutes?(total-draft.minutes)+' over':(draft.minutes-total)+' remaining');
  time.classList.toggle('is-over',total>draft.minutes);
}
function renderSlots() {
  const host=root.querySelector('[data-slots]');
  updateTime();
  const time=root.querySelector('[data-time]');
  host.innerHTML=draft.slots.length?draft.slots.map((s,i)=>
    '<article class="practice-slot"><div class="practice-heading"><div><small>Drill '+(i+1)+' · '+esc(s.skill)+'</small><h3>'+esc(s.title)+'</h3></div>'+
    '<label class="slot-minutes">Minutes<input type="number" min="1" max="240" value="'+esc(s.minutes)+'" data-minutes="'+i+'"></label></div>'+
    '<details class="practice-slot-preview"><summary>Rink diagram</summary>'+rinkSvg(s.diagram||{surface:'full',shapes:[]})+'</details>'+
    '<label>Practice notes<textarea rows="2" maxlength="2000" data-slot-note="'+i+'">'+esc(s.notes||'')+'</textarea></label>'+
    '<div class="practice-actions"><button type="button" data-up="'+i+'" '+(i===0?'disabled':'')+'>Move up</button><button type="button" data-down="'+i+'" '+(i===draft.slots.length-1?'disabled':'')+'>Move down</button><button type="button" data-remove-slot="'+i+'">Remove</button></div></article>'
  ).join(''):'<p class="practice-empty">Add a saved drill to start your timeline.</p>';
  host.oninput=e=>{
    if(e.target.dataset.minutes!==undefined) {
      draft.slots[Number(e.target.dataset.minutes)].minutes=Number(e.target.value);
      const sum=draft.slots.reduce((n,s)=>n+Number(s.minutes||0),0);
      time.textContent=sum+' / '+draft.minutes+' minutes · '+(sum>draft.minutes?(sum-draft.minutes)+' over':(draft.minutes-sum)+' remaining');
      time.classList.toggle('is-over',sum>draft.minutes);dirty=true;
    }
    if(e.target.dataset.slotNote!==undefined) {draft.slots[Number(e.target.dataset.slotNote)].notes=e.target.value;dirty=true;}
  };
  host.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.up!==undefined) {const i=Number(b.dataset.up);[draft.slots[i-1],draft.slots[i]]=[draft.slots[i],draft.slots[i-1]];}
    else if(b.dataset.down!==undefined) {const i=Number(b.dataset.down);[draft.slots[i+1],draft.slots[i]]=[draft.slots[i],draft.slots[i+1]];}
    else if(b.dataset.removeSlot!==undefined) draft.slots.splice(Number(b.dataset.removeSlot),1);
    else return;
    dirty=true;renderSlots();
  };
}
function renderPicker() {
  const host=root.querySelector('[data-drill-results]');
  const q=root.querySelector('[data-drill-search]').value.trim().toLowerCase();
  const rows=drills.filter(d=>!d.archived && d.title.toLowerCase().includes(q) &&
    (skillFilter==='All skills'||d.content.skill===skillFilter) &&
    (ageFilter==='All ages'||d.content.age==='All ages'||d.content.age===ageFilter));
  host.innerHTML=rows.length?rows.map(d=>'<button type="button" class="drill-pick" data-add="'+esc(d.id)+'"><strong>'+esc(d.title)+'</strong><small>'+esc(d.content.skill)+' · '+esc(d.content.age)+' · '+esc(d.content.minutes)+' min</small><span>+</span></button>').join('')
    :'<p class="practice-empty">No matching drills. Create a drill in Drill Maker first.</p>';
  host.onclick=e=>{
    const b=e.target.closest('[data-add]');if(!b)return;
    const d=drills.find(x=>x.id===b.dataset.add);if(!d||draft.slots.length>=40)return;
    draft.slots.push({drill_id:d.id,title:d.title,skill:d.content.skill,minutes:d.content.minutes||10,diagram:clone(d.content.diagram),description:d.content.description||'',notes:''});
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
    const content=clone(draft);delete content.title;
    const {data:id,error}=await client.rpc('kha_save_practice_item',{
      p_id:asCopy?null:editing?.id||null,p_kind:kind,p_title:draft.title,p_content:content,
      p_archived:asCopy?false:editing?.archived||false,p_previous_updated_at:asCopy?null:editing?.updated_at||null
    });
    if(error) throw error;
    dirty=false;await refresh();renderLibrary();
    editing=items.find(i=>i.id===id)||null;
    if(editing) {draft={...clone(editing.content),title:editing.title};renderEditor();}
    message('Saved to the library.');
  } catch(e) {message(e?.code==='40001'?'This item changed. Reload before saving again.':'Could not save. Check the details and try again.',true);}
  finally {saving=false;}
}
function printItem(name,content,type) {
  const sheet=document.querySelector('[data-print-sheet]')||document.body.appendChild(document.createElement('section'));
  sheet.dataset.printSheet='';sheet.className='practice-print-sheet';
  const diagram=d=>d?'<div class="print-rink">'+rinkSvg(d)+'</div>':'';
  sheet.innerHTML='<h1>'+esc(name)+'</h1><p>'+esc(content.team||'')+' · '+esc(content.age||'')+' · '+esc(content.date||'')+' · '+esc(content.minutes)+' min</p>'+
    (type==='drill'?diagram(content.diagram)+'<p>'+esc(content.description)+'</p>':
      (content.slots||[]).map((s,i)=>'<article><h2>'+(i+1)+'. '+esc(s.title)+' · '+esc(s.minutes)+' min</h2>'+diagram(s.diagram)+'<p>'+esc(s.description)+'</p><p>'+esc(s.notes)+'</p></article>').join('')+'<p>'+esc(content.notes)+'</p>');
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
