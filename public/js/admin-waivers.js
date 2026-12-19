import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const $ = selector => document.querySelector(selector);
const client = window.KHA_SUPABASE_URL && window.KHA_SUPABASE_PUBLISHABLE_KEY
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const form = $('[data-waiver-form]');
const id = new URLSearchParams(location.search).get('id');
let waivers = [], filter = 'all', search = '', step = 0;
function notice(message) {
  const box = $('[data-waiver-message]');
  box.textContent = message || '';
  box.hidden = !message;
}
function renderLibrary() {
  const root = $('[data-waiver-library]');
  const counts = { all: waivers.length, active: waivers.filter(w => w.is_active).length, inactive: waivers.filter(w => !w.is_active).length };
  $('[data-waiver-count]').textContent = `${waivers.length} saved waiver${waivers.length === 1 ? '' : 's'}`;
  document.querySelectorAll('[data-waiver-filter]').forEach(button => {
    button.querySelector('span').textContent = counts[button.dataset.waiverFilter];
    button.setAttribute('aria-pressed', String(button.dataset.waiverFilter === filter));
  });
  const visible = waivers.filter(w => (filter === 'all' || (filter === 'active') === Boolean(w.is_active)) &&
    (!search || `${w.title} ${w.body}`.toLowerCase().includes(search)));
  root.innerHTML = visible.map(w => `<article class="waiver-library-card">
    <div><span class="waiver-badge ${w.is_active ? 'active' : 'inactive'}">${w.is_active ? 'Active' : 'Inactive'}</span>
      <h3>${esc(w.title)}</h3><details class="waiver-wording"><summary>View wording</summary><p>${esc(w.body)}</p></details></div>
    <div class="waiver-card-actions"><a class="waiver-edit-link" href="admin-waiver-editor.html?id=${encodeURIComponent(w.id)}">Edit waiver</a>
      <button type="button" data-waiver-toggle="${esc(w.id)}">${w.is_active ? 'Deactivate' : 'Activate'}</button></div>
  </article>`).join('') || '<p class="waiver-empty">No waivers match this view.</p>';
  root.querySelectorAll('[data-waiver-toggle]').forEach(button => button.onclick = async () => {
    const waiver = waivers.find(w => String(w.id) === button.dataset.waiverToggle);
    if (!waiver || !confirm(`${waiver.is_active ? 'Deactivate' : 'Activate'} this waiver on open program forms?`)) return;
    button.disabled = true;
    const { error } = await client.from('waivers').update({ is_active: !waiver.is_active, updated_at: new Date().toISOString() }).eq('id', waiver.id);
    if (error) { notice(error.message || 'The waiver could not be updated.'); button.disabled = false; return; }
    await loadLibrary();
    notice('Waiver visibility updated.');
  });
}
async function loadLibrary() {
  const { data, error } = await client.from('waivers').select('*').order('created_at', { ascending: true });
  if (error) { notice(error.message || 'Waivers could not be loaded.'); return; }
  waivers = data || [];
  renderLibrary();
}
function showStep(next) {
  step = next;
  form.querySelectorAll('[data-waiver-step]').forEach(panel => panel.hidden = Number(panel.dataset.waiverStep) !== step);
  document.querySelectorAll('[data-step-indicator]').forEach(item => {
    const index = Number(item.dataset.stepIndicator);
    item.classList.toggle('complete', index < step);
    if (index === step) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
  });
  $('[data-waiver-back]').hidden = step === 0;
  $('[data-waiver-next]').hidden = step === 2;
  $('[data-waiver-save]').hidden = step !== 2;
  if (step === 2) {
    $('[data-preview-title]').textContent = form.elements.title.value.trim();
    $('[data-preview-body]').textContent = form.elements.body.value.trim();
  }
}
function validStep() {
  const input = step === 0 ? form.elements.title : form.elements.body;
  if (!input.value.trim()) { input.setCustomValidity('Please enter a value.'); input.reportValidity(); return false; }
  input.setCustomValidity('');
  return input.reportValidity();
}
async function start() {
  if (!client) { notice('Supabase is not configured.'); return; }
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError || !session) { location.replace('parent-account.html'); return; }
  const { data: access, error } = await client.rpc('kha_my_access');
  if (error || !access || !(access.is_master_admin || access.admin_permissions?.includes('waivers.manage'))) {
    location.replace('parent-account.html'); return;
  }
  const identity = $('[data-admin-email]');
  if (identity) identity.textContent = session.user.email || '';
  if (!form) {
    document.querySelectorAll('[data-waiver-filter]').forEach(button => button.onclick = () => { filter = button.dataset.waiverFilter; renderLibrary(); });
    $('[data-waiver-search]').oninput = event => { search = event.target.value.trim().toLowerCase(); renderLibrary(); };
    await loadLibrary();
    if (new URLSearchParams(location.search).get('saved') === '1') notice('Waiver saved.');
    return;
  }
  if (id) {
    const { data: waiver, error: loadError } = await client.from('waivers').select('*').eq('id', id).maybeSingle();
    if (loadError || !waiver) { notice(loadError?.message || 'This waiver could not be found.'); return; }
    form.elements.title.value = waiver.title;
    form.elements.body.value = waiver.body;
    form.elements.is_active.checked = Boolean(waiver.is_active);
    $('[data-waiver-heading]').textContent = 'Edit waiver';
  }
  form.querySelectorAll('input,textarea').forEach(input => input.addEventListener('input', () => input.setCustomValidity('')));
  $('[data-waiver-next]').onclick = () => { if (validStep()) showStep(step + 1); };
  $('[data-waiver-back]').onclick = () => showStep(Math.max(0, step - 1));
  form.onsubmit = async event => {
    event.preventDefault();
    if (step !== 2) return;
    if (!form.elements.title.value.trim()) { showStep(0); validStep(); return; }
    if (!form.elements.body.value.trim()) { showStep(1); validStep(); return; }
    const save = $('[data-waiver-save]');
    save.disabled = true;
    const values = { title: form.elements.title.value.trim(), body: form.elements.body.value.trim(), is_active: form.elements.is_active.checked };
    try {
      const result = id
        ? await client.from('waivers').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id)
        : await client.from('waivers').insert(values);
      if (result.error) { notice(result.error.message || 'The waiver could not be saved.'); return; }
      location.assign('admin-waivers.html?saved=1');
    } catch (error) { notice(error.message || 'The waiver could not be saved.'); }
    finally { save.disabled = false; }
  };
  showStep(0);
  $('[data-editor-panel]').hidden = false;
}
start().catch(error => notice(error.message || 'Waiver management could not be loaded.'));
