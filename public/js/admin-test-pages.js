import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const find = selector => document.querySelector(selector);
const workspace = find('[data-workspace]');
const access = find('[data-access]');
const editor = find('[data-editor]');
const preview = find('[data-preview]');
const sections = find('[data-sections]');
const message = find('[data-message]');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
const example = {
  id:'warm-up-example', title:'On-ice warm-up', duration:10,
  description:'A progressive start to practice that gets players moving, scanning and handling the puck.',
  sections:[
    { title:'Free skating and edges', minutes:3, notes:'Skate in open space. Add gentle turns and changes of direction. Keep a safe distance.' },
    { title:'Puck control', minutes:4, notes:'Carry a puck through open ice. Alternate wide and narrow touches and look up between touches.' },
    { title:'Partner passing', minutes:3, notes:'In pairs, pass while moving. Show a target and communicate before receiving.' }
  ]
};
let drafts = [], selected = '', editing = false, storageKey = '';
const clone = value => JSON.parse(JSON.stringify(value));
const current = () => drafts.find(draft => draft.id === selected);
function notice(text) {
  message.textContent = text;
  message.hidden = !text;
}
function persist(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    drafts = next;
    return true;
  } catch {
    notice('The browser could not save this draft. Check browser storage settings and try again.');
    return false;
  }
}
function rink() {
  const circle = (x,y) => '<g fill="none" stroke="#c78999" stroke-width="1.5"><circle cx="'+x+'" cy="'+y+'" r="26"/><path d="M'+(x-10)+' '+y+'h7m6 0h7"/></g><circle cx="'+x+'" cy="'+y+'" r="2.5" fill="#c78999"/>';
  return '<svg class="test-rink" viewBox="0 0 600 300" role="img" aria-label="Illustrative full rink warm-up layout with skating routes">' +
    '<defs><clipPath id="test-rink-clip"><rect x="4" y="4" width="592" height="292" rx="65"/></clipPath><marker id="test-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6" fill="none" stroke="#22738a" stroke-width="1.3"/></marker></defs>' +
    '<g clip-path="url(#test-rink-clip)"><rect width="600" height="300" fill="#f4f6f7"/><path d="M45 0v300M555 0v300" stroke="#c78999" stroke-width="2"/><path d="M210 0v300M390 0v300" stroke="#9caeb9" stroke-width="5"/><path d="M300 0v300" stroke="#c78999" stroke-width="5"/><circle cx="300" cy="150" r="35" fill="#f4f6f7" stroke="#c78999" stroke-width="2"/>' +
    [[100,75],[100,225],[500,75],[500,225]].map(([x,y])=>circle(x,y)).join('') +
    '<path d="M95 135 C120 18 235 30 300 55 S475 10 510 135 M505 165 C480 282 365 270 300 245 S125 290 90 165" fill="none" stroke="#22738a" stroke-width="3" marker-end="url(#test-arrow)"/></g><rect x="4" y="4" width="592" height="292" rx="65" fill="none" stroke="#33465b" stroke-width="4"/></svg>';
}
function render() {
  const list = find('[data-list]');
  list.innerHTML = drafts.length ? drafts.map(d => '<button type="button" class="test-list-item'+(d.id===selected?' selected':'')+'" data-select="'+escape(d.id)+'" aria-pressed="'+(d.id===selected)+'"><strong>'+escape(d.title)+'</strong><small>'+((d.type||'practice')==='practice'?escape(d.duration)+' min · ':'Website page · ')+d.sections.length+' sections</small></button>').join('') : '<p>No saved test pages yet.</p>';
  const draft = current();
  find('.test-toolbar').hidden = !draft || editing;
  preview.hidden = editing;
  editor.hidden = !editing;
  if (editing) return;
  if (!draft) { preview.innerHTML = '<p>Create a test page to start reviewing ideas.</p>'; return; }
  const total = draft.sections.reduce((sum,s)=>sum+Number(s.minutes),0);
  const practice=(draft.type||'practice')==='practice';
  preview.innerHTML = '<p class="dashboard-kicker">'+(practice?'Practice planner concept':'Website page concept')+'</p><h2>'+escape(draft.title)+'</h2><p>'+escape(draft.description)+'</p>'+
    (draft.id==='warm-up-example' ? '<figure>'+rink()+'<figcaption>Illustrative warm-up routes</figcaption></figure>' : '')+
    (practice?'<div class="test-timeline"><strong>'+total+' / '+escape(draft.duration)+' minutes</strong><div class="test-progress"><span style="width:'+Math.min(100,total/Math.max(1,draft.duration)*100)+'%"></span></div></div>':'')+
    draft.sections.map((s,i)=>'<article class="test-section"><span class="test-number">'+(i+1)+'</span><div><h3>'+escape(s.title)+'</h3>'+(practice?'<small>'+escape(s.minutes)+' min</small>':'')+'<p>'+escape(s.notes)+'</p></div></article>').join('');
}
function addSection(section = {title:'',minutes:5,notes:''}) {
  const row = document.createElement('fieldset');
  row.className = 'test-edit-section';
  row.innerHTML = '<legend>Page section</legend><label>Name<input name="sectionTitle" required maxlength="100" value="'+escape(section.title)+'"></label><label data-minutes-label>Minutes<input name="sectionMinutes" type="number" min="1" max="240" value="'+escape(section.minutes||5)+'"></label><label>Section content<textarea name="sectionNotes" rows="3" maxlength="2000">'+escape(section.notes)+'</textarea></label><button type="button" data-remove-section>Remove section</button>';
  sections.append(row);
  syncType();
}
function syncType() {
  const practice=editor.elements.type.value==='practice';
  find('[data-duration-label]').hidden=!practice;
  editor.elements.duration.disabled=!practice;
  editor.elements.duration.required=practice;
  for(const label of sections.querySelectorAll('[data-minutes-label]')) {
    label.hidden=!practice;
    label.querySelector('input').disabled=!practice;
    label.querySelector('input').required=practice;
  }
}
editor.elements.type.addEventListener('change',syncType);
function openEditor(draft) {
  editing = true;
  editor.reset();
  editor.elements.title.value = draft?.title || '';
  editor.elements.type.value = draft ? (draft.type||'practice') : 'website';
  editor.elements.description.value = draft?.description || '';
  editor.elements.duration.value = draft?.duration || 60;
  find('[data-editor-title]').textContent = draft ? 'Edit test page' : 'New test page';
  sections.replaceChildren();
  (draft?.sections?.length ? draft.sections : [{title:'',minutes:10,notes:''}]).forEach(addSection);
  syncType();
  render();
  editor.elements.title.focus();
}
let newDraft = false;
find('[data-new]').addEventListener('click',()=>{ newDraft=true; notice(''); openEditor(null); });
find('[data-edit]').addEventListener('click',()=>{ newDraft=false; notice(''); openEditor(current()); });
find('[data-cancel]').addEventListener('click',()=>{ editing=false; notice(''); render(); });
find('[data-add-section]').addEventListener('click',()=>addSection());
sections.addEventListener('click',event=>{
  if(event.target.closest('[data-remove-section]')) event.target.closest('fieldset').remove();
});
find('[data-list]').addEventListener('click',event=>{
  const button=event.target.closest('[data-select]');
  if(!button) return;
  if(editing && !confirm('Discard unsaved changes?')) return;
  selected=button.dataset.select; editing=false; notice(''); render();
});
editor.addEventListener('submit',event=>{
  event.preventDefault();
  const rows=[...sections.querySelectorAll('fieldset')].map(row=>({
    title:row.querySelector('[name=sectionTitle]').value.trim(),
    minutes:Number(row.querySelector('[name=sectionMinutes]').value),
    notes:row.querySelector('[name=sectionNotes]').value.trim()
  }));
  const draft={id:newDraft ? crypto.randomUUID() : selected,
    title:editor.elements.title.value.trim(), description:editor.elements.description.value.trim(),
    type:editor.elements.type.value, duration:Number(editor.elements.duration.value)||10, sections:rows};
  if(!draft.title || rows.some(row=>!row.title)) { notice('Enter a page title and a name for each section.'); return; }
  const next=newDraft ? [...drafts,draft] : drafts.map(d=>d.id===selected?draft:d);
  if(persist(next)) { selected=draft.id; editing=false; notice('Draft saved in this browser.'); render(); }
});
find('[data-review-note]').addEventListener('click',()=>{
  const draft=current();if(!draft)return;
  try { sessionStorage.setItem(storageKey+':review-note',draft.title); }
  catch { notice('Could not open a review note. Create it from Admin notes instead.');return; }
  location.href='admin-notes.html';
});
find('[data-copy]').addEventListener('click',()=>{
  const draft=current(); if(!draft) return;
  const copy={...clone(draft),id:crypto.randomUUID(),title:(draft.title+' copy').slice(0,100)};
  if(persist([...drafts,copy])) { selected=copy.id; notice('Draft duplicated.'); render(); }
});
find('[data-delete]').addEventListener('click',()=>{
  if(!current() || !confirm('Delete this test draft from this browser?')) return;
  const next=drafts.filter(d=>d.id!==selected);
  if(persist(next)) { selected=next[0]?.id || ''; notice('Draft deleted.'); render(); }
});
async function initialize() {
  const client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session},error}=await client.auth.getSession();
  if(error) throw error;
  if(!session) { location.replace('parent-account.html'); return; }
  const {data:role,error:roleError}=await client.rpc('kha_practice_access');
  if(roleError || role?.is_admin!==true) {
    access.textContent='Administrator access is required to review test pages.';
    return;
  }
  storageKey='kha-test-pages-v1:'+session.user.id;
  try {
    const saved=localStorage.getItem(storageKey);
    drafts=saved===null ? [clone(example)] : JSON.parse(saved);
    if(!Array.isArray(drafts)) throw new Error('Invalid drafts');
  } catch {
    access.textContent='Saved test pages could not be read. Check browser storage settings.';
    return;
  }
  selected=drafts[0]?.id || '';
  render(); access.hidden=true; workspace.hidden=false;
}
initialize().catch(()=>{access.textContent='Administrator access could not be verified. Please reload.';});
