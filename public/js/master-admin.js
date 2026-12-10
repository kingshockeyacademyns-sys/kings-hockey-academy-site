
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured =
  window.KHA_SUPABASE_URL?.startsWith('https://') &&
  window.KHA_SUPABASE_PUBLISHABLE_KEY &&
  !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');

const client = configured
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY)
  : null;

const message = document.querySelector('[data-master-admin-message]');
const content = document.querySelector('[data-master-admin-content]');
const invitePanel = document.querySelector('[data-master-admin-invite-panel]');
const directory = document.querySelector('[data-master-admin-directory]');
const list = document.querySelector('[data-master-admin-list]');

const accountSearch = document.querySelector('#master-admin-account-search');
const searchResults = document.querySelector('[data-master-admin-search-results]');
const searchStatus = document.querySelector('[data-master-admin-search-status]');
const selectedPanel = document.querySelector('[data-master-admin-selected]');
const selectedLabel = document.querySelector('[data-master-admin-selected-label]');
const grantExistingButton = document.querySelector('[data-master-admin-grant-existing]');

let selectedAccount = null;
let searchTimer = null;
let searchRequest = 0;

const permissions = [
  ['programs.view', 'View programs'],
  ['programs.manage', 'Manage programs'],
  ['registrations.view', 'View registrations'],
  ['registrations.manage', 'Manage registrations'],
  ['rosters.view', 'View rosters'],
  ['rosters.manage', 'Manage rosters'],
  ['schedules.view', 'View schedules'],
  ['schedules.manage', 'Manage schedules'],
  ['staff.manage', 'Manage team staff'],
  ['tryouts.view', 'View tryouts'],
  ['tryouts.manage', 'Manage tryouts'],
  ['waivers.manage', 'Manage waivers'],
  ['families.manage', 'Manage family accounts']
];

const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

function setMessage(text, kind = '') {
  message.textContent = text;
  message.className = `master-admin-message ${kind}`;
  message.hidden = !text;
}

function clearSelection() {
  selectedAccount = null;
  selectedPanel.hidden = true;
  selectedLabel.textContent = '';
  grantExistingButton.disabled = true;
}

function renderSearchResults(accounts, query) {
  if (!accounts.length) {
    searchResults.innerHTML = '';

    searchStatus.textContent =
      `No existing account matched "${query}". If this person does not have an account, use Invite a New Account below.`;

    return;
  }

  searchStatus.textContent =
    `${accounts.length} matching account${accounts.length === 1 ? '' : 's'} found. Select the correct account.`;

  searchResults.innerHTML = accounts.map(account => `
    <li>
      <span class="master-admin-account">
        <strong>${esc(account.display_name || 'Account holder')}</strong>
        <small>${esc(account.email)}</small>
      </span>

      ${account.is_admin
        ? '<button type="button" disabled>ALREADY ADMIN</button>'
        : `<button type="button" data-select-existing-account="${esc(account.user_id)}">SELECT ACCOUNT</button>`}
    </li>
  `).join('');

  searchResults.querySelectorAll('[data-select-existing-account]').forEach(button => {
    button.addEventListener('click', () => {
      selectedAccount = accounts.find(
        account => account.user_id === button.dataset.selectExistingAccount
      ) || null;

      if (!selectedAccount) return;

      selectedLabel.textContent =
        `Selected: ${selectedAccount.display_name || selectedAccount.email} (${selectedAccount.email})`;

      selectedPanel.hidden = false;
      grantExistingButton.disabled = false;

      searchResults.querySelectorAll('[data-select-existing-account]').forEach(item => {
        item.textContent = item === button ? 'SELECTED' : 'SELECT ACCOUNT';
        item.setAttribute('aria-pressed', String(item === button));
      });
    });
  });
}

async function searchExistingAccounts() {
  const query = String(accountSearch.value || '').trim();
  const requestId = ++searchRequest;

  clearSelection();

  if (query.length < 2) {
    searchResults.innerHTML = '';
    searchStatus.textContent =
      'Enter at least two characters to search existing accounts.';
    return;
  }

  searchStatus.textContent = 'Searching existing accounts…';
  searchResults.innerHTML = '';

  try {
    const { data, error } = await client.functions.invoke(
      'manage-admin-accounts',
      {
        body: {
          action: 'search_accounts',
          query
        }
      }
    );

    if (requestId !== searchRequest) return;

    if (error || data?.error) {
      throw new Error(
        data?.error || error?.message || 'Account search failed.'
      );
    }

    renderSearchResults(
      Array.isArray(data?.accounts) ? data.accounts : [],
      query
    );

  } catch (error) {
    if (requestId !== searchRequest) return;

    searchStatus.textContent =
      error.message || 'Existing accounts could not be searched.';
  }
}

async function grantSelectedAccount() {
  if (!selectedAccount) return;

  const account = selectedAccount;

  grantExistingButton.disabled = true;
  grantExistingButton.textContent = 'GRANTING ACCESS…';

  try {
    const { data, error } = await client.functions.invoke(
      'manage-admin-accounts',
      {
        body: {
          action: 'grant_existing',
          user_id: account.user_id
        }
      }
    );

    if (error || data?.error) {
      throw new Error(
        data?.error || error?.message ||
        'Administrator access could not be granted.'
      );
    }

    setMessage(
      data.already_admin
        ? `${account.email} already has administrator access.`
        : `Administrator access granted to ${account.email}. No permissions have been assigned yet.`,
      'success'
    );

    clearSelection();
    accountSearch.value = '';
    searchResults.innerHTML = '';

    searchStatus.textContent =
      'Enter at least two characters to search existing accounts.';

    await loadDirectory();

  } catch (error) {
    setMessage(
      error.message || 'Administrator access could not be granted.',
      'error'
    );

  } finally {
    grantExistingButton.textContent =
      'GRANT ADMINISTRATOR ACCESS ↗';

    grantExistingButton.disabled = !selectedAccount;
  }
}

async function loadDirectory() {
  const { data, error } = await client.rpc('kha_admin_directory');

  if (error) {
    setMessage('The administrator list could not be loaded.', 'error');
    return;
  }

  if (!data?.length) {
    list.innerHTML =
      '<tr><td colspan="3">No non-master administrators have access yet.</td></tr>';
    return;
  }

  list.innerHTML = data.map(admin => `
    <tr data-admin-row="${esc(admin.user_id)}">

      <td>
        <strong>${esc(admin.email)}</strong>
      </td>

      <td>
        <div class="master-admin-permissions">
          ${permissions.map(([key, label]) => `
            <label>
              <input
                type="checkbox"
                data-admin-permission="${key}"
                ${admin.permissions?.includes(key) ? 'checked' : ''}>
              ${label}
            </label>
          `).join('')}
        </div>
      </td>

      <td>
        <div class="master-admin-actions">
          <button
            type="button"
            data-save-admin="${esc(admin.user_id)}">
            Save permissions
          </button>

          <button
            type="button"
            class="remove"
            data-remove-admin="${esc(admin.user_id)}">
            Remove admin access
          </button>
        </div>
      </td>

    </tr>
  `).join('');

  list.querySelectorAll('[data-save-admin]').forEach(button => {
    button.addEventListener('click', async () => {
      const row = button.closest('[data-admin-row]');

      const selected = [
        ...row.querySelectorAll('[data-admin-permission]:checked')
      ].map(input => input.dataset.adminPermission);

      button.disabled = true;

      const { error: saveError } = await client.rpc(
        'kha_set_admin_permissions',
        {
          p_user_id: button.dataset.saveAdmin,
          p_permissions: selected
        }
      );

      button.disabled = false;

      if (saveError) {
        setMessage(
          saveError.message || 'Permissions could not be saved.',
          'error'
        );
        return;
      }

      setMessage('Administrator permissions updated.', 'success');
    });
  });

  list.querySelectorAll('[data-remove-admin]').forEach(button => {
    button.addEventListener('click', async () => {
      const row = button.closest('[data-admin-row]');

      const email =
        row.querySelector('strong')?.textContent ||
        'this administrator';

      if (!window.confirm(
        `Remove administrator access for ${email}? Their account, family details and team assignments will stay active.`
      )) return;

      button.disabled = true;

      const { error: removeError } = await client.rpc(
        'kha_remove_admin_access',
        {
          p_user_id: button.dataset.removeAdmin
        }
      );

      button.disabled = false;

      if (removeError) {
        setMessage(
          removeError.message ||
          'Administrator access could not be removed.',
          'error'
        );
        return;
      }

      setMessage(
        `Administrator access removed for ${email}.`,
        'success'
      );

      await loadDirectory();
    });
  });
}

document.querySelector('[data-master-admin-invite]')
  ?.addEventListener('submit', async event => {

    event.preventDefault();

    const form = event.currentTarget;

    const email = String(
      new FormData(form).get('email') || ''
    ).trim().toLowerCase();

    const button = form.querySelector('button[type="submit"]');

    button.disabled = true;

    const { data, error } = await client.functions.invoke(
      'manage-admin-accounts',
      {
        body: {
          action: 'grant',
          email
        }
      }
    );

    button.disabled = false;

    if (error || data?.error) {
      setMessage(
        data?.error || error?.message ||
        'Administrator invitation could not be sent.',
        'error'
      );
      return;
    }

    form.reset();

    setMessage(
      data.invitation_sent
        ? `An invitation was sent to ${email}.`
        : `Administrator access is enabled for ${email}.`,
      'success'
    );

    await loadDirectory();
  });

grantExistingButton?.addEventListener(
  'click',
  () => void grantSelectedAccount()
);

accountSearch?.addEventListener('input', () => {
  clearTimeout(searchTimer);

  searchTimer = setTimeout(
    () => void searchExistingAccounts(),
    300
  );
});

async function init() {
  if (!client) {
    setMessage('Supabase is not configured.', 'error');
    return;
  }

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession();

  if (sessionError || !sessionData.session) {
    location.replace('parent-account.html');
    return;
  }

  const { data: isMaster, error: roleError } =
    await client.rpc('kha_is_master_admin');

  if (roleError || isMaster !== true) {
    setMessage(
      'Only the Master Admin can manage administrator accounts.',
      'error'
    );
    return;
  }

  content.hidden = false;
  invitePanel.hidden = false;
  directory.hidden = false;

  await loadDirectory();
}

init();
