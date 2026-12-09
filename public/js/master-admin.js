import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const message = document.querySelector('[data-master-admin-message]');
const content = document.querySelector('[data-master-admin-content]');
const directory = document.querySelector('[data-master-admin-directory]');
const list = document.querySelector('[data-master-admin-list]');
const permissions = [
  ['programs.view', 'View programs'], ['programs.manage', 'Manage programs'],
  ['registrations.view', 'View registrations'], ['registrations.manage', 'Manage registrations'],
  ['rosters.view', 'View rosters'], ['rosters.manage', 'Manage rosters'],
  ['schedules.view', 'View schedules'], ['schedules.manage', 'Manage schedules'],
  ['staff.manage', 'Manage team staff'], ['tryouts.view', 'View tryouts'],
  ['tryouts.manage', 'Manage tryouts'], ['waivers.manage', 'Manage waivers'],
  ['families.manage', 'Manage family accounts']
];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function setMessage(text, kind = '') {
  message.textContent = text;
  message.className = `master-admin-message ${kind}`;
  message.hidden = !text;
}

async function loadDirectory() {
  const { data, error } = await client.rpc('kha_admin_directory');
  if (error) { setMessage('The administrator list could not be loaded.', 'error'); return; }
  if (!data?.length) { list.innerHTML = '<tr><td colspan="3">No non-master administrators have access yet.</td></tr>'; return; }
  list.innerHTML = data.map(admin => `<tr data-admin-row="${esc(admin.user_id)}"><td><strong>${esc(admin.email)}</strong></td><td><div class="master-admin-permissions">${permissions.map(([key,label]) => `<label><input type="checkbox" data-admin-permission="${key}" ${admin.permissions?.includes(key)?'checked':''}>${label}</label>`).join('')}</div></td><td><div class="master-admin-actions"><button type="button" data-save-admin="${esc(admin.user_id)}">Save permissions</button><button type="button" class="remove" data-remove-admin="${esc(admin.user_id)}">Remove admin access</button></div></td></tr>`).join('');
  list.querySelectorAll('[data-save-admin]').forEach(button => button.addEventListener('click', async () => {
    const row = button.closest('[data-admin-row]');
    const selected = [...row.querySelectorAll('[data-admin-permission]:checked')].map(input => input.dataset.adminPermission);
    button.disabled = true;
    const { error: saveError } = await client.rpc('kha_set_admin_permissions', { p_user_id: button.dataset.saveAdmin, p_permissions: selected });
    button.disabled = false;
    if (saveError) { setMessage(saveError.message || 'Permissions could not be saved.', 'error'); return; }
    setMessage('Administrator permissions updated.', 'success');
  }));
  list.querySelectorAll('[data-remove-admin]').forEach(button => button.addEventListener('click', async () => {
    const row = button.closest('[data-admin-row]');
    const email = row.querySelector('strong')?.textContent || 'this administrator';
    if (!window.confirm(`Remove administrator access for ${email}? Their account, family details and team assignments will stay active.`)) return;
    button.disabled = true;
    const { error: removeError } = await client.rpc('kha_remove_admin_access', { p_user_id: button.dataset.removeAdmin });
    button.disabled = false;
    if (removeError) { setMessage(removeError.message || 'Administrator access could not be removed.', 'error'); return; }
    setMessage(`Administrator access removed for ${email}.`, 'success');
    await loadDirectory();
  }));
}

document.querySelector('[data-master-admin-invite]')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = String(new FormData(form).get('email') || '').trim().toLowerCase();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  const { data, error } = await client.functions.invoke('manage-admin-accounts', { body: { action: 'grant', email } });
  button.disabled = false;
  if (error || data?.error) { setMessage(data?.error || error?.message || 'Administrator access could not be granted.', 'error'); return; }
  form.reset();
  setMessage(data.invitation_sent ? `An invitation was sent to ${email}.` : `Administrator access is enabled for ${email}.`, 'success');
  await loadDirectory();
});

async function init() {
  if (!client) { setMessage('Supabase is not configured.', 'error'); return; }
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session) { location.replace('parent-account.html'); return; }
  const { data: isMaster, error: roleError } = await client.rpc('kha_is_master_admin');
  if (roleError || isMaster !== true) { setMessage('Only the Master Admin can manage administrator accounts.', 'error'); return; }
  content.hidden = false;
  directory.hidden = false;
  await loadDirectory();
}

init();
