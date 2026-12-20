import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const workspace = document.querySelector('[data-notes-workspace]');
const access = document.querySelector('[data-notes-access]');
const editor = document.querySelector('[data-note-editor]');
const form = document.querySelector('[data-note-form]');
const list = document.querySelector('[data-note-list]');
const search = document.querySelector('[data-note-search]');
const filter = document.querySelector('[data-note-filter]');
const message = document.querySelector('[data-notes-message]');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
let client, notes = [], editing = null, busy = false;

function notice(text, error = false) {
  message.textContent = text;
  message.classList.toggle('is-error', error);
  message.hidden = !text;
}
function closeEditor() {
  editing = null;
  form.reset();
  editor.hidden = true;
}
function openEditor(note = null) {
  editing = note;
  form.reset();
  if (note) {
    for (const key of ['title','category','status','body']) form.elements[key].value = note[key];
  }
  document.querySelector('[data-editor-title]').textContent = note ? 'Edit note' : 'New note';
  editor.hidden = false;
  notice('');
  editor.scrollIntoView({ behavior:'smooth', block:'start' });
  form.elements.title.focus({ preventScroll:true });
}
function render() {
  const term = search.value.trim().toLowerCase();
  const shown = notes.filter(n =>
    (filter.value === 'all' || (filter.value === 'archived' ? n.archived : !n.archived)) &&
    [n.title,n.category,n.status,n.body].some(v => String(v).toLowerCase().includes(term)));
  if (!shown.length) {
    list.innerHTML = '<p class="notes-empty">No notes to show here.</p>';
    return;
  }
  list.innerHTML = shown.map(n => {
    const date = new Date(n.updated_at).toLocaleDateString('en-CA', { timeZone:'America/Halifax', year:'numeric', month:'short', day:'numeric' });
    return `<details class="notes-card"><summary><span><small>${escapeHtml(n.category)} · ${escapeHtml(n.status)}${n.archived ? ' · Archived' : ''}</small><strong>${escapeHtml(n.title)}</strong></span><span aria-hidden="true">⌄</span></summary><div class="notes-card-body"><p>${escapeHtml(n.body)}</p><small>Updated ${escapeHtml(date)}</small><div class="notes-actions"><button type="button" class="notes-secondary" data-edit="${escapeHtml(n.id)}">Edit</button><button type="button" class="notes-secondary" data-archive="${escapeHtml(n.id)}">${n.archived ? 'Restore' : 'Archive'}</button></div></div></details>`;
  }).join('');
}
async function reload() {
  const { data, error } = await client.rpc('kha_list_admin_notes');
  if (error) throw error;
  notes = Array.isArray(data) ? data : [];
  render();
}
async function save(note, values, archived) {
  if (busy) return false;
  busy = true;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    const { error } = await client.rpc('kha_save_admin_note', {
      p_id: note?.id || null, p_title: values.title.trim(), p_category: values.category,
      p_status: values.status, p_body: values.body.trim(), p_archived: archived,
      p_previous_updated_at: note?.updated_at || null
    });
    if (error) {
      notice(error.code === '40001' ? 'This note changed. Refresh the page and try again.' : 'The note could not be saved. Please try again.', true);
      return false;
    }
    await reload();
    notice('Note saved.');
    return true;
  } catch {
    notice('Could not refresh your notes. Please reload the page.', true);
    return false;
  } finally {
    busy = false;
    submit.disabled = false;
  }
}
document.querySelector('[data-new-note]').addEventListener('click', () => openEditor());
document.querySelector('[data-cancel-note]').addEventListener('click', () => { closeEditor(); notice(''); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  if (!values.title.trim() || !values.body.trim()) { notice('Enter a title and notes.', true); return; }
  if (await save(editing, values, editing?.archived || false)) closeEditor();
});
list.addEventListener('click', async event => {
  const button = event.target.closest('button[data-edit],button[data-archive]');
  if (!button || busy) return;
  const note = notes.find(n => n.id === (button.dataset.edit || button.dataset.archive));
  if (!note) return;
  if (button.dataset.edit) openEditor(note);
  else await save(note, note, !note.archived);
});
search.addEventListener('input', render);
filter.addEventListener('change', render);

async function initialize() {
  if (!window.KHA_SUPABASE_URL || !window.KHA_SUPABASE_PUBLISHABLE_KEY) {
    access.textContent = 'Admin notes are unavailable right now.';
    return;
  }
  client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const { data: { session }, error } = await client.auth.getSession();
  if (error) { access.textContent = 'Could not verify your sign-in. Please reload.'; return; }
  if (!session) { location.replace('parent-account.html'); return; }
  try {
    await reload();
    access.hidden = true;
    workspace.hidden = false;
    const reviewKey='kha-test-pages-v1:'+session.user.id+':review-note';
    let reviewTitle='';
    try {
      reviewTitle=sessionStorage.getItem(reviewKey)||'';
      sessionStorage.removeItem(reviewKey);
    } catch {}
    if(reviewTitle) {
      openEditor();
      form.elements.title.value=('Review: '+reviewTitle).slice(0,160);
      form.elements.category.value='Website';
      form.elements.status.value='Idea';
    }
  } catch {
    access.textContent = 'Administrator access is required, or notes could not be loaded. Please reload or contact the master administrator.';
  }
}
initialize().catch(() => { access.textContent = 'Could not load admin notes. Please reload.'; });
