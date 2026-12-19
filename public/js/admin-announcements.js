import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const notice = document.querySelector('[data-account-message]');
const feedback = document.querySelector('[data-account-feedback]');
const adminMain = document.querySelector('.account-admin-main');
const form = document.querySelector('[data-account-campaign]');
const campaignType = document.querySelector('[data-campaign-type]');
const campaignProgram = document.querySelector('[data-campaign-program]');
const campaignProgramWrap = document.querySelector('[data-campaign-program-wrap]');
const audience = document.querySelector('[data-email-audience]');
let accounts = [];
let mailingAddress = '';

const show = (box, text, kind = 'error') => {
  if (!box) return;
  box.textContent = text;
  box.className = `alert ${kind}`;
  box.hidden = !text;
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

async function edgeError(error, data) {
  if (data?.error) return String(data.error);
  const context = error?.context;
  if (context) {
    try {
      const response = typeof context.clone === 'function' ? context.clone() : context;
      if (typeof response.json === 'function') {
        const payload = await response.json();
        if (payload?.error) return String(payload.error);
        if (payload?.message) return String(payload.message);
        return JSON.stringify(payload);
      }
      if (typeof response.text === 'function') return (await response.text()).slice(0, 500);
    } catch (parseError) { console.warn('Could not read the email service response:', parseError); }
  }
  return error?.message || 'The request failed without returning an error message.';
}

async function loadPrograms() {
  try {
    const { data, error } = await client.from('programs').select('id,title,season').order('created_at', { ascending: false });
    if (error) throw error;
    const programs = data || [];
    campaignProgram.innerHTML = programs.length
      ? '<option value="">Select a program</option>' + programs.map(program => `<option value="${esc(program.id)}">${esc(program.title)} — ${esc(program.season || '')}</option>`).join('')
      : '<option value="">No programs available</option>';
  } catch (error) {
    campaignProgram.innerHTML = '<option value="">Programs could not be loaded</option>';
    show(feedback, error?.message || 'Programs could not be loaded for program notices.');
  }
}

async function loadAccounts() {
  try {
    const { data, error } = await client.functions.invoke('manage-family-accounts', { body: { action: 'list' } });
    if (error || data?.error) {
      show(feedback, await edgeError(error, data));
      return;
    }
    accounts = data?.users || [];
  } catch (error) {
    show(feedback, error?.message || 'Family account recipients could not be loaded.');
  }
}

async function refreshCampaignAudience() {
  const isAnnouncement = campaignType.value === 'announcement';
  if (isAnnouncement) {
    audience.textContent = String(accounts.filter(account => account.news_opt_in && account.email_confirmed && !account.disabled && !account.is_admin).length);
    audience.removeAttribute('title');
    return;
  }
  const programId = campaignProgram.value;
  if (!programId) {
    audience.textContent = '—';
    audience.removeAttribute('title');
    return;
  }
  audience.textContent = 'Checking recipients…';
  audience.removeAttribute('title');
  try {
    const { data, error } = await client.functions.invoke('send-family-update', { body: { action: 'audience', message_type: 'program_update', program_id: programId } });
    if (error || data?.error) {
      const detail = await edgeError(error, data);
      audience.textContent = `Unable to load recipients: ${detail}`;
      audience.title = detail;
      show(feedback, `Recipient lookup failed. ${detail}`);
      return;
    }
    const count = Number(data?.count);
    if (!Number.isFinite(count) || count < 0) {
      audience.textContent = 'Recipient count could not be read.';
      show(feedback, 'The email service returned an unexpected recipient count.');
      return;
    }
    audience.textContent = String(count);
    audience.removeAttribute('title');
    show(feedback, '');
  } catch (error) {
    const detail = error?.message || String(error);
    audience.textContent = `Unable to load recipients: ${detail}`;
    audience.title = detail;
    show(feedback, `Recipient lookup failed. ${detail}`);
  }
}

function updateCampaignMode() {
  const isAnnouncement = campaignType.value === 'announcement';
  campaignProgramWrap.hidden = isAnnouncement;
  campaignProgram.required = !isAnnouncement;
  document.querySelector('[data-audience-label]').textContent = isAnnouncement
    ? 'opted-in family account(s) for academy news and new-program announcements'
    : 'registered email address(es) for this program';
  document.querySelector('[data-campaign-preview-footer]').textContent = isAnnouncement
    ? 'Optional academy news and new-program announcements. Unsubscribe link included.'
    : 'Factual program-change notices go to addresses on registrations for the selected program.';
  void refreshCampaignAudience();
}

let step = 0;
function showStep(index) {
  step = index;
  form.querySelectorAll('[data-announcement-step]').forEach(section => {
    section.hidden = Number(section.dataset.announcementStep) !== step;
  });
  document.querySelectorAll('[data-announcement-indicator]').forEach(indicator => {
    if (Number(indicator.dataset.announcementIndicator) === step) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
  });
  form.querySelector('[data-announcement-back]').hidden = step === 0;
  form.querySelector('[data-announcement-next]').hidden = step === 2;
  form.querySelector('[data-announcement-send]').hidden = step !== 2;
  if (step === 2) {
    document.querySelector('[data-review-count]').textContent = audience.textContent;
    document.querySelector('[data-review-audience]').textContent = document.querySelector('[data-audience-label]').textContent;
    document.querySelector('[data-preview-address]').textContent = `Kings Hockey Academy · kingshockeyacademyns@gmail.com · ${mailingAddress}`;
  }
}
if (form) {
form.querySelector('[data-announcement-back]').addEventListener('click', () => showStep(Math.max(0, step - 1)));
form.querySelector('[data-announcement-next]').addEventListener('click', () => {
  const section = form.querySelector(`[data-announcement-step="${step}"]`);
  for (const field of section.querySelectorAll('input, select, textarea')) {
    if (!field.reportValidity()) return;
  }
  if (step === 0 && (!/^\d+$/.test(audience.textContent) || Number(audience.textContent) === 0)) {
    show(feedback, 'Choose an audience with at least one recipient before continuing.');
    return;
  }
  show(feedback, '');
  showStep(Math.min(2, step + 1));
});
form.addEventListener('input', () => {
  document.querySelector('[data-campaign-preview-subject]').textContent = form.elements.subject.value.trim() || 'Your subject will appear here';
  document.querySelector('[data-campaign-preview-body]').textContent = form.elements.message.value.trim() || 'Your message will appear here.';
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (step !== 2 || !mailingAddress) return;
  const messageType = campaignType.value;
  const countText = audience.textContent;
  const count = Number(countText);
  if (!Number.isFinite(count)) { show(feedback, 'The recipient count is not available yet. Refresh the count and try again.'); return; }
  if (!count) { show(feedback, messageType === 'program_update' ? 'No registration email addresses are listed for this program.' : 'No active families have opted in to academy news and new-program announcements yet.'); return; }
  const subject = form.elements.subject.value.trim();
  const audienceLabel = messageType === 'program_update'
    ? `registered email address${count === 1 ? '' : 'es'} for ${campaignProgram.selectedOptions[0]?.textContent || 'this program'}`
    : `opted-in family account${count === 1 ? '' : 's'}`;
  if (!confirm(`Send “${subject}” to ${count} ${audienceLabel}? This will send an email to each recipient.`)) return;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  show(feedback, messageType === 'program_update' ? 'Sending required program notice…' : 'Sending optional academy announcement…', 'success');
  try {
    const { data, error } = await client.functions.invoke('send-family-update', { body: {
      subject,
      message: form.elements.message.value.trim(),
      mailing_address: mailingAddress,
      message_type: messageType,
      program_id: campaignProgram.value
    } });
    if (error || data?.error) {
      show(feedback, await edgeError(error, data));
      return;
    }
    if (!data.failed) {
      window.location.assign('admin-announcements.html?sent=1');
      return;
    }
    form.reset();
    showStep(0);
    form.dispatchEvent(new Event('input', { bubbles: true }));
    updateCampaignMode();
    show(feedback, data.failed
      ? `Sent to ${data.accepted}; ${data.failed} could not be sent. Check the email service before retrying.`
      : messageType === 'program_update'
        ? `Required program notice accepted for delivery to ${data.accepted} registration address${data.accepted === 1 ? '' : 'es'}.`
        : `Academy news accepted for delivery to ${data.accepted} opted-in family account${data.accepted === 1 ? '' : 's'}.`, data.failed ? 'error' : 'success');
  } catch (error) {
    show(feedback, error?.message || 'The email could not be sent.');
  } finally {
    submit.disabled = false;
  }
});

campaignType.addEventListener('change', updateCampaignMode);
campaignProgram.addEventListener('change', () => { void refreshCampaignAudience(); });
}
document.addEventListener('click', async event => {
  if (!event.target.closest('[data-admin-logout]')) return;
  await client?.auth.signOut();
  window.location.replace('parent-account.html');
});

async function initialize() {
  adminMain.hidden = true;
  if (!client) { show(notice, 'The account portal is not connected to Supabase.'); return; }
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session) { window.location.replace('parent-account.html'); return; }
  const { data: canManageFamilies, error: roleError } = await client.rpc('kha_has_admin_permission', { p_permission: 'families.manage' });
  if (roleError || canManageFamilies !== true) { show(notice, 'This account is not approved for family account administration.'); return; }
  document.querySelector('[data-account-admin-email]').textContent = sessionData.session.user.email || '';
  if (form) {
    const { data: address, error: addressError } = await client.rpc('kha_announcement_mailing_address');
    if (addressError || typeof address !== 'string' || address.trim().length < 8) {
      show(feedback, 'The academy mailing address could not be loaded. Please refresh or check the private settings.');
      adminMain.hidden = false;
      return;
    }
    mailingAddress = address.trim();
    await Promise.all([loadPrograms(), loadAccounts()]);
    updateCampaignMode();
    showStep(0);
    form.hidden = false;
  } else if (new URLSearchParams(window.location.search).get('sent') === '1') {
    show(feedback, 'The announcement was accepted for delivery.', 'success');
  }
  adminMain.hidden = false;
  client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') window.location.replace('parent-account.html'); });
}

initialize();
