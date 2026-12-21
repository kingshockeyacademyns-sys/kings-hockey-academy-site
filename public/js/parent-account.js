import { mountPayments, seasonForDate, currentSeason, seasonLabel } from './financial-payments.js?v=refund-management-1';
import { paymentRequest } from './payment-request.js?v=1';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ageGroupForBirthDate, ageGroupMessage } from './age-groups.js';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const authArea = document.querySelector('[data-parent-auth]');
const accountArea = document.querySelector('[data-parent-area]');
const messageBox = document.querySelector('[data-parent-message]');
const childrenList = document.querySelector('[data-parent-children]');
const childCount = document.querySelector('[data-child-count]');
const emailUpdates = document.querySelector('[data-email-updates]');
const parentProfileForm = document.querySelector('[data-parent-profile]');
const passwordChangeForm = document.createElement('form');
passwordChangeForm.className = 'registration-form parent-account-form';
passwordChangeForm.hidden = true;
passwordChangeForm.innerHTML = `
  <div class="form-title"><span>CHANGE ACCOUNT PASSWORD</span><span>SECURE ACCOUNT ACCESS</span></div>
  <label>Current password <b>*</b><input name="current_password" type="password" autocomplete="current-password" required></label>
  <label>New password <b>*</b><input name="new_password" type="password" autocomplete="new-password" minlength="8" required><small>Use at least 8 characters.</small></label>
  <label>Confirm new password <b>*</b><input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required></label>
  <button class="button button-gold" type="submit">CHANGE PASSWORD <b>↗</b></button>
`;
if (parentProfileForm) parentProfileForm.insertAdjacentElement('afterend', passwordChangeForm);
const parentProfileSummary = document.querySelector('[data-parent-profile-summary]');
const familyDeletion = document.querySelector('[data-family-deletion]');
const familyDeleteForm = document.querySelector('[data-family-delete-form]');
const familyDeleteStatus = document.querySelector('[data-family-delete-status]');
const registrationsList = document.querySelector('[data-parent-registrations]');
const myTeamsList = document.querySelector('[data-parent-my-teams]');
const myTeamsSection = document.querySelector('[data-parent-my-teams-section]');
const programList = document.querySelector('[data-parent-programs]');
const passwordSetup = document.querySelector('[data-parent-set-password]');
const rolePasswordSetup = document.querySelector('[data-role-set-password]');
const accountContent = document.querySelector('[data-parent-account-content]');
const allowedViews = new Set(['dashboard', 'account', 'players', 'registrations', 'payments', 'teams']);
const activeView = new URLSearchParams(window.location.search).get('view');
let requestedFamilyView = allowedViews.has(activeView) ? activeView : 'dashboard';
// Keep old bookmarks working after Players is combined into Family Account.
if (requestedFamilyView === 'players') requestedFamilyView = 'account';
// Keep the teams view closed until the signed-in account's actual team access
// has been checked. Accounts without team access should not see this feature.
let familyView = requestedFamilyView === 'teams' ? 'account' : requestedFamilyView;
const teamViewLink = document.querySelector('[data-family-view-link="teams"]');
const teamViewSection = document.querySelector('[data-family-view="teams"]');
const authHashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const authQueryParams = new URLSearchParams(window.location.search);
// Supabase may return invitation/recovery links as a hash (type=invite) or
// as a PKCE callback (?code=...). Keep the profile/password setup form active
// for either callback shape so invited parents cannot skip their details.
let passwordSetupRequired = ['invite', 'recovery'].includes(authHashParams.get('type'))
  || ['invite', 'recovery'].includes(authQueryParams.get('type'))
  || authQueryParams.get('invite') === '1'
  || Boolean(authQueryParams.get('code'));
let roleSetupCompleted = false;
let guestInviteNoticeActive = false;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function prepareGuestRegistrationAccount() {
  if (authQueryParams.get('create-account') !== '1') return;
  let inviteRequested = false;
  try { inviteRequested = sessionStorage.getItem('kha_pending_guest_invite_requested') === 'true'; } catch { /* Continue with normal account creation if storage is unavailable. */ }
  let accountDraft = {};
  try {
    accountDraft = JSON.parse(sessionStorage.getItem('kha_pending_guest_registration') || '{}');
  } catch { /* Fall back to the saved email if the form details are unavailable. */ }
  if (!accountDraft.email) {
    try { accountDraft.email = sessionStorage.getItem('kha_pending_registration_email') || ''; } catch { /* The email can still be entered manually. */ }
  }
  if (inviteRequested) {
    guestInviteNoticeActive = true;
    authArea.hidden = true;
    const destination = accountDraft.email ? ` to ${accountDraft.email}` : '';
    showMessage(`Your registration was received. We sent a secure account setup email${destination}. Use the link in that email to confirm your address and choose a password. This page is just to let you know the email was sent. Check your spam or junk folder if you do not see it.`, 'success');
    return;
  }
  authArea.hidden = false;
  showAuthMode('signup');
  for (const [name, value] of Object.entries(accountDraft)) {
    const input = document.querySelector(`[data-parent-signup] [name="${name}"]`);
    if (input && typeof value === 'string' && !input.value) input.value = value;
  }
  showMessage('Use the same email address as your registration. After you confirm your email and sign in, matching unlinked registrations will be added to this account. If you already have an account, sign in with that email instead.', 'success');
}

function setFamilyView(view) {
  familyView = view;
  document.body.classList.toggle('family-dashboard-active', view === 'dashboard');
  document.querySelectorAll('[data-family-view]').forEach(section => { section.hidden = section.dataset.familyView !== view; });
  document.querySelectorAll('[data-family-view-link]').forEach(link => {
    if (link.dataset.familyViewLink === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

setFamilyView(familyView);
if (teamViewLink) teamViewLink.hidden = true;
if (teamViewSection) teamViewSection.hidden = true;

function showMessage(text, kind = 'error') {
  messageBox.textContent = text;
  messageBox.className = `alert ${kind}`;
  messageBox.hidden = !text;
}

const familyPaymentLoader = mountPayments(client, document.querySelector('[data-parent-payment-list]'),
  document.querySelector('[data-parent-payment-message]'));
async function loadFamilyPayments() { await familyPaymentLoader(); }
function showAuthMode(mode) {
  document.querySelector('[data-parent-signin]').hidden = mode !== 'signin';
  document.querySelector('[data-parent-signup]').hidden = mode !== 'signup';
  document.querySelector('[data-parent-forgot]').hidden = mode !== 'forgot';
  showMessage('');
}

function validateBirthDate(value) {
  if (!value) return false;
  const date = new Date(`${value}T00:00:00`);
  const now = new Date();
  const earliest = new Date(now.getFullYear() - 25, now.getMonth(), now.getDate());
  return !Number.isNaN(date.getTime()) && date <= now && date >= earliest;
}

function profileValues(form) {
  const values = new FormData(form);
  return {
    first_name: String(values.get('first_name') || '').trim(),
    last_name: String(values.get('last_name') || '').trim(),
    date_of_birth: String(values.get('date_of_birth') || ''),
    street_number: String(values.get('street_number') || '').trim(),
    postal_code: String(values.get('postal_code') || '').trim(),
    province: String(values.get('province') || '').trim(),
    medical_information: String(values.get('medical_information') || '').trim()
  };
}

const parentProfileFields = ['first_name','last_name','phone','street_number','postal_code','province','second_guardian_first','second_guardian_last','second_guardian_email','second_guardian_phone','second_guardian_street_number','second_guardian_postal_code','second_guardian_province','emergency_name','emergency_relationship','emergency_phone'];

function parentProfileValues(form) {
  const values = new FormData(form);
  return Object.fromEntries(parentProfileFields.map(field => [`profile_${field}`, String(values.get(`profile_${field}`) || '').trim()]));
}

function profileInitials(first, last) {
  return [first, last].map(value => Array.from(String(value || '').trim())[0] || '').join('').toUpperCase() || 'K';
}

async function loadParentProfile() {
  const { data: sessionData } = await client.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId || !parentProfileForm) return;
  const { data, error } = await client.from('parent_profiles').select('*').eq('user_id', userId).maybeSingle();
  if (error) {
    showMessage('Parent contact details could not be loaded. Please refresh and try again.');
    return;
  }
  parentProfileFields.forEach(field => {
    const input = parentProfileForm.elements.namedItem(`profile_${field}`);
    if (input) input.value = data?.[field] || '';
  });
  if (!data) {
    parentProfileSummary.innerHTML = '<p class="parent-empty-state">Your parent contact details have not been saved yet. Add them so they are ready when you register.</p><button class="button button-gold" data-parent-profile-edit type="button">ADD PARENT DETAILS <b>↗</b></button>';
    return;
  }
  const line = (label, value) => value ? `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>` : '';
  const email = document.querySelector('[data-parent-email]')?.textContent || '';
  const second = [data.second_guardian_first, data.second_guardian_last].filter(Boolean).join(' ');
  parentProfileSummary.innerHTML = `
    <div class="family-identity-card">
      <span class="family-identity-initials" aria-hidden="true">${escapeHtml(profileInitials(data.first_name, data.last_name))}</span>
      <div class="family-identity-name"><p>PRIMARY GUARDIAN</p><h3>${escapeHtml(data.first_name)} ${escapeHtml(data.last_name)}</h3><span>${escapeHtml(email)}</span></div>
      <button class="family-identity-edit" data-parent-profile-edit type="button">EDIT PROFILE</button>
    </div>
    <details class="family-contact-details"><summary>Contact &amp; emergency details <span class="family-payment-chevron" aria-hidden="true"></span></summary>
      <div class="family-contact-sections">
        <section><h4>Contact information</h4><dl class="family-profile-details">${line('PHONE', data.phone)}${line('STREET & NUMBER', data.street_number)}${line('POST CODE', data.postal_code)}${line('PROVINCE', data.province)}</dl></section>
        ${second ? `<section><h4>Second guardian</h4><dl class="family-profile-details">${line('NAME', second)}${line('EMAIL', data.second_guardian_email)}${line('PHONE', data.second_guardian_phone)}${line('ADDRESS', [data.second_guardian_street_number, data.second_guardian_postal_code, data.second_guardian_province].filter(Boolean).join(', '))}</dl></section>` : ''}
        <section><h4>Emergency contact</h4><dl class="family-profile-details">${line('NAME', data.emergency_name)}${line('RELATIONSHIP', data.emergency_relationship)}${line('PHONE', data.emergency_phone)}</dl></section>
      </div>
    </details>`;
}

async function saveParentProfile(event) {
  event.preventDefault();
  const values = parentProfileValues(event.currentTarget);
  const secondFields = parentProfileFields.filter(field => field.startsWith('second_guardian_'));
  const secondValues = secondFields.map(field => values[`profile_${field}`]);
  if (secondValues.some(Boolean) && secondValues.some(value => !value)) {
    showMessage('Complete all second parent / guardian fields, or leave them all blank.');
    return;
  }
  const { data: sessionData } = await client.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) { showMessage('Sign in again to save parent details.'); return; }
  const record = Object.fromEntries(parentProfileFields.map(field => [field, values[`profile_${field}`] || null]));
  Object.assign(record, { user_id: userId, updated_at: new Date().toISOString() });
  const { error } = await client.from('parent_profiles').upsert(record, { onConflict: 'user_id' });
  if (error) {
    showMessage('Parent contact details could not be saved. Check the required fields and try again.');
    return;
  }
  parentProfileForm.hidden = true;
  passwordChangeForm.hidden = true;
  passwordChangeForm.reset();
  parentProfileSummary.hidden = false;
  await loadParentProfile();
  showMessage('Parent contact details saved for future registrations.', 'success');
}

function renderChildProfiles(children) {
  childCount.textContent = `${children.length} SAVED`;
  if (!children.length) {
    childrenList.innerHTML = '<p class="parent-empty-state">No players saved yet. Choose “Add a player” to create the first profile.</p>';
    return;
  }
  childrenList.innerHTML = children.map(child => `
    <article class="parent-child-card">
      <div class="family-player-identity"><span class="family-player-initials" aria-hidden="true">${escapeHtml(profileInitials(child.first_name, child.last_name))}</span>
        <div><h2>${escapeHtml(child.first_name)} ${escapeHtml(child.last_name)}</h2><p class="family-player-age">Age group <strong>${escapeHtml(ageGroupForBirthDate(child.date_of_birth) || 'Not available')}</strong></p></div></div>
      <div class="parent-player-actions"><button class="parent-text-button" data-child-details-toggle type="button" aria-expanded="false">VIEW DETAILS</button><button class="parent-text-button" data-child-edit-toggle type="button">EDIT</button><button class="parent-delete-button" type="button" data-child-delete="${escapeHtml(child.id)}">Delete</button></div>
      <dl class="parent-player-details" data-child-details hidden><div><dt>DATE OF BIRTH</dt><dd>${escapeHtml(child.date_of_birth)}</dd></div><div><dt>AGE GROUP</dt><dd>${escapeHtml(ageGroupForBirthDate(child.date_of_birth) || 'Not available')}</dd></div><div><dt>STREET & NUMBER</dt><dd>${escapeHtml(child.street_number)}</dd></div><div><dt>POST CODE</dt><dd>${escapeHtml(child.postal_code)}</dd></div><div><dt>PROVINCE</dt><dd>${escapeHtml(child.province)}</dd></div><div class="parent-player-medical"><dt>MEDICAL INFORMATION / ALLERGIES</dt><dd>${escapeHtml(child.medical_information || 'None provided')}</dd></div></dl>
      <form class="parent-account-form" data-child-edit="${escapeHtml(child.id)}" hidden>
        <div class="form-row"><label>First name <b>*</b><input name="first_name" maxlength="80" value="${escapeHtml(child.first_name)}" required></label><label>Last name <b>*</b><input name="last_name" maxlength="80" value="${escapeHtml(child.last_name)}" required></label></div>
        <label>Date of birth <b>*</b><input name="date_of_birth" type="date" value="${escapeHtml(child.date_of_birth)}" required></label>
        <p class="age-group-preview" data-age-group-preview>${ageGroupMessage(child.date_of_birth)}</p>
        <div class="address-fields"><label>Street &amp; number <b>*</b><input name="street_number" maxlength="300" value="${escapeHtml(child.street_number)}" required></label><div class="form-row"><label>Post code <b>*</b><input name="postal_code" maxlength="16" value="${escapeHtml(child.postal_code)}" required></label><label>Province <b>*</b><input name="province" maxlength="80" value="${escapeHtml(child.province)}" required></label></div></div>
        <label>Medical information / allergies<textarea name="medical_information" rows="3" maxlength="3000">${escapeHtml(child.medical_information)}</textarea></label>
        <div class="parent-child-actions"><button class="button button-gold" type="submit">SAVE CHANGES <b>↗</b></button><button class="parent-cancel-button" data-child-edit-cancel type="button">CANCEL</button></div>
      </form>
    </article>`).join('');
  childrenList.querySelectorAll('[data-child-edit]').forEach(form => {
    form.addEventListener('submit', saveChildProfile);
    const dateInput = form.elements.namedItem('date_of_birth');
    const preview = form.querySelector('[data-age-group-preview]');
    const updateAgeGroup = () => { preview.innerHTML = ageGroupMessage(dateInput.value); };
    dateInput.addEventListener('input', updateAgeGroup);
    dateInput.addEventListener('change', updateAgeGroup);
  });
  childrenList.querySelectorAll('[data-child-delete]').forEach(button => button.addEventListener('click', deleteChildProfile));
  childrenList.querySelectorAll('[data-child-details-toggle]').forEach(button => button.addEventListener('click', () => {
    const details = button.closest('.parent-child-card').querySelector('[data-child-details]');
    details.hidden = !details.hidden;
    button.setAttribute('aria-expanded', String(!details.hidden));
    button.textContent = details.hidden ? 'VIEW DETAILS' : 'HIDE DETAILS';
  }));
  childrenList.querySelectorAll('[data-child-edit-toggle]').forEach(button => button.addEventListener('click', () => {
    const form = button.closest('.parent-child-card').querySelector('[data-child-edit]');
    form.hidden = false;
    button.closest('.parent-child-card').querySelector('[data-child-details]').hidden = true;
    button.closest('.parent-child-card').querySelector('[data-child-details-toggle]').setAttribute('aria-expanded', 'false');
    button.closest('.parent-child-card').querySelector('[data-child-details-toggle]').textContent = 'VIEW DETAILS';
  }));
  childrenList.querySelectorAll('[data-child-edit-cancel]').forEach(button => button.addEventListener('click', () => { button.closest('[data-child-edit]').hidden = true; }));
}

let registrationSeasonSelection = null;

function registrationSeason(row, type, sessionDates) {
  if (type === 'tryout') {
    const dates = (Array.isArray(row.sessions_snapshot) ? row.sessions_snapshot : []).map(s => s.session_date).filter(Boolean).sort();
    return seasonForDate(dates[0]);
  }
  const program = Array.isArray(row.program) ? row.program[0] : row.program;
  const session = seasonForDate(sessionDates.get(String(row.id)));
  if (session !== null) return session;
  const start = seasonForDate(program?.program_start_date);
  if (start !== null) return start;
  const match = String(program?.season || '').match(/\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function registrationEntry(row, type) {
  const program = Array.isArray(row.program) ? row.program[0] : row.program;
  let title, status, facts, actions;
  if (type === 'program') {
    title = program?.title || row.program_type || 'Program';
    status = row.registration_cancelled ? 'Cancelled' : row.admin_approved ? 'Approved' : 'Pending admin approval';
    const selected = Array.isArray(row.selected_session_ids) ? row.selected_session_ids : null;
    const start = program?.program_start_date ? 'Starts ' + new Date(program.program_start_date + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    const count = selected ? selected.length + ' selected session' + (selected.length === 1 ? '' : 's') : program?.session_count ? program.session_count + ' sessions' : '';
    const fee = Number(String(program?.fee ?? '').replace(/,/g, ''));
    const sessionPrice = program?.session_price_cents != null
      ? new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(Number(program.session_price_cents) / 100)
      : Number(program?.session_count) > 0 && Number.isFinite(fee) && program?.fee
      ? new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(fee / Number(program.session_count)) : '';
    const availability = program?.single_session_available && !selected
      ? 'Single sessions available' + (sessionPrice ? ' · ' + sessionPrice + ' per session' : ' · Contact the academy for the per-session price') : '';
    facts = [program?.season, program?.dates, start, program?.session_schedule, count, availability, program?.location, program?.age_groups, program?.fee].filter(Boolean);
    actions = (paymentRecordsForRegistration.has(String(row.id)) ? '<a class="parent-cancel-button" href="?view=payments&amp;payment=program-' + encodeURIComponent(row.id) + '">VIEW PAYMENT DETAILS</a>' : '') +
      (!row.registration_cancelled ? '<button class="parent-cancel-button parent-registration-delete" style="color:#9b3027" type="button" data-registration-delete="' + escapeHtml(row.id) + '">DELETE REGISTRATION</button>' : '');
  } else {
    title = row.tryout?.title || 'Tryout';
    status = row.registration_status === 'cancelled' ? 'Cancelled' : 'Registered';
    const schedule = Array.isArray(row.sessions_snapshot) ? row.sessions_snapshot : [];
    facts = [row.tryout?.team_name, ...schedule.map(s => [s.session_title, s.session_date, s.location].filter(Boolean).join(' · '))].filter(Boolean);
    actions = (Number(row.amount_due_cents) > 0 ? '<a class="parent-cancel-button" href="?view=payments&amp;payment=tryout-' + encodeURIComponent(row.id) + '">VIEW PAYMENT DETAILS</a>' : '') +
      (row.registration_status === 'active' ? '<button class="parent-cancel-button parent-registration-delete" style="color:#9b3027" type="button" data-tryout-delete="' + escapeHtml(row.id) + '">DELETE REGISTRATION</button>' : '');
  }
  return '<details class="family-registration-item"><summary><span class="family-payment-name"><span class="family-payment-type">' +
    (type === 'program' ? 'Program' : 'Tryout') + '</span><strong>' + escapeHtml(title) + '</strong></span>' +
    '<span class="parent-registration-state">' + escapeHtml(status) + '</span><span class="family-payment-chevron" aria-hidden="true"></span></summary>' +
    '<div class="family-registration-detail">' + (facts.length ? facts.map(f => '<p>' + escapeHtml(f) + '</p>').join('') : '') +
    '<div class="parent-player-actions">' + actions + '</div></div></details>';
}

let paymentRecordsForRegistration = new Set();

function renderRegistrations(registrations, userId, tryouts = [], paymentRecords = [], sessionDates = new Map()) {
  if (!registrations.length && !tryouts.length) {
    registrationsList.innerHTML = '<p class="parent-empty-state">No registrations are linked to your family account yet. Sign in before submitting a registration to see it here.</p>';
    return;
  }
  paymentRecordsForRegistration = new Set(paymentRecords.filter(r => r.source_type === 'program').map(r => String(r.source_id)));
  const entries = [...registrations.map(row => ({ row, type: 'program' })), ...tryouts.map(row => ({ row, type: 'tryout' }))]
    .map(entry => ({ ...entry, season: registrationSeason(entry.row, entry.type, sessionDates) }));
  const current = currentSeason();
  const years = [...new Set(entries.map(e => e.season).filter(y => y !== null).concat(current))].sort((a, b) => b - a);
  const unknown = entries.some(e => e.season === null);
  if (registrationSeasonSelection === null) registrationSeasonSelection = entries.some(e => e.season === current) ? String(current) : 'all';
  const openPlayers = new Set([...registrationsList.querySelectorAll('.family-registration-group[open]')].map(el => el.dataset.playerKey));
  const options = years.map(y => '<option value="' + y + '"' + (String(y) === registrationSeasonSelection ? ' selected' : '') + '>' + seasonLabel(y) + (y === current ? ' · Current' : '') + '</option>').join('') +
    (unknown ? '<option value="unknown"' + (registrationSeasonSelection === 'unknown' ? ' selected' : '') + '>Season not set</option>' : '') +
    '<option value="all"' + (registrationSeasonSelection === 'all' ? ' selected' : '') + '>All seasons</option>';
  const visible = entries.filter(e => registrationSeasonSelection === 'all' || (registrationSeasonSelection === 'unknown' ? e.season === null : e.season === Number(registrationSeasonSelection)));
  const players = new Map();
  visible.forEach(entry => {
    const row = entry.row;
    const name = [row.player_first, row.player_last].map(v => String(v || '').trim().toLowerCase()).join('|');
    const key = row.date_of_birth ? name + '|' + row.date_of_birth : entry.type + '-' + row.id;
    if (!players.has(key)) players.set(key, []);
    players.get(key).push(entry);
  });
  const groups = [...players].sort((a, b) => String(a[1][0].row.player_last || '').localeCompare(String(b[1][0].row.player_last || '')) ||
    String(a[1][0].row.player_first || '').localeCompare(String(b[1][0].row.player_first || ''))).map(([key, items]) => {
    const player = items[0].row;
    const seasons = new Map();
    items.forEach(e => { if (!seasons.has(e.season)) seasons.set(e.season, []); seasons.get(e.season).push(e); });
    const sections = [...seasons].sort((a, b) => (b[0] ?? -1) - (a[0] ?? -1)).map(([year, list]) =>
      '<section class="family-registration-season"><h3>' + seasonLabel(year) + '</h3>' +
      list.map(e => registrationEntry(e.row, e.type)).join('') + '</section>').join('');
    return '<details class="family-registration-group" data-player-key="' + escapeHtml(key) + '"' + (openPlayers.has(key) ? ' open' : '') + '>' +
      '<summary><span><strong>' + escapeHtml([player.player_first, player.player_last].filter(Boolean).join(' ')) + '</strong><small>' +
      escapeHtml(ageGroupForBirthDate(player.date_of_birth) || 'Age group unavailable') + ' · ' + items.length + ' registration' + (items.length === 1 ? '' : 's') +
      '</small></span><span class="family-payment-chevron" aria-hidden="true"></span></summary><div class="family-registration-content">' + sections + '</div></details>';
  }).join('');
  registrationsList.innerHTML = '<label class="family-payment-filter">Season<select data-registration-season>' + options + '</select></label>' +
    (unknown && registrationSeasonSelection !== 'all' && registrationSeasonSelection !== 'unknown' ? '<p class="family-payment-note">Some registrations have no season set. Choose All seasons to see them.</p>' : '') +
    (groups || '<p class="parent-empty-state">No registrations for this season. Select another season to view older records.</p>');
  registrationsList.querySelector('[data-registration-season]').addEventListener('change', event => {
    registrationSeasonSelection = event.target.value;
    renderRegistrations(registrations, userId, tryouts, paymentRecords, sessionDates);
    registrationsList.querySelector('[data-registration-season]')?.focus();
  });

  const registrationsById = new Map(registrations.map(registration => [String(registration.id), registration]));
  const tryoutsById = new Map(tryouts.map(tryout => [String(tryout.id), tryout]));
  registrationsList.querySelectorAll('[data-tryout-delete]').forEach(button => {
    button.addEventListener('click', async () => {
      const tryout = tryoutsById.get(button.dataset.tryoutDelete);
      if (!tryout) return;
      if (tryout.reported_cents > 0 || tryout.confirmed_cents > 0) {
        showMessage('Contact the academy to cancel a tryout with a reported or confirmed payment.');
        return;
      }
      const title = tryout.tryout?.title || 'this tryout';
      const player = [tryout.player_first, tryout.player_last].filter(Boolean).join(' ') || 'this player';
      if (!confirm(`Delete the ${title} registration for ${player}? This cancels the registration and cannot be undone.`)) return;
      button.disabled = true;
      button.textContent = 'DELETING…';
      const { error } = await client.rpc('kha_payment_action', {
        p_action: 'cancel_tryout', p_kind: 'tryout', p_source_id: String(tryout.id)
      });
      if (error) {
        button.disabled = false;
        button.textContent = 'DELETE REGISTRATION';
        showMessage(error.message || 'That registration could not be deleted.');
        return;
      }
      showMessage('Tryout registration cancelled.', 'success');
      await loadRegistrations(userId);
    });
  });
  registrationsList.querySelectorAll('[data-registration-delete]').forEach(button => {
    button.addEventListener('click', async () => {
      const registration = registrationsById.get(button.dataset.registrationDelete);
      if (!registration) return;
      const program = Array.isArray(registration.program) ? registration.program[0] : registration.program;
      const title = program?.title || registration.program_type || 'this program';
      const player = `${registration.player_first || ''} ${registration.player_last || ''}`.trim() || 'this player';
      const approvalNotice = registration.admin_approved
        ? ' This registration is approved; deleting it also removes it from My Programs and removes access to its invoice.'
        : '';
      if (!confirm(`Delete the ${title} registration for ${player}? This permanently removes it from your registration history and cannot be undone.${approvalNotice}`)) return;

      const previousText = button.textContent;
      button.disabled = true;
      button.textContent = 'DELETING…';
      const { data, error } = await client.from('registrations')
        .delete()
        .eq('id', registration.id)
        .eq('family_user_id', userId)
        .select('id');
      if (error || !data?.length) {
        button.disabled = false;
        button.textContent = previousText;
        showMessage('That registration could not be deleted. Please refresh and try again.');
        return;
      }
      showMessage('Registration deleted.', 'success');
      await loadRegistrations(userId);
    });
  });
}

function invoiceAmount(value) {
  const numeric = String(value ?? '').trim().replace(/,/g, '').replace(/[^\d.-]/g, '');
  const amount = Number(numeric);
  return numeric && Number.isFinite(amount) ? amount : null;
}

function invoiceMoney(value) {
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(value);
}

async function openRegistrationInvoice(registration, button) {
  const invoiceWindow = window.open('', '_blank');
  if (!invoiceWindow) {
    showMessage('Please allow pop-ups for this site to open the printable invoice.');
    return;
  }

  const previousText = button.textContent;
  button.disabled = true;
  button.textContent = 'PREPARING INVOICE…';
  invoiceWindow.document.write('<!doctype html><title>Preparing invoice…</title><p style="font:16px Arial;padding:24px">Preparing your invoice…</p>');
  invoiceWindow.document.close();

  try {
    const program = Array.isArray(registration.program) ? registration.program[0] : registration.program;
    const selectedIds = Array.isArray(registration.selected_session_ids) ? registration.selected_session_ids : null;
    let selectedSessions = [];
    if (selectedIds?.length) {
      const { data, error } = await client.from('program_sessions')
        .select('id,session_date,start_time,location')
        .in('id', selectedIds);
      if (error) throw error;
      const byId = new Map((data || []).map(session => [String(session.id), session]));
      selectedSessions = selectedIds.map(id => byId.get(String(id))).filter(Boolean);
      if (selectedSessions.length !== selectedIds.length) throw new Error('One or more selected session details are unavailable.');
      selectedSessions.sort((a, b) => `${a.session_date} ${a.start_time || ''}`.localeCompare(`${b.session_date} ${b.start_time || ''}`));
    }

    const fee = invoiceAmount(program?.fee);
    const sessionCount = Number(program?.session_count);
    const legacyTotal = selectedIds
      ? (fee === null || !Number.isInteger(sessionCount) || sessionCount < 1 ? null : Math.round((Math.round((fee / sessionCount + Number.EPSILON) * 100) * selectedIds.length)))
      : fee === null ? null : Math.round(fee * 100);
    const totalCents = registration.amount_due_cents === null || registration.amount_due_cents === undefined
      ? legacyTotal
      : Number(registration.amount_due_cents);
    const confirmedCents = Number.isFinite(Number(registration.confirmed_cents))
      ? Number(registration.confirmed_cents)
      : (registration.payments || []).filter(payment => payment.status === 'confirmed').reduce((sum, payment) => sum + Number(payment.amount_cents || 0), 0);
    const balanceCents = registration.balance_cents === null || registration.balance_cents === undefined
      ? (totalCents === null ? null : Math.max(0, totalCents - confirmedCents))
      : Number(registration.balance_cents);
    const total = totalCents === null ? null : totalCents / 100;
    const confirmedTotal = confirmedCents / 100;
    const balance = balanceCents === null ? null : balanceCents / 100;
    const perSession = selectedIds?.length && totalCents !== null
      ? Math.round(totalCents / selectedIds.length) / 100
      : null;
    const paymentRows = Array.isArray(registration.payments) ? registration.payments : [];
    const lines = selectedIds
      ? selectedSessions.map(session => {
          const label = `${formatProgramSessionDate(session.session_date)}${session.start_time ? ` · ${session.start_time.slice(0, 5)}` : ''}${session.location ? ` · ${session.location}` : ''}`;
          return `<tr><td>${escapeHtml(label)}</td><td>1</td><td>${perSession === null ? 'Contact academy' : escapeHtml(invoiceMoney(perSession))}</td><td>${perSession === null ? 'Contact academy' : escapeHtml(invoiceMoney(perSession))}</td></tr>`;
        }).join('')
      : `<tr><td>${escapeHtml(`${program?.title || registration.program_type || 'Program'}${program?.season ? ` · ${program.season}` : ''} — full program`)}</td><td>1</td><td>${total === null ? 'Contact academy' : escapeHtml(invoiceMoney(total))}</td><td>${total === null ? 'Contact academy' : escapeHtml(invoiceMoney(total))}</td></tr>`;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date());
    const invoiceNumber = `KHA-${String(registration.id).padStart(6, '0')}`;
    const logoUrl = new URL('assets/kha-logo.png', window.location.href).href;
    const parentName = [registration.guardian_first, registration.guardian_last].filter(Boolean).join(' ') || registration.guardian_name || '';
    const priceSummary = total === null
      ? '<p>Contact the academy to confirm the registration amount.</p>'
      : `<div class="summary-row"><span>Registration amount</span><strong>${escapeHtml(invoiceMoney(total))}</strong></div><div class="summary-row"><span>Confirmed payments</span><strong>${escapeHtml(invoiceMoney(confirmedTotal))}</strong></div><div class="summary-row balance-row"><span>Remaining balance</span><strong>${balance === null ? 'Contact academy' : escapeHtml(invoiceMoney(balance))}</strong></div>`;
    const paymentHistory = paymentRows.length
      ? `<h2 class="section-title">Payment history</h2><table class="items payment-items"><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead><tbody>${paymentRows.map(payment => `<tr><td>${escapeHtml(payment.payment_date || '')}</td><td>${escapeHtml(paymentMethodLabel(payment.method))}</td><td>${escapeHtml(invoiceMoney(Number(payment.amount_cents || 0) / 100))}</td><td>${escapeHtml(payment.status === 'reported' ? 'Awaiting verification' : payment.status)}</td><td>${escapeHtml(payment.reference || '—')}</td></tr>`).join('')}</tbody></table>`
      : '<h2 class="section-title">Payment history</h2><p>No payments have been reported for this registration.</p>';

    invoiceWindow.document.open();
    invoiceWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Invoice ${escapeHtml(invoiceNumber)} | Kings Hockey Academy</title><style>
      *{box-sizing:border-box}body{margin:0;background:#f6f1e5;color:#171717;font:14px Arial,Helvetica,sans-serif}.invoice{max-width:820px;margin:32px auto;padding:42px;background:#fffefa;border:1px solid #ddd5c5}.top{display:flex;justify-content:space-between;align-items:center;gap:24px;border-bottom:3px solid #d9ad4b;padding-bottom:22px}.brand-lockup{display:flex;align-items:center;gap:15px}.academy-logo{width:118px;height:100px;object-fit:cover;object-position:center;flex:none}.brand{font:700 24px Georgia,serif}.brand span{display:block;margin-top:6px;color:#9b711f;font:700 10px Arial;letter-spacing:.18em}.meta{text-align:right;color:#5f594d;font-size:12px;line-height:1.8}.label{color:#8c6b28;font-size:10px;font-weight:bold;letter-spacing:.16em;text-transform:uppercase}.parties{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin:28px 0}.parties p{margin:7px 0;line-height:1.6}.title{margin:28px 0 8px;font:700 30px Georgia,serif}.section-title{margin:28px 0 10px;font:700 20px Georgia,serif}.sub{margin:0 0 22px;color:#686255}.items{width:100%;border-collapse:collapse}.items th,.items td{padding:12px 9px;border-bottom:1px solid #e5dece;text-align:left;vertical-align:top}.items th{background:#f4f0e6;color:#635b4b;font-size:10px;letter-spacing:.1em;text-transform:uppercase}.items th:not(:first-child),.items td:not(:first-child){text-align:right;white-space:nowrap}.summary{max-width:390px;margin:20px 0 0 auto}.summary-row{display:flex;justify-content:space-between;gap:15px;padding:8px 0;border-bottom:1px solid #e5dece}.summary-row strong{white-space:nowrap}.balance-row{font-size:16px}.payment{margin-top:24px;padding:18px;border-left:3px solid #d9ad4b;background:#f4f0e6;line-height:1.7}.payment strong{display:block;margin-bottom:6px}.notice{margin-top:20px;color:#716a5d;font-size:11px;line-height:1.6}.actions{display:flex;justify-content:center;margin:24px auto}.actions button{padding:13px 18px;border:0;background:#d9ad4b;color:#171717;font-weight:bold;letter-spacing:.08em;cursor:pointer}@media print{body{background:#fff}.invoice{margin:0 auto;padding:20px;border:0;max-width:none}.actions{display:none}@page{margin:14mm}}@media(max-width:620px){.invoice{margin:0;padding:22px}.top{flex-direction:column;align-items:flex-start}.meta{text-align:left}.academy-logo{width:96px;height:82px}.brand-lockup{gap:11px}.brand{font-size:21px}.parties{grid-template-columns:1fr}.items th,.items td{padding:8px 5px;font-size:11px}}
      </style></head><body><main class="invoice"><header class="top"><div class="brand-lockup"><img class="academy-logo" src="${escapeHtml(logoUrl)}" alt="Kings Hockey Academy logo"><div class="brand">KINGS HOCKEY ACADEMY<span>PLAYER REGISTRATION INVOICE</span></div></div><div class="meta"><strong>${escapeHtml(invoiceNumber)}</strong><br>Issued ${escapeHtml(today)}<br>CAD</div></header><h1 class="title">Invoice</h1><p class="sub">Registration charges for ${escapeHtml(program?.title || registration.program_type || 'program')}</p><section class="parties"><div><span class="label">Billed to</span><p><strong>${escapeHtml(parentName || 'Parent / guardian')}</strong><br>${escapeHtml(registration.email || '')}<br>${escapeHtml(registration.phone || '')}</p></div><div><span class="label">Player</span><p><strong>${escapeHtml(`${registration.player_first || ''} ${registration.player_last || ''}`.trim())}</strong><br>${program?.season ? `${escapeHtml(program.season)}<br>` : ''}${escapeHtml(program?.location || '')}</p></div></section><table class="items"><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${lines}</tbody></table><section class="summary">${priceSummary}</section>${paymentHistory}<section class="payment"><strong>Payment information</strong>Payments by e-transfer, cash, or cheque are recorded here. E-transfer: <a href="mailto:kingshockeyacademyns@gmail.com">kingshockeyacademyns@gmail.com</a>. Reported payments do not reduce the balance until confirmed by the academy.</section><p class="notice">The remaining balance includes confirmed payments only. For a PDF copy, choose <strong>Save as PDF</strong> in the print dialog.</p><div class="actions"><button type="button" onclick="window.print()">DOWNLOAD / PRINT INVOICE</button></div></main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),250));</script></body></html>`);
    invoiceWindow.document.close();
    invoiceWindow.focus();
  } catch (error) {
    console.error('Invoice could not be prepared:', error);
    invoiceWindow.close();
    showMessage('The invoice could not be prepared. Please refresh and try again.');
  } finally {
    button.disabled = false;
    button.textContent = previousText;
  }
}

const TEAM_INFO = {
  'nova-scotia-kings': { name: 'Nova Scotia Kings', page: 'teams/nova-scotia-kings.html' },
  'nova-scotia-vipers': { name: 'Nova Scotia Vipers', page: 'teams/nova-scotia-vipers.html' },
  'quebec-predators': { name: 'Quebec Predators', page: 'teams/quebec-predators.html' },
  'montreal-sentinels': { name: 'Montreal Sentinels', page: 'teams/montreal-sentinels.html' }
};
const TEAM_AGE_GROUPS = ['U9', 'U11', 'U13', 'U15'];
const STAFF_ROLE_LABELS = {
  head_coach: 'Head Coach',
  assistant_coach: 'Assistant Coach',
  team_manager: 'Team Manager',
  team_staff: 'Team Staff'
};
const STAFF_RESPONSIBILITY_LABELS = {
  'roster.view': 'View roster', 'roster.manage': 'Manage roster',
  'schedule.view': 'View schedule', 'schedule.manage': 'Manage schedule',
  'tryouts.view': 'View tryouts', 'tryouts.manage': 'Manage tryouts'
};

function programHubInitials(name) {
  return String(name || '').trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0] || '').join('').toLocaleUpperCase() || 'K';
}

function renderMyTeams(staffMemberships, parentAssignments, childrenById, staffName = '') {
  const people = new Map();
  const addTeam = (personKey, name, type, slug, ageGroup) => {
    if (!TEAM_INFO[slug] || !TEAM_AGE_GROUPS.includes(ageGroup)) return null;
    if (!people.has(personKey)) people.set(personKey, { name, type, teams: new Map() });
    const person = people.get(personKey);
    const key = `${slug}|${ageGroup}`;
    if (!person.teams.has(key)) person.teams.set(key, { slug, ageGroup, roles: new Set(), responsibilities: new Set() });
    return person.teams.get(key);
  };
  staffMemberships.forEach(membership => {
    const age = String(membership.age_group || '').toUpperCase();
    TEAM_AGE_GROUPS.filter(group => !age || age === 'ALL' || age === group).forEach(group => {
      const team = addTeam('staff', staffName || 'My staff assignments', 'Staff', membership.team_slug, group);
      if (!team) return;
      team.roles.add(STAFF_ROLE_LABELS[membership.staff_role] || 'Team Staff');
      (membership.responsibilities || []).forEach(value => team.responsibilities.add(value));
    });
  });
  parentAssignments.forEach(assignment => {
    const child = childrenById.get(assignment.player_id);
    if (!child) return;
    const name = [child.first_name, child.last_name].filter(Boolean).join(' ') || 'Player';
    addTeam(`player:${assignment.player_id}`, name, 'Player', assignment.team_slug, assignment.age_group);
  });
  const list = [...people.values()].sort((a,b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  if (!list.length) { myTeamsList.innerHTML = ''; return false; }
  myTeamsList.innerHTML = list.map(person => {
    const teams = [...person.teams.values()].sort((a,b) => TEAM_INFO[a.slug].name.localeCompare(TEAM_INFO[b.slug].name) || a.ageGroup.localeCompare(b.ageGroup));
    const rows = teams.map(team => {
      const info = TEAM_INFO[team.slug];
      const responsibilities = [...team.responsibilities].map(value => STAFF_RESPONSIBILITY_LABELS[value]).filter(Boolean);
      const href = `team-age-group.html?team=${encodeURIComponent(team.slug)}&age_group=${encodeURIComponent(team.ageGroup)}`;
      return `<details class="program-hub-item"><summary><span><strong>${escapeHtml(info.name)}</strong><small>${escapeHtml(team.ageGroup)} age group</small></span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
        <div class="program-hub-detail">${team.roles.size ? `<p><b>Staff role</b> ${escapeHtml([...team.roles].join(', '))}</p>` : ''}${responsibilities.length ? `<p><b>Responsibilities</b> ${escapeHtml(responsibilities.join(' · '))}</p>` : ''}
        <div class="program-hub-actions"><a class="button button-gold" href="${href}">OPEN TEAM AREA <b>↗</b></a><a class="program-hub-link" href="${escapeHtml(info.page)}">Team information ↗</a></div></div></details>`;
    }).join('');
    return `<details class="program-hub-group"><summary><span class="program-hub-avatar" aria-hidden="true">${escapeHtml(programHubInitials(person.name))}</span><span class="program-hub-name"><strong>${escapeHtml(person.name)}</strong><small>${person.type} · ${teams.length} team assignment${teams.length === 1 ? '' : 's'}</small></span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
      <div class="program-hub-group-content">${rows}</div></details>`;
  }).join('');
  return true;
}

async function loadMyTeams(user) {
  const userId = user.id;
  myTeamsList.innerHTML = '';
  const [staffResult, childrenResult] = await Promise.all([
    client.from('team_staff_memberships').select('team_slug,staff_role,age_group,responsibilities').eq('user_id', userId).eq('is_active', true),
    client.from('parent_children').select('id,first_name,last_name')
  ]);

  if (staffResult.error) {
    // Fail closed if staff access cannot be verified.
    return false;
  }

  const staffMemberships = staffResult.data || [];
  let staffName = '';
  if (staffMemberships.length) {
    const metadata = user.user_metadata || {};
    staffName = [metadata.first_name || metadata.given_name, metadata.last_name || metadata.family_name].filter(Boolean).join(' ') || metadata.full_name || metadata.name || '';
    try {
      const { data: profile } = await client.from('parent_profiles').select('first_name,last_name').eq('user_id', userId).maybeSingle();
      if (profile) staffName = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || staffName;
    } catch { /* Staff accounts may not have a family profile. */ }
  }
  if (childrenResult.error) {
    // Preserve verified staff access, but do not infer family team access.
    return renderMyTeams(staffMemberships, [], new Map(), staffName);
  }
  const children = childrenResult.data || [];
  const childrenById = new Map(children.map(child => [child.id, child]));
  const playerIds = children.map(child => child.id).filter(Boolean);
  let assignmentsResult = { data: [], error: null };
  if (playerIds.length) {
    assignmentsResult = await client.from('team_age_group_access')
      .select('team_slug,age_group,player_id')
      .in('player_id', playerIds)
      .not('player_id', 'is', null);
  }

  if (assignmentsResult.error) {
    // Preserve verified staff access, but do not infer family team access.
    return renderMyTeams(staffMemberships, [], childrenById, staffName);
  }
  return renderMyTeams(staffMemberships, assignmentsResult.data || [], childrenById, staffName);
}

function halifaxTodayKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Halifax', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}-${parts.find(part => part.type === 'day')?.value}`;
}

function formatProgramSessionDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  }).format(date);
}

async function loadApprovedPrograms(userId) {
  if (!programList) return;
  programList.innerHTML = '<p class="parent-empty-state">Loading your programs…</p>';

  const { data: registrations, error } = await client.from('registrations')
    .select('id,program_id,program_type,player_first,player_last,date_of_birth,admin_approved,selected_session_ids,program:programs(title,season,location)')
    .eq('family_user_id', userId)
    .eq('admin_approved', true)
    .not('program_id', 'is', null)
    .order('created_at', { ascending: false });

  if (error) {
    programList.innerHTML = '<p class="parent-empty-state">Your programs could not be loaded. Please refresh and try again.</p>';
    return;
  }

  const {data:cancelled,error:cancelError}=await client.rpc('kha_program_cancellation_history',{p_ids:(registrations||[]).map(r=>r.id)});
  if(cancelError&&cancelError.code!=='PGRST202') {
    programList.innerHTML = '<p class="parent-empty-state">Your programs could not be loaded. Please refresh and try again.</p>';
    return;
  }
  const cancelledIds=new Set((cancelled||[]).map(r=>String(r.registration_id)));
  if(registrations) registrations.splice(0,registrations.length,...registrations.filter(r=>!cancelledIds.has(String(r.id))));
  if (!registrations?.length) {
    programList.innerHTML = '<p class="parent-empty-state">Your programs will appear here when a registration is ready.</p>';
    return;
  }

  // Show one card per player and program even if duplicate registration rows exist.
  const uniqueRegistrations = new Map();
  registrations.forEach(registration => {
    const key = [
      registration.program_id || '',
      String(registration.player_first || '').trim().toLowerCase(),
      String(registration.player_last || '').trim().toLowerCase(),
      registration.date_of_birth || ''
    ].join('|');
    if (!uniqueRegistrations.has(key)) uniqueRegistrations.set(key, registration);
  });
  const programRegistrations = [...uniqueRegistrations.values()];

  const programIds = [...new Set(programRegistrations.map(row => row.program_id).filter(Boolean))];
  const nextSessions = new Map();
  const { data: sessions, error: sessionError } = await client.from('program_sessions')
    .select('id,program_id,session_date,start_time,location,is_cancelled')
    .in('program_id', programIds)
    .gte('session_date', halifaxTodayKey())
    .eq('is_cancelled', false)
    .order('session_date', { ascending: true })
    .order('start_time', { ascending: true });

  if (!sessionError) {
    (sessions || []).forEach(session => {
      if (!nextSessions.has(session.program_id)) nextSessions.set(session.program_id, []);
      nextSessions.get(session.program_id).push(session);
    });
  }

  const playerGroups = new Map();
  programRegistrations.forEach(registration => {
    const key = [registration.player_first, registration.player_last, registration.date_of_birth]
      .map(value => String(value || '').trim().toLowerCase()).join('|');
    if (!playerGroups.has(key)) playerGroups.set(key, []);
    playerGroups.get(key).push(registration);
  });
  programList.innerHTML = [...playerGroups.values()].map(registrations => {
    const first = registrations[0];
    const playerName = [first.player_first, first.player_last].filter(Boolean).join(' ') || 'Player';
    const items = registrations.map(registration => {
    const program = Array.isArray(registration.program) ? registration.program[0] : registration.program;
    const selectedIds = Array.isArray(registration.selected_session_ids) ? registration.selected_session_ids : null;
    const session = (nextSessions.get(registration.program_id) || []).find(item => !selectedIds || selectedIds.includes(item.id));
    const title = program?.title || registration.program_type || 'Program';
    const sessionMode = selectedIds ? 'INDIVIDUAL SESSIONS' : (program?.season || 'PROGRAM');
    const nextSession = session
      ? `${escapeHtml(formatProgramSessionDate(session.session_date))}${session.start_time ? ` · ${escapeHtml(session.start_time.slice(0, 5))}` : ''}`
      : sessionError ? 'Session dates could not be loaded.' : 'No upcoming session scheduled.';
    const location = session?.location || program?.location;
    return `<details class="program-hub-item"><summary><span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(sessionMode)}${session ? ` · ${escapeHtml(formatProgramSessionDate(session.session_date))}` : ''}</small></span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
      <div class="program-hub-detail"><p><b>Next session</b> ${nextSession}</p>${selectedIds ? `<p><b>Selected sessions</b> ${selectedIds.length}</p>` : ''}${location ? `<p><b>Location</b> ${escapeHtml(location)}</p>` : ''}
      <a class="program-hub-link" href="?view=registrations">View registrations ↗</a></div></details>`;
    }).join('');
    return `<details class="program-hub-group" ${playerGroups.size === 1 ? 'open' : ''}><summary><span class="program-hub-avatar" aria-hidden="true">${escapeHtml(programHubInitials(playerName))}</span><span class="program-hub-name"><strong>${escapeHtml(playerName)}</strong><small>Player · ${registrations.length} program${registrations.length === 1 ? '' : 's'}</small></span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
      <div class="program-hub-group-content">${items}</div></details>`;
  }).join('');
}
async function loadRegistrations(userId) {
  registrationsList.innerHTML = '<p>Loading registrations…</p>';
  const { data, error } = await client.from('registrations')
    .select('id,program_id,program_type,player_first,player_last,date_of_birth,created_at,admin_approved,selected_session_ids,guardian_first,guardian_last,guardian_name,email,phone,program:programs(title,season,is_open,dates,program_start_date,session_schedule,session_count,single_session_available,registration_closes_on,location,age_groups,fee,session_price_cents)')
    .eq('family_user_id', userId).not('program_id', 'is', null).order('created_at', { ascending: false });
  if (error) {
    registrationsList.innerHTML = '<p class="parent-empty-state">Your registrations could not be loaded. Please refresh and try again.</p>';
    return;
  }
  let paymentData, tryoutError;
  try { paymentData = await paymentRequest(client, { action: 'parent_list' }); }
  catch (error) { tryoutError = error; }
  const paymentRecords = paymentData?.registrations || [];
  const tryouts = paymentRecords.filter(r => r.source_type === 'tryout' && ['active','cancelled'].includes(r.registration_status));
  const sessionDates = new Map();
  const missingStart = (data || []).filter(r => {
    const program = Array.isArray(r.program) ? r.program[0] : r.program;
    return !program?.program_start_date && r.program_id;
  });
  if (missingStart.length) {
    const { data: sessions } = await client.from('program_sessions').select('id,program_id,session_date')
      .in('program_id', [...new Set(missingStart.map(r => r.program_id))]).order('session_date');
    (sessions || []).forEach(session => missingStart.forEach(registration => {
      if (String(registration.program_id) !== String(session.program_id) || sessionDates.has(String(registration.id))) return;
      if (registration.selected_session_ids?.length && !registration.selected_session_ids.some(id => String(id) === String(session.id))) return;
      sessionDates.set(String(registration.id), session.session_date);
    }));
  }
  const {data:cancelled,error:cancelError}=await client.rpc('kha_program_cancellation_history',{p_ids:(data||[]).map(r=>r.id)});
  if(cancelError&&cancelError.code!=='PGRST202') {
    registrationsList.innerHTML='<p class="parent-empty-state">Registration history could not be loaded. Please refresh.</p>';
    return;
  }
  const cancelledIds=new Set((cancelled||[]).map(r=>String(r.registration_id)));
  (data||[]).forEach(r=>{r.registration_cancelled=cancelledIds.has(String(r.id));});
  renderRegistrations(data || [], userId, tryouts, paymentRecords, sessionDates);
  if (tryoutError || paymentData?.error) {
    registrationsList.insertAdjacentHTML('beforeend', '<p class="parent-empty-state">Tryout registrations could not be loaded. Please refresh to try again.</p>');
  }
}

async function loadChildren() {
  childrenList.innerHTML = '<p>Loading profiles…</p>';
  const { data, error } = await client.from('parent_children').select('id,first_name,last_name,date_of_birth,street_number,postal_code,province,medical_information').order('created_at', { ascending: true });
  if (error) {
    childrenList.innerHTML = '<p class="parent-empty-state">Child profiles are not available yet. Please try again later.</p>';
    childCount.textContent = 'NOT READY';
    return;
  }
  renderChildProfiles(data || []);
}

async function loadEmailPreferences() {
  const { data, error } = await client.from('parent_email_preferences').select('marketing_opt_in').maybeSingle();
  if (error) {
    emailUpdates.checked = false;
    emailUpdates.disabled = true;
    return;
  }
  emailUpdates.checked = data?.marketing_opt_in === true;
  emailUpdates.disabled = false;
}

let sessionSyncUserId = undefined;
let sessionSyncTask = null;
let sessionSyncComplete = false;

function syncSession(session) {
  const userId = session?.user?.id || null;
  if (sessionSyncUserId === userId && (sessionSyncTask || sessionSyncComplete)) return sessionSyncTask || Promise.resolve();
  sessionSyncUserId = userId;
  sessionSyncComplete = false;
  const task = syncSessionState(session).finally(() => {
    if (sessionSyncTask === task) {
      sessionSyncTask = null;
      sessionSyncComplete = true;
    }
  });
  sessionSyncTask = task;
  return task;
}

async function syncSessionState(session) {
  document.querySelectorAll('[data-messages-nav],[data-dashboard-messages]').forEach(link => { link.hidden = true; });
  document.querySelectorAll('[data-message-count]').forEach(n => { n.textContent = ''; });
  const coachDashboard = document.querySelector('[data-dashboard-coach]');
  const coachNav = document.querySelector('[data-coach-nav]');
  if (coachDashboard) coachDashboard.hidden = true;
  if (coachNav) coachNav.hidden = true;
  authArea.hidden = Boolean(session) || guestInviteNoticeActive;
  accountArea.hidden = !session;
  if (!session) {
    if (familyDeletion) familyDeletion.hidden = true;
    document.querySelector('[data-parent-email]').textContent = '';
    if (rolePasswordSetup) rolePasswordSetup.hidden = true;
    if (teamViewLink) teamViewLink.hidden = true;
    if (teamViewSection) teamViewSection.hidden = true;
    document.querySelectorAll('[data-family-nav]').forEach(link => { link.hidden = true; });
    document.querySelector('[data-dashboard-summary]').textContent = 'Sign in to see the family, team, or academy tools assigned to your account.';
    setFamilyView('dashboard');
    return;
  }

  document.querySelector('[data-parent-email]').textContent = session.user.email || '';
  const accountType = String(session.user.user_metadata?.kha_account_type || '');
  const isAssignedAccount = ['admin', 'team_staff'].includes(accountType);
  const isRoleSetup = passwordSetupRequired && isAssignedAccount;
  passwordSetup.hidden = !passwordSetupRequired || isRoleSetup;
  if (rolePasswordSetup) rolePasswordSetup.hidden = !isRoleSetup;
  accountContent.hidden = passwordSetupRequired;
  if (passwordSetupRequired) return;

  const { data: access, error: accessError } = await client.rpc('kha_my_access');
  if (sessionSyncUserId !== session.user.id) return;
  const verifiedAccess = !accessError && access && typeof access === 'object' ? access : {};
  client.rpc('kha_messaging_access').then(async ({data, error}) => {
    if (error || sessionSyncUserId !== session.user.id || !data?.enabled || !data.scopes?.length) return;
    document.querySelectorAll('[data-messages-nav],[data-dashboard-messages]').forEach(link => { link.hidden = false; });
    const {data: threads, error: threadError} = await client.rpc('kha_message_threads');
    if (threadError || sessionSyncUserId !== session.user.id) return;
    const unread = (threads || []).filter(t => t.unread).length;
    document.querySelectorAll('[data-message-count]').forEach(n => { n.textContent = unread ? '(' + unread + ')' : ''; });
  }).catch(() => {});
  if (verifiedAccess.is_admin === true || (Array.isArray(verifiedAccess.team_staff) && verifiedAccess.team_staff.length)) {
    const { data: practiceAccess, error: practiceAccessError } = await client.rpc('kha_practice_access');
    if (sessionSyncUserId !== session.user.id) return;
    const canOpen = !practiceAccessError && (practiceAccess?.is_admin === true || (practiceAccess?.is_head_coach === true && practiceAccess?.delete_version >= 2));
    if (coachDashboard) coachDashboard.hidden = !canOpen;
    if (coachNav) coachNav.hidden = !canOpen;
  }
  const isFamily = verifiedAccess.has_family_access === true;
  const isMasterAdmin = verifiedAccess.is_master_admin === true;
  const deletionNeedsReview = verifiedAccess.is_admin === true || isMasterAdmin
    || (Array.isArray(verifiedAccess.admin_permissions) && verifiedAccess.admin_permissions.length > 0)
    || (Array.isArray(verifiedAccess.team_staff) && verifiedAccess.team_staff.length > 0);
  if (familyDeletion) {
    familyDeletion.hidden = !isFamily;
    if (familyDeleteForm) familyDeleteForm.hidden = deletionNeedsReview;
    const review = document.querySelector('[data-family-delete-review]');
    if (review) review.hidden = !deletionNeedsReview;
  }

  if (!accessError && isMasterAdmin) {
    window.location.replace('admin-dashboard.html');
    return;
  }

  const adminPermissions = new Set(Array.isArray(verifiedAccess.admin_permissions) ? verifiedAccess.admin_permissions : []);
  document.querySelectorAll('[data-family-nav]').forEach(link => { link.hidden = !isFamily; });
  document.querySelector('[data-dashboard-family]').hidden = !isFamily;
  document.querySelector('[data-dashboard-registrations]').hidden = !isFamily;
  document.querySelector('[data-dashboard-payments]').hidden = !isFamily;
  document.querySelector('[data-dashboard-master]').hidden = !isMasterAdmin;
  document.querySelectorAll('[data-dashboard-permission]').forEach(link => {
    link.hidden = !isMasterAdmin && !adminPermissions.has(link.dataset.dashboardPermission);
  });

  // A family account can open My Programs without waiting for separate team
  // assignment checks. Those checks only control the private team-area cards.
  const dashboardTeams = document.querySelector('[data-dashboard-teams]');
  if (teamViewLink) teamViewLink.hidden = !isFamily;
  if (dashboardTeams) dashboardTeams.hidden = !isFamily;
  if (myTeamsSection) myTeamsSection.hidden = true;

  const roleLabels = [];
  if (isFamily) roleLabels.push('Family account');
  if (Array.isArray(verifiedAccess.team_staff) && verifiedAccess.team_staff.length) roleLabels.push('Team staff');
  if (isMasterAdmin) roleLabels.push('Master Admin');
  else if (verifiedAccess.is_admin === true) roleLabels.push('Academy administrator');
  document.querySelector('[data-dashboard-role]').textContent = roleLabels.join(' · ') || 'YOUR ACCOUNT';
  document.querySelector('[data-dashboard-summary]').textContent = accessError
    ? 'Your account access could not be checked. Refresh this page to try again.'
    : 'Choose a shortcut to manage your family account, registrations, payments and programs.';

  if (['account', 'players', 'registrations', 'payments'].includes(requestedFamilyView) && !isFamily) {
    setFamilyView('dashboard');
    window.history.replaceState({}, '', 'parent-account.html?view=dashboard');
  } else if (requestedFamilyView === 'teams' && !isFamily) {
    setFamilyView('dashboard');
    window.history.replaceState({}, '', 'parent-account.html?view=dashboard');
  } else {
    setFamilyView(requestedFamilyView);
  }

  // Claim matching guest registrations in the background so the dashboard
  // and selected tab do not wait for this optional account-linking step.
  if (isFamily) {
    void client.rpc('claim_my_unlinked_registrations').then(({ data: linkedCount, error: claimError }) => {
      if (claimError) {
        console.error('Could not link guest registrations to the family account:', claimError);
        return;
      }
      if (Number(linkedCount) > 0) {
        showMessage(`${linkedCount} registration${Number(linkedCount) === 1 ? ' has' : 's have'} been linked to this family account.`, 'success');
        if (familyView === 'registrations') void loadRegistrations(session.user.id);
        if (familyView === 'payments') void loadFamilyPayments();
      }
    }).catch(error => console.error('Could not link guest registrations to the family account:', error));
  }

  // Team assignment checks run beside the selected page's data load.
  const teamTask = loadMyTeams(session.user).then(hasTeamAccess => {
    if (sessionSyncUserId !== session.user.id) return;
    if (myTeamsSection) myTeamsSection.hidden = !hasTeamAccess;
    if (teamViewLink) teamViewLink.hidden = !(isFamily || hasTeamAccess);
    if (dashboardTeams) dashboardTeams.hidden = !(isFamily || hasTeamAccess);
    if (requestedFamilyView === 'teams' && !isFamily) {
      if (hasTeamAccess) {
        setFamilyView('teams');
        window.history.replaceState({}, '', 'parent-account.html?view=teams');
        void loadApprovedPrograms(session.user.id);
      } else {
        setFamilyView('dashboard');
        window.history.replaceState({}, '', 'parent-account.html?view=dashboard');
      }
    }
  }).catch(error => {
    if (sessionSyncUserId !== session.user.id) return;
    console.error('Team access could not be loaded:', error);
    if (myTeamsSection) myTeamsSection.hidden = true;
    if (!isFamily) {
      if (teamViewLink) teamViewLink.hidden = true;
      if (dashboardTeams) dashboardTeams.hidden = true;
    }
  });

  if (familyView === 'account') await Promise.all([loadEmailPreferences(), loadParentProfile(), loadChildren()]);
  if (familyView === 'registrations') await loadRegistrations(session.user.id);
  if (familyView === 'payments') await loadFamilyPayments();
  if (familyView === 'teams') await loadApprovedPrograms(session.user.id);
  // Preserve access checks for assigned staff while keeping family navigation responsive.
  if (!isFamily && requestedFamilyView === 'teams') await teamTask;
}

async function saveChildProfile(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = profileValues(form);
  if (!validateBirthDate(values.date_of_birth)) {
    showMessage('Enter a valid date of birth. Child profiles can include players up to 25 years old.');
    return;
  }
  const { error } = await client.from('parent_children').update({ ...values, updated_at: new Date().toISOString() }).eq('id', form.dataset.childEdit);
  if (error) {
    showMessage('That child profile could not be updated. Please try again.');
    return;
  }
  showMessage('Child profile updated.', 'success');
  await loadChildren();
}

async function deleteChildProfile(event) {
  const button = event.currentTarget;
  if (!confirm('Delete this child profile? It will no longer appear as a saved option on registration forms.')) return;
  const { error } = await client.from('parent_children').delete().eq('id', button.dataset.childDelete);
  if (error) {
    showMessage('That child profile could not be deleted. Please try again.');
    return;
  }
  showMessage('Child profile deleted.', 'success');
  await loadChildren();
}

document.querySelector('[data-show-signup]')?.addEventListener('click', () => showAuthMode('signup'));
document.querySelector('[data-show-signin]')?.addEventListener('click', () => showAuthMode('signin'));
document.querySelector('[data-show-forgot]')?.addEventListener('click', () => {
  const signInEmail = document.querySelector('[data-parent-signin] [name="email"]');
  const resetEmail = document.querySelector('[data-parent-forgot] [name="email"]');
  if (resetEmail && signInEmail) resetEmail.value = signInEmail.value.trim();
  showAuthMode('forgot');
});

document.querySelector('[data-parent-signin]')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) { showMessage('Family accounts are not connected yet. Please contact the academy.'); return; }
  const values = new FormData(event.currentTarget);
  const { data, error } = await client.auth.signInWithPassword({ email: String(values.get('email')).trim(), password: String(values.get('password')) });
  if (error) { showMessage('We could not sign you in. Check your email and password, then try again.'); return; }
  showMessage('');
  await syncSession(data.session);
});

document.querySelector('[data-parent-forgot]')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) { showMessage('Account access is not connected yet. Please contact the academy.'); return; }
  const form = event.currentTarget;
  const email = String(new FormData(form).get('email') || '').trim();
  const redirectTo = new URL('password-reset.html', window.location.href).toString();
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) {
    showMessage('We could not send a reset link right now. Please try again shortly.');
    return;
  }
  form.reset();
  showMessage('If an account exists for that email, a password reset link has been sent.', 'success');
});

document.querySelector('[data-parent-signup]')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) { showMessage('Family accounts are not connected yet. Please contact the academy.'); return; }
  const form = event.currentTarget;
  const values = new FormData(form);
  const password = String(values.get('password') || '');
  if (password !== String(values.get('confirm_password'))) { showMessage('The passwords do not match.'); return; }
  const email = String(values.get('email') || '').trim();
  const redirectTo = new URL('parent-account.html', window.location.href).toString();
  const profileFields = parentProfileFields.map(field => [`profile_${field}`, String(values.get(`profile_${field}`) || '').trim()]);
  const profile = Object.fromEntries(profileFields);
  const secondFields = parentProfileFields.filter(field => field.startsWith('second_guardian_'));
  const secondValues = secondFields.map(field => profile[`profile_${field}`]);
  if (secondValues.some(Boolean) && secondValues.some(value => !value)) { showMessage('Complete all second parent / guardian fields, or leave them all blank.'); return; }

  const submitButton = form.querySelector('button[type="submit"]');
  const originalButtonText = submitButton?.textContent || '';
  if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'CREATING ACCOUNT…'; }
  showMessage('');
  try {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectTo,
        data: { marketing_opt_in: values.get('marketing_opt_in') === 'true', ...profile }
      }
    });
    if (error) {
      showMessage(error.message || 'Your family account could not be created. Please try again.');
      messageBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (data.session) {
      showMessage('Your family account is ready. Add your children’s profiles below.', 'success');
      await syncSession(data.session);
      return;
    }

    form.reset();
    showAuthMode('signin');
    showMessage(`Your account request was received for ${email}. Check that inbox and your spam or junk folder for the confirmation email. After confirming your email, return here and sign in.`, 'success');
    messageBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) {
    console.error('Family account sign-up failed:', error);
    showMessage('We could not complete account creation right now. Please check your connection and try again.');
    messageBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } finally {
    if (submitButton) { submitButton.disabled = false; submitButton.textContent = originalButtonText; }
  }
});

document.querySelector('[data-parent-set-password]')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) { showMessage('Family accounts are not connected yet. Please contact the academy.'); return; }

  const form = event.currentTarget;
  const values = new FormData(form);
  const password = String(values.get('password') || '');
  if (password.length < 8) { showMessage('Use a password with at least 8 characters.'); return; }
  if (password !== String(values.get('confirm_password') || '')) { showMessage('The passwords do not match.'); return; }

  const { data: userData, error: userError } = await client.auth.getUser();
  const currentUser = userData?.user;
  if (userError || !currentUser) {
    showMessage('Your invitation session has expired. Open the invitation link from your email again.');
    return;
  }
  const metadata = currentUser.user_metadata || {};
  const profile = Object.fromEntries(parentProfileFields.map(field => {
    const value = String(metadata[`profile_${field}`] || '').trim();
    return [`profile_${field}`, value];
  }));
  const requiredProfileFields = ['first_name', 'last_name', 'phone', 'street_number', 'postal_code', 'province', 'emergency_name', 'emergency_relationship', 'emergency_phone'];
  const hasCompleteProfile = requiredProfileFields.every(field => profile[`profile_${field}`]);
  if (!hasCompleteProfile) {
    showMessage('Your registration contact details could not be loaded. Please contact the academy so we can resend your account setup email.');
    return;
  }
  if (hasCompleteProfile) {
    const secondFields = parentProfileFields.filter(field => field.startsWith('second_guardian_'));
    const secondValues = secondFields.map(field => profile[`profile_${field}`]);
    if (secondValues.some(Boolean) && secondValues.some(value => !value)) {
      showMessage('The saved second parent / guardian details are incomplete. Contact the academy for help.');
      return;
    }
    const record = Object.fromEntries(parentProfileFields.map(field => [field, profile[`profile_${field}`] || null]));
    Object.assign(record, { user_id: currentUser.id, updated_at: new Date().toISOString() });
    const { error: profileError } = await client.from('parent_profiles').upsert(record, { onConflict: 'user_id' });
    if (profileError) {
      console.error('Invited parent profile save failed:', profileError);
      showMessage(`Your parent details could not be saved (${profileError.code || 'database error'}). Please try again or contact the academy.`);
      return;
    }
  }

  const { error: passwordError } = await client.auth.updateUser({ password });
  if (passwordError) {
    console.error('Invited parent password update failed:', passwordError);
    showMessage('Your password could not be set. Please try again.');
    return;
  }

  passwordSetupRequired = false;
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  form.reset();
  try { ['kha_pending_guest_registration','kha_pending_registration_email','kha_pending_guest_invite_requested'].forEach(key=>sessionStorage.removeItem(key)); } catch { /* Account setup can complete without browser storage. */ }
  showMessage('Your family account is ready. Your registration contact details have been saved.', 'success');
  const { data } = await client.auth.getSession();
  await syncSession(data.session);
});

rolePasswordSetup?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const password = String(values.get('password') || '');
  if (password.length < 8) { showMessage('Use a password with at least 8 characters.'); return; }
  if (password !== String(values.get('confirm_password') || '')) { showMessage('The passwords do not match.'); return; }
  const { data, error } = await client.auth.updateUser({ password });
  if (error) { showMessage('Your password could not be set. Please try again.'); return; }
  passwordSetupRequired = false;
  roleSetupCompleted = true;
  window.history.replaceState({}, '', 'parent-account.html?view=dashboard');
  rolePasswordSetup.hidden = true;
  form.reset();
  showMessage('Your account setup is complete.', 'success');
  await syncSession(data.user ? { user: data.user } : (await client.auth.getSession()).data.session);
});

emailUpdates?.addEventListener('change', async () => {
  const { data: sessionData } = await client.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) { emailUpdates.checked = false; return; }
  emailUpdates.disabled = true;
  const { data: existing, error: readError } = await client.from('parent_email_preferences').select('user_id,consented_at').eq('user_id', userId).maybeSingle();
  if (readError) {
    emailUpdates.disabled = false;
    showMessage('Your email preference could not be saved. Please try again.');
    await loadEmailPreferences();
    return;
  }
  const optedIn = emailUpdates.checked;
  const preference = { user_id: userId, marketing_opt_in: optedIn, updated_at: new Date().toISOString(), consented_at: optedIn ? new Date().toISOString() : existing?.consented_at || null };
  const result = existing
    ? await client.from('parent_email_preferences').update(preference).eq('user_id', userId)
    : await client.from('parent_email_preferences').insert(preference);
  emailUpdates.disabled = false;
  if (result.error) {
    showMessage('Your email preference could not be saved. Please try again.');
    await loadEmailPreferences();
    return;
  }
  showMessage(optedIn ? 'You are signed up for academy news and new-program announcements.' : 'You will not receive academy news or new-program announcements. Required updates about your registrations will still be sent.', 'success');
});

passwordChangeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const values = new FormData(passwordChangeForm);
  const currentPassword = String(values.get('current_password') || '');
  const newPassword = String(values.get('new_password') || '');
  const confirmPassword = String(values.get('confirm_password') || '');

  if (newPassword.length < 8) { showMessage('Use a new password with at least 8 characters.'); return; }
  if (newPassword !== confirmPassword) { showMessage('The new passwords do not match.'); return; }
  if (newPassword === currentPassword) { showMessage('Choose a new password that is different from your current password.'); return; }

  const submitButton = passwordChangeForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage('');
  try {
    const { error } = await client.auth.updateUser({ password: newPassword, current_password: currentPassword });
    if (error) {
      const code = String(error.code || '');
      const details = String(error.message || '').toLowerCase();
      if (code === 'current_password_mismatch' || code === 'current_password_required') {
        showMessage('Your current password is incorrect. Check it and try again.');
      } else if (code === 'same_password' || details.includes('different from your current password')) {
        showMessage('Choose a new password that is different from your current password.');
      } else if (code === 'weak_password' || details.includes('password should be')) {
        showMessage('Supabase rejected that password. Choose a stronger password and try again.');
      } else {
        showMessage('Your password could not be changed. Check your current password and try again.');
      }
      return;
    }
    passwordChangeForm.reset();
    showMessage('Your password has been changed.', 'success');
  } catch (error) {
    showMessage('Your password could not be changed right now. Check your connection and try again.');
  } finally {
    submitButton.disabled = false;
  }
});
document.querySelector('[data-parent-signout]')?.addEventListener('click', async () => {
  const { error } = await client.auth.signOut();
  if (error) { showMessage('You could not be signed out right now. Please try again.'); return; }
  await syncSession(null);
  showMessage('You have been signed out.', 'success');
});

familyDeleteForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client || !familyDeleteStatus) return;
  const values = new FormData(familyDeleteForm);
  if (String(values.get('confirmation')).trim() !== 'DELETE') {
    familyDeleteStatus.textContent = 'Type DELETE to confirm.';
    return;
  }
  if (!window.confirm('Permanently delete your family account and saved player profiles? This cannot be undone.')) return;
  const button = familyDeleteForm.querySelector('button[type="submit"]');
  button.disabled = true;
  familyDeleteStatus.textContent = 'Checking your account…';
  let verification;
  try {
    const { data: current, error: currentError } = await client.auth.getUser();
    if (currentError || !current.user?.email) throw new Error('Please sign in again.');
    // Verify the password in a separate, non-persistent session.
    verification = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const { data: verified, error: verifyError } = await verification.auth.signInWithPassword({
      email: current.user.email, password: String(values.get('password'))
    });
    if (verifyError || !verified.session || verified.user?.id !== current.user.id)
      throw new Error('Your password could not be verified. Please try again.');
    const { data, error } = await verification.functions.invoke('delete-family-account', {
      headers: { Authorization: 'Bearer ' + verified.session.access_token }, body: {}
    });
    if (error) {
      let detail;
      try { detail = await error.context?.json(); } catch { /* Use the fallback message. */ }
      throw new Error(detail?.error || 'Account deletion is unavailable right now. Please contact the academy.');
    }
    if (!data?.ok) throw new Error('Account deletion could not be confirmed. Please contact the academy.');
    familyDeleteForm.reset();
    try { await client.auth.signOut({ scope: 'local' }); } catch { /* Continue to the signed-out page. */ }
    window.location.replace('parent-account.html?account-deleted=1');
  } catch (error) {
    familyDeleteForm.elements.password.value = '';
    familyDeleteStatus.textContent = error.message || 'Account deletion could not be completed.';
  } finally {
    button.disabled = false;
    if (verification) {
      try { await verification.auth.signOut({ scope: 'local' }); } catch { /* The session may already be deleted. */ }
      verification.auth.stopAutoRefresh();
    }
  }
});

parentProfileForm?.addEventListener('submit', saveParentProfile);
parentProfileSummary?.addEventListener('click', event => {
  if (!event.target.closest('[data-parent-profile-edit]')) return;
  parentProfileSummary.hidden = true;
  parentProfileForm.hidden = false;
  passwordChangeForm.hidden = false;
});
document.querySelector('[data-parent-profile-cancel]')?.addEventListener('click', () => {
  parentProfileForm.reset();
  parentProfileForm.hidden = true;
  parentProfileSummary.hidden = false;
  passwordChangeForm.reset();
  passwordChangeForm.hidden = true;
});

const childCreateForm = document.querySelector('[data-child-create]');
const childCreateToggle = document.querySelector('[data-child-create-toggle]');
const childCreateDate = childCreateForm?.elements.namedItem('date_of_birth');
const childCreateAgeGroup = childCreateForm?.querySelector('[data-age-group-preview]');
const updateNewChildAgeGroup = () => { if (childCreateAgeGroup) childCreateAgeGroup.innerHTML = ageGroupMessage(childCreateDate?.value); };
childCreateDate?.addEventListener('input', updateNewChildAgeGroup);
childCreateDate?.addEventListener('change', updateNewChildAgeGroup);
childCreateToggle?.addEventListener('click', () => {
  childCreateForm.hidden = false;
  childCreateToggle.hidden = true;
  childCreateForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.querySelector('[data-child-create-cancel]')?.addEventListener('click', () => {
  childCreateForm.reset();
  updateNewChildAgeGroup();
  childCreateForm.hidden = true;
  childCreateToggle.hidden = false;
});

childCreateForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = profileValues(form);
  if (!validateBirthDate(values.date_of_birth)) {
    showMessage('Enter a valid date of birth. Child profiles can include players up to 25 years old.');
    return;
  }
  const { error } = await client.from('parent_children').insert(values);
  if (error) {
    showMessage('That child profile could not be saved. Please try again.');
    return;
  }
  form.reset();
  updateNewChildAgeGroup();
  form.hidden = true;
  childCreateToggle.hidden = false;
  showMessage('Child profile saved. You can select it on a future registration form.', 'success');
  await loadChildren();
});

if (!client) {
  showMessage('Family accounts are not connected yet. Please contact the academy.');
} else {
  client.auth.onAuthStateChange((event, session) => {
    if (!roleSetupCompleted && (event === 'PASSWORD_RECOVERY' || authQueryParams.get('invite') === '1'
      || ['invite', 'recovery'].includes(authHashParams.get('type'))
      || ['invite', 'recovery'].includes(authQueryParams.get('type'))
      || Boolean(authQueryParams.get('code')))) {
      passwordSetupRequired = true;
    }
    setTimeout(() => { void syncSession(session); }, 0);
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) showMessage('Your sign-in could not be checked. Reload the page and try again.');
    else void syncSession(data.session);
  });
}
if (authQueryParams.get('password-reset') === 'success') {
  showAuthMode('signin');
  showMessage('Your password has been reset. Sign in with your new password.', 'success');
}
if (authQueryParams.get('account-deleted') === '1') {
  showAuthMode('signin');
  showMessage('Your family account has been deleted.', 'success');
}
prepareGuestRegistrationAccount();
