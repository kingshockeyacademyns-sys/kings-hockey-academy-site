import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') &&
  window.KHA_SUPABASE_PUBLISHABLE_KEY &&
  !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function createGuestClaimToken() {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const token = [...randomBytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return { token, hash };
}
document.querySelectorAll('input[name="birth_year"]').forEach(input => {
  input.min = String(new Date().getFullYear() - 25);
  input.max = String(new Date().getFullYear());
  input.placeholder = `e.g. ${new Date().getFullYear() - 12}`;
});
const message = (form, text, kind) => {
  const box = form.closest('.form-wrap')?.querySelector('[data-form-message]') || form.querySelector('[data-form-message]');
  box.textContent = text;
  box.className = `alert ${kind}`;
  box.hidden = false;
};

function wireRegistrationForm(form) {
  if (form.hasAttribute('data-multistep-registration')) {
    wireMultistepRegistrationForm(form);
    return;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.elements.website.value) { message(form, 'Thanks — your registration inquiry has been received. We’ll be in touch soon.', 'success'); form.reset(); return; }
    if (!client) { message(form, 'The form is being set up. Please email kingshockeyacademyns@gmail.com for help.', 'error'); return; }
    const data = Object.fromEntries(new FormData(form).entries());
    const birthYear = Number(data.birth_year);
    if (birthYear < new Date().getFullYear() - 25 || birthYear > new Date().getFullYear()) {
      message(form, 'Please enter a valid player birth year.', 'error'); return;
    }
    let error;
    try {
      const submission = {
        program_type: data.program_type, player_first: data.player_first.trim(), player_last: data.player_last.trim(),
        birth_year: birthYear, guardian_name: data.guardian_name.trim(), email: data.email.trim(), phone: data.phone.trim(),
        town: data.town.trim() || null, experience: data.experience || '', notes: data.notes.trim() || null, consent: data.consent === '1'
      };
      if (data.program_id) {
        submission.program_id = data.program_id;
        submission.custom_answers = Object.fromEntries([...form.querySelectorAll('[data-program-answer]')].map(input => [input.dataset.programAnswer, input.value.trim()]));
        submission.waiver_consents = Object.fromEntries([...form.querySelectorAll('[data-waiver-consent]')].map(input => [input.dataset.waiverConsent, input.checked]));
      }
      ({ error } = await client.from('registrations').insert(submission));
    } catch (caughtError) { error = caughtError; }
    if (error) {
      console.error('Registration submission failed:', error);
      const reference = typeof error === 'object' && error?.code ? ` Reference: ${error.code}.` : '';
      message(form, error.message || `We couldn’t save your form just now. Please email kingshockeyacademyns@gmail.com for help.${reference}`, 'error');
      return;
    }
    form.reset();
    message(form, 'Thanks — your registration inquiry has been received. We’ll be in touch soon.', 'success');
  });
}

function wireMultistepRegistrationForm(form) {
  const steps = [...form.querySelectorAll('[data-registration-step]')];
  const stepLabel = form.querySelector('[data-registration-step-label]');
  let activeStep = 0;
  const resetForm = () => {
    form.reset();
    form.querySelectorAll('[data-second-guardian-field]').forEach(field => { field.required = false; });
    showStep(0);
  };
  const showStep = index => {
    activeStep = Math.max(0, Math.min(index, steps.length - 1));
    steps.forEach((step, stepIndex) => { step.hidden = stepIndex !== activeStep; });
    stepLabel.textContent = `STEP ${activeStep + 1} OF ${steps.length} · ${steps[activeStep].dataset.stepName}`;
    form.querySelector('[data-step-back]').hidden = activeStep === 0;
    form.querySelector('[data-step-next]').hidden = activeStep === steps.length - 1;
    form.querySelector('[data-step-submit]').hidden = activeStep !== steps.length - 1;
    if (activeStep === steps.length - 1) { renderRegistrationReview(form); form.dispatchEvent(new Event('pricing-review')); }
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  form.querySelectorAll('[data-step-next]').forEach(button => button.addEventListener('click', () => {
    const activeFields = [...steps[activeStep].querySelectorAll('input,select,textarea')];
    if (activeFields.some(field => !field.checkValidity())) {
      activeFields.find(field => !field.checkValidity())?.reportValidity();
      return;
    }
    showStep(activeStep + 1);
  }));
  form.querySelectorAll('[data-step-back]').forEach(button => button.addEventListener('click', () => showStep(activeStep - 1)));
  form.addEventListener('click', event => {
    const editButton = event.target.closest?.('[data-review-edit-step]');
    if (!editButton || !form.contains(editButton)) return;
    showStep(Number(editButton.dataset.reviewEditStep));
  });
  const secondGuardianFields = [...form.querySelectorAll('[data-second-guardian-field]')];
  const syncSecondGuardianRequirements = () => {
    const started = secondGuardianFields.some(field => field.value.trim());
    secondGuardianFields.forEach(field => { field.required = started; });
  };
  secondGuardianFields.forEach(field => {
    field.addEventListener('input', syncSecondGuardianRequirements);
    field.addEventListener('change', syncSecondGuardianRequirements);
  });
  syncSecondGuardianRequirements();
  form.querySelectorAll('input,select,textarea').forEach(field => field.addEventListener('input', () => {
    if (activeStep === steps.length - 1) renderRegistrationReview(form);
  }));
  form.querySelectorAll('input[type=checkbox],select').forEach(field => field.addEventListener('change', () => {
    if (activeStep === steps.length - 1) renderRegistrationReview(form);
  }));
  showStep(0);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (activeStep !== steps.length - 1) return;
    if (form.elements.website.value) { resetForm(); message(form, 'Thanks — your registration request has been received. We’ll be in touch soon.', 'success'); return; }
    if (!client) { message(form, 'The form is being set up. Please email kingshockeyacademyns@gmail.com for help.', 'error'); return; }
    const data = Object.fromEntries(new FormData(form).entries());
    const { data: authState } = await client.auth.getSession();
    const isSignedIn = Boolean(authState.session?.user);
    const registrationMode = form.querySelector('[name="registration_mode"]:checked')?.value || 'full_program';
    const selectedSessionIds = registrationMode === 'individual_sessions'
      ? [...form.querySelectorAll('[data-session-option]:checked')].map(input => input.value)
      : null;
    if (registrationMode === 'individual_sessions' && !selectedSessionIds.length) {
      message(form, 'Choose at least one session date, or select the full program.', 'error');
      showStep(0);
      return;
    }
    const dob = new Date(`${data.date_of_birth}T00:00:00`);
    const birthYear = dob.getFullYear();
    if (!data.date_of_birth || Number.isNaN(dob.getTime()) || dob > new Date() || dob < new Date(new Date().getFullYear() - 25, new Date().getMonth(), new Date().getDate())) {
      message(form, 'Enter a valid date of birth for the player.', 'error');
      showStep(0);
      form.elements.date_of_birth.focus();
      return;
    }
    let error;
    let guestClaim = null;
    if (!isSignedIn) {
      try { guestClaim = await createGuestClaimToken(); }
      catch (tokenError) { console.error('Secure guest account token could not be created:', tokenError); }
    }
    try {
      const guardianName = `${data.guardian_first.trim()} ${data.guardian_last.trim()}`.trim();
      const submission = {
        program_id: data.program_id, program_type: data.program_type,
        selected_session_ids: selectedSessionIds,
        discount_code: form.elements.discount_code?.value.trim().toUpperCase() || null,
        player_first: data.player_first.trim(), player_last: data.player_last.trim(), birth_year: birthYear,
        date_of_birth: data.date_of_birth, player_address: data.player_address.trim(), player_postal_code: data.player_postal_code.trim(), player_province: data.player_province.trim(), allergies: data.allergies.trim() || null,
        jersey_number: data.jersey_number?.trim() || null,
        guardian_first: data.guardian_first.trim(), guardian_last: data.guardian_last.trim(),
        guardian_name: guardianName, guardian_address: data.guardian_address.trim(), guardian_postal_code: data.guardian_postal_code.trim(), guardian_province: data.guardian_province.trim(),
        email: data.email.trim(), phone: data.phone.trim(),
        second_guardian_first: data.second_guardian_first?.trim() || null,
        second_guardian_last: data.second_guardian_last?.trim() || null,
        second_guardian_email: data.second_guardian_email?.trim() || null,
        second_guardian_phone: data.second_guardian_phone?.trim() || null,
        second_guardian_address: data.second_guardian_address?.trim() || null,
        second_guardian_postal_code: data.second_guardian_postal_code?.trim() || null,
        second_guardian_province: data.second_guardian_province?.trim() || null,
        emergency_name: data.emergency_name.trim(), emergency_relationship: data.emergency_relationship.trim(), emergency_phone: data.emergency_phone.trim(),
        town: null, experience: data.experience || '', notes: data.notes.trim() || null,
        consent: data.consent === '1', payment_terms_accepted: data.payment_terms_accepted === '1',
        custom_answers: Object.fromEntries([...form.querySelectorAll('[data-program-answer]')].map(input => [input.dataset.programAnswer, input.value.trim()])),
        waiver_consents: Object.fromEntries([...form.querySelectorAll('[data-waiver-consent]')].map(input => [input.dataset.waiverConsent, input.checked]))
      };
      if (guestClaim) submission.account_claim_token_hash = guestClaim.hash;
      const quote = await refreshPriceQuote(form);
      if (!quote) { message(form, 'Please check the discount code and pricing before sending.', 'error'); return; }
      ({ error } = await client.from('registrations').insert(submission));
    } catch (caughtError) { error = caughtError; }
    if (error) {
      console.error('Registration submission failed:', error);
      const reference = typeof error === 'object' && error?.code ? ` Reference: ${error.code}.` : '';
      message(form, `We couldn’t save your form just now. Please email kingshockeyacademyns@gmail.com for help.${reference}`, 'error');
      return;
    }
    let accountEmailRequested = false;
    if (!isSignedIn && guestClaim) {
      try {
        const { error: inviteError } = await client.functions.invoke('send-guest-account-invite', {
          body: { claim_token: guestClaim.token }
        });
        if (inviteError) console.error('Guest account email could not be requested:', inviteError);
        else accountEmailRequested = true;
      } catch (inviteError) {
        console.error('Guest account email request failed:', inviteError);
      }
    }
    resetForm();
    // Keep the success message visible, but remove the completed form so it
    // cannot be mistaken for an unfinished form or submitted a second time.
    form.hidden = true;
    const successMessage = isSignedIn
      ? 'Your registration request has been received. Your place is not confirmed yet. The academy must approve the request first; after approval, you can find it under My Programs.'
      : accountEmailRequested
        ? 'Your registration request has been received. Your place is not confirmed yet. We sent a secure account setup link if this email does not already have a family account. If you already have an account, sign in with this email. After academy approval, the registration will appear under My Programs.'
        : 'Your registration request has been received. Your place is not confirmed yet. We could not send the account setup email right now. You can still create a family account using this same email address; the registration will link after you confirm your email. After academy approval, it will appear under My Programs.';
    message(form, successMessage, 'success');
    const successBox = form.closest('.form-wrap')?.querySelector('[data-form-message]') || form.querySelector('[data-form-message]');
    successBox.classList.add('registration-success-panel');
    if (isSignedIn) return;
    // Keep only the fields needed to resume guest sign-up in this tab.
    const accountDraft = {
      email: data.email.trim(),
      profile_first_name: data.guardian_first.trim(),
      profile_last_name: data.guardian_last.trim()
    };
    try {
      sessionStorage.setItem('kha_pending_guest_registration', JSON.stringify(accountDraft));
      sessionStorage.setItem('kha_pending_registration_email', accountDraft.email);
      if (accountEmailRequested) sessionStorage.setItem('kha_pending_guest_invite_requested', 'true');
      else sessionStorage.removeItem('kha_pending_guest_invite_requested');
    } catch { /* Account creation still works if browser storage is unavailable. */ }
    const messageBox = form.closest('.form-wrap')?.querySelector('[data-form-message]') || form.querySelector('[data-form-message]');
    const accountLink = document.createElement('a');
    accountLink.href = 'parent-account.html?create-account=1';
    accountLink.className = 'button button-gold';
    accountLink.textContent = accountEmailRequested ? 'CHECK EMAIL TO CLAIM ACCOUNT' : 'CREATE FAMILY ACCOUNT';
    accountLink.style.marginTop = '12px';
    accountLink.setAttribute('aria-label', accountEmailRequested
      ? 'Check your email to claim this registration'
      : 'Create a family account to track this registration');
    messageBox.append(document.createElement('br'), accountLink);
  });
}

document.querySelectorAll('[data-registration-form]').forEach(wireRegistrationForm);

async function loadPublicPrograms() {
  const lists = [...document.querySelectorAll('[data-season-programs]')];
  if (!lists.length) return;
  if (!client) return;
  const today = localDateString();
  const { data, error } = await client.from('programs').select('id,title,season,description,dates,program_start_date,session_schedule,session_count,single_session_available,registration_closes_on,location,age_groups,fee,session_price_cents,full_program_discount_pct,full_program_price_cents,sibling_discount_enabled,sibling_discount_tiers,jersey_size_enabled,jersey_number_enabled').eq('is_open', true).or(`registration_closes_on.is.null,registration_closes_on.gte.${today}`).order('created_at', { ascending: false });
  const openPrograms = error ? [] : (data || []);
  const getSeasonGroup = program => {
    const season = String(program?.season || '').toLowerCase();
    if (/fall|winter/.test(season)) return 'fall-winter';
    if (/spring|summer/.test(season)) return 'spring-summer';
    return 'other';
  };
  document.querySelectorAll('[data-season-card]').forEach(card => {
    const key = card.dataset.seasonCard;
    const seasonPrograms = openPrograms.filter(item => getSeasonGroup(item) === key);
    const list = card.querySelector('[data-season-programs]');
    const emptyMessage = card.querySelector('[data-season-empty]');
    if (list) {
      list.innerHTML = seasonPrograms.map(program => {
        const sessionPrice = singleSessionPrice(program);
        const details = [program.dates, program.program_start_date ? `Starts ${formatProgramDate(program.program_start_date)}` : '', program.session_schedule, program.session_count ? `${program.session_count} sessions` : '', program.single_session_available ? `Single sessions available${sessionPrice === null ? ' · Contact the academy for per-session pricing' : ` · ${formatCAD(sessionPrice)} per session`}` : '', program.registration_closes_on ? `Registration closes ${formatProgramDate(program.registration_closes_on)}` : '', program.location, program.age_groups, program.fee ? `Full program ${formatProgramCost(program)}` : '']
          .filter(Boolean).map(escapeHtml).join(' · ');
        const optional = [program.jersey_size_enabled ? 'Optional jersey size' : '', program.jersey_number_enabled ? 'Optional jersey number' : '']
          .filter(Boolean).map(escapeHtml).join(' · ');
        const summary = [details, optional].filter(Boolean).join(' · ');
        const registrationUrl = `program-registration.html?id=${encodeURIComponent(program.id)}`;
        return `<li><strong>${escapeHtml(program.title)}</strong>${program.description ? `<span>${escapeHtml(program.description)}</span>` : ''}${summary ? `<small>${summary}</small>` : ''}<a class="program-direct-link" href="${registrationUrl}" aria-label="Register for ${escapeHtml(program.title)}">Register for this program ↗</a></li>`;
      }).join('');
      list.hidden = !seasonPrograms.length;
    }
    if (emptyMessage) emptyMessage.hidden = seasonPrograms.length > 0;
  });
}

function formatCAD(value) {
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(value);
}

function programCost(program) {
  if (program.session_price_cents != null && Number(program.session_count) > 0) {
    const base = Number(program.session_price_cents) * Number(program.session_count);
    return (program.full_program_price_cents != null ? Math.min(base, Number(program.full_program_price_cents)) :
      base - Math.round(base * Number(program.full_program_discount_pct || 0) / 100)) / 100;
  }
  const raw = String(program.fee ?? '').trim();
  const numeric = raw.replace(/,/g, '').replace(/[^\d.-]/g, '');
  const parsed = Number(numeric);
  return numeric && Number.isFinite(parsed) ? parsed : null;
}

function localDateString() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function formatProgramDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function publicProgramFacts(program, includeFee = false) {
  const cost = includeFee && program.fee ? formatProgramCost(program) : (includeFee ? program.fee : '');
  const sessionPrice = singleSessionPrice(program);
  return [program.dates, program.program_start_date ? `Starts ${formatProgramDate(program.program_start_date)}` : '', program.session_schedule, program.session_count ? `${program.session_count} sessions` : '', program.single_session_available ? `Single sessions available${sessionPrice === null ? ' · Contact the academy for the per-session price' : ` · ${formatCAD(sessionPrice)} per session`}` : '', program.registration_closes_on ? `Registration closes ${formatProgramDate(program.registration_closes_on)}` : '', program.location, program.age_groups, cost ? `Full program ${cost}` : ''].filter(Boolean);
}

function formatProgramCost(program) {
  const total = programCost(program);
  return total === null ? program.fee : formatCAD(total);
}

function singleSessionPrice(program) {
  if (program?.single_session_available && program.session_price_cents != null) return Number(program.session_price_cents) / 100;
  const total = programCost(program);
  const sessions = Number(program?.session_count);
  return program?.single_session_available && total !== null && Number.isInteger(sessions) && sessions > 0
    ? Math.round((total / sessions + Number.EPSILON) * 100) / 100
    : null;
}

function minimumProgramPayment(program) {
  return program?.single_session_available ? singleSessionPrice(program) : 100;
}

function renderRegistrationReview(form) {
  const review = form.querySelector('[data-registration-review]');
  if (!review) return;
  const data = Object.fromEntries(new FormData(form).entries());
  const program = form._selectedProgram;
  const value = (label, item) => item ? `<div class="review-item"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(item)}</dd></div>` : '';
  const editButton = (step, label) => `<button type="button" data-review-edit-step="${step}" aria-label="Edit ${escapeHtml(label)}" style="border:1px solid #c9b77d;background:transparent;color:#71541b;padding:6px 9px;font:700 8px Arial,sans-serif;letter-spacing:.1em;cursor:pointer;white-space:nowrap">EDIT</button>`;
  const section = (title, rows, editStep = null) => `<section class="review-section"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px"><h3 style="margin:0">${escapeHtml(title)}</h3>${editStep === null ? '' : editButton(editStep, title)}</div><dl>${rows.join('') || '<div class="review-item"><dd>None provided</dd></div>'}</dl></section>`;
  const playerRows = [
    value('Player', `${data.player_first || ''} ${data.player_last || ''}`.trim()),
    value('Date of birth', data.date_of_birth), value('Jersey number', data.jersey_number),
    value('Street & number', data.player_address), value('Post code', data.player_postal_code), value('Province', data.player_province), value('Allergies / medical notes', data.allergies),
    value('Jersey size', data.jersey_size), value('Playing experience', data.experience), value('Additional notes', data.notes)
  ];
  const questions = [...form.querySelectorAll('[data-program-answer]')].map(input => {
    const label = input.dataset.programAnswer;
    const question = /^\d+$/.test(label) ? (program?.questions?.[Number(label)] || `Extra question ${Number(label) + 1}`) : label;
    return value(question, input.value);
  });
  playerRows.push(...questions);
  const parentRows = [
    value('Parent / guardian', `${data.guardian_first || ''} ${data.guardian_last || ''}`.trim()),
    value('Email', data.email), value('Phone', data.phone),
    value('Street & number', data.guardian_address), value('Post code', data.guardian_postal_code), value('Province', data.guardian_province)
  ];
  if (data.second_guardian_first || data.second_guardian_last || data.second_guardian_email || data.second_guardian_phone || data.second_guardian_address || data.second_guardian_postal_code || data.second_guardian_province) {
    parentRows.push(value('Second parent / guardian', `${data.second_guardian_first || ''} ${data.second_guardian_last || ''}`.trim()));
    parentRows.push(value('Second parent email', data.second_guardian_email), value('Second parent phone', data.second_guardian_phone));
    parentRows.push(value('Second parent street & number', data.second_guardian_address), value('Second parent post code', data.second_guardian_postal_code), value('Second parent province', data.second_guardian_province));
  }
  const emergencyRows = [
    value('Contact', data.emergency_name), value('Relationship', data.emergency_relationship), value('Phone', data.emergency_phone)
  ];
  const waivers = [...form.querySelectorAll('[data-waiver-consent]')].map(input => {
    const title = input.closest('.registration-waiver')?.querySelector('h3')?.textContent || 'Waiver';
    return value(title, input.checked ? 'Agreed' : 'Not agreed');
  });
  const total = program ? programCost(program) : null;
  const registrationMode = form.querySelector('[name="registration_mode"]:checked')?.value || 'full_program';
  const selectedSessionIds = registrationMode === 'individual_sessions'
    ? [...form.querySelectorAll('[data-session-option]:checked')].map(input => input.value)
    : [];
  const selectedSessions = (form._availableSessions || []).filter(session => selectedSessionIds.includes(session.id));
  const perSessionPrice = singleSessionPrice(program || {});
  const estimatedTotal = registrationMode === 'individual_sessions' && perSessionPrice !== null
    ? Math.round((perSessionPrice * selectedSessionIds.length + Number.EPSILON) * 100) / 100
    : total;
  const effectiveTotal = form._priceQuote?.total_cents != null ? form._priceQuote.total_cents / 100 : estimatedTotal;
  const cost = effectiveTotal === null ? (program?.fee || 'Contact the academy') : formatCAD(effectiveTotal);
  const rawMinimumPayment = registrationMode === 'individual_sessions'
    ? perSessionPrice
    : minimumProgramPayment(program || {});
  const minimumPayment = rawMinimumPayment === null ? null : Math.min(rawMinimumPayment, effectiveTotal ?? rawMinimumPayment);
  const balance = effectiveTotal === null || minimumPayment === null ? 'Contact the academy to confirm' : formatCAD(Math.max(0, effectiveTotal - minimumPayment));
  const paymentCopy = minimumPayment === null
    ? 'Contact the academy to confirm the required minimum payment'
    : minimumPayment === 100
    ? 'Send the CAD $100 deposit by e-transfer'
    : `Send a minimum payment of ${formatCAD(minimumPayment)} by e-transfer`;
  const selectedSessionText = selectedSessions.map(session => `${formatSessionDate(session.session_date)}${session.start_time ? ` at ${session.start_time.slice(0, 5)}` : ''}${session.location ? ` · ${session.location}` : ''}`).join('; ');
  const programFacts = publicProgramFacts(program || {}).join(' · ');
  const minimumPaymentText = minimumPayment === null ? 'Contact the academy' : formatCAD(minimumPayment);
  const registrationSummary = registrationMode === 'individual_sessions'
    ? section('SELECTED SESSIONS', [value('Dates', selectedSessionText || 'Choose one or more dates'), value('Session count', selectedSessionIds.length ? String(selectedSessionIds.length) : '' )])
    : '';
  const costHeading = registrationMode === 'individual_sessions' ? 'Selected session cost' : 'Full program cost';
  const paymentTerms = registrationMode === 'individual_sessions'
    ? selectedSessionIds.length === 1
      ? 'The selected session must be paid in full to reserve your spot.'
      : 'Any remaining balance may be paid by e-transfer or cash no later than the second selected session.'
    : 'Any remaining balance may be paid by e-transfer or cash no later than the second program session.';
  review.innerHTML = `<div class="review-program"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span style="color:#746f63;font-size:8px;font-weight:700;letter-spacing:.12em">SELECTED PROGRAM</span>${editButton(0, 'program and selected sessions')}</div><strong>${escapeHtml(program?.title || '')}</strong><span>${escapeHtml(program?.season || '')}</span>${programFacts ? `<small>${escapeHtml(programFacts)}</small>` : ''}</div>${registrationSummary}${section('PLAYER DETAILS', playerRows, 0)}${section('PARENT / GUARDIAN DETAILS', parentRows, 1)}${section('EMERGENCY CONTACT', emergencyRows, 1)}${waivers.length ? section('WAIVER APPROVALS', waivers, 2) : ''}<section class="review-payment"><p class="eyebrow dark">PROGRAM COST & PAYMENT</p><div><span>${costHeading}</span><strong>${escapeHtml(cost)}</strong></div><div><span>Minimum payment to reserve a spot</span><strong>${escapeHtml(minimumPaymentText)}</strong></div><div><span>Remaining balance after minimum payment</span><strong>${escapeHtml(balance)}</strong></div><p>${paymentCopy} to <a href="mailto:kingshockeyacademyns@gmail.com">kingshockeyacademyns@gmail.com</a>. ${paymentTerms}</p></section>`;
}

async function refreshPriceQuote(form) {
  const program = form._selectedProgram;
  if (!program || !client) return null;
  const seq = (form._quoteSequence || 0) + 1;
  form._quoteSequence = seq;
  const mode = form.querySelector('[name="registration_mode"]:checked')?.value;
  const count = mode === 'individual_sessions' ? form.querySelectorAll('[data-session-option]:checked').length : null;
  const status = form.querySelector('[data-price-status]');
  if (count === 0) { if (status) status.textContent = 'Choose at least one session.'; return null; }
  const e = form.elements;
  if (status) status.textContent = 'Calculating price…';
  const { data, error } = await client.rpc('kha_program_price_preview', {
    p_program: program.id, p_count: count, p_code: e.discount_code?.value.trim() || null,
    p_first: e.player_first?.value.trim() || null, p_last: e.player_last?.value.trim() || null,
    p_dob: e.date_of_birth?.value || null
  });
  if (seq !== form._quoteSequence) return null;
  form._priceQuote = error ? null : data;
  if (status) {
    status.textContent = '';
    if (error) status.textContent = error.message;
    else if (data) {
      const rows = [['Before discounts', data.base_cents], ['Full program discount', data.full_discount_cents],
        ['Multi-player discount', data.sibling_discount_cents], ['Code discount', data.code_discount_cents]]
        .filter(([label, value]) => value != null && (label === 'Before discounts' || value > 0));
      rows.forEach(([label, value]) => {
        const line = document.createElement('span');
        line.textContent = label + ': ' + (label === 'Before discounts' ? '' : '−') + formatCAD(value / 100);
        line.style.display = 'block';
        status.append(line);
      });
      const note = document.createElement('small');
      note.textContent = 'Multi-player discounts apply to signed-in families in registration order.';
      status.append(note);
    }
  }
  renderRegistrationReview(form);
  return error ? null : data;
}

function formatSessionDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(Date.UTC(year, month - 1, day)));
}

async function loadSessionChoices(form, picker, program) {
  picker.hidden = true;
  picker.innerHTML = '';
  form._availableSessions = [];
  if (!program?.single_session_available || singleSessionPrice(program) === null) return;
  picker.dataset.programId = program.id;
  const { data, error } = await client.from('program_sessions')
    .select('id,program_id,session_date,start_time,end_time,location,is_cancelled')
    .eq('program_id', program.id)
    .gte('session_date', localDateString())
    .eq('is_cancelled', false)
    .order('session_date', { ascending: true })
    .order('start_time', { ascending: true });
  if (picker.dataset.programId !== program.id) return;
  if (error) {
    picker.hidden = false;
    picker.innerHTML = '<p class="session-choice-message">Session dates could not be loaded. Please refresh and try again.</p>';
    return;
  }
  form._availableSessions = data || [];
  if (!form._availableSessions.length) return;
  const price = formatCAD(singleSessionPrice(program));
  const rows = form._availableSessions.map(session => {
    const time = session.start_time ? ` · ${session.start_time.slice(0, 5)}${session.end_time ? `–${session.end_time.slice(0, 5)}` : ''}` : '';
    const location = session.location ? `<small>${escapeHtml(session.location)}</small>` : '';
    return `<label class="session-choice"><input type="checkbox" name="selected_session_ids" data-session-option value="${escapeHtml(session.id)}"><span><strong>${escapeHtml(formatSessionDate(session.session_date))}${escapeHtml(time)}</strong>${location}</span><em>${escapeHtml(price)}</em></label>`;
  }).join('');
  const fullProgramTotal = programCost(program);
  const fullProgramPrice = fullProgramTotal === null ? 'Contact the academy for pricing' : `${formatCAD(fullProgramTotal)} total`;
  const sessionCount = Number(program.session_count);
  const fullProgramDescription = Number.isInteger(sessionCount) && sessionCount > 0
    ? `Register for all ${sessionCount} sessions.`
    : 'Register for the complete program.';
  picker.innerHTML = `<fieldset class="session-choice-fieldset"><legend>REGISTRATION TYPE</legend><label class="session-mode-option"><input type="radio" name="registration_mode" value="full_program" checked><span class="session-mode-copy"><strong>Full program</strong><small>${escapeHtml(fullProgramDescription)}</small></span><span class="session-mode-price">${escapeHtml(fullProgramPrice)}</span></label><label class="session-mode-option"><input type="radio" name="registration_mode" value="individual_sessions"><span class="session-mode-copy"><strong>Individual sessions</strong><small>Select the dates you want. Only those sessions will be included.</small></span><span class="session-mode-price">${escapeHtml(price)} per session</span></label><div class="session-choice-list" data-session-choice-list hidden><p>Select one or more dates. Your registration will be reviewed by the academy.</p>${rows}</div><p class="session-choice-message" data-session-choice-message role="status" hidden></p></fieldset>`;
  picker.hidden = false;
}

function renderProgramDetails(program) {
  document.querySelector('[data-program-title]').textContent = program.title.toUpperCase();
  document.querySelector('[data-program-season]').textContent = program.season || 'PROGRAM REGISTRATION';
  document.querySelector('[data-program-description]').textContent = program.description || 'Submit the form below and the academy will follow up with details and next steps.';
  document.querySelector('[data-program-facts]').textContent = publicProgramFacts(program, true).join(' · ');
  const fields = document.querySelector('[data-program-specific-fields]');
  const questions = Array.isArray(program.questions) ? program.questions : [];
  const additional = questions.map((question, index) => `<label>${escapeHtml(question)}<textarea name="extra_${index}" data-program-answer="${index}" rows="2" maxlength="1000"></textarea></label>`).join('');
  const jerseySize = program.jersey_size_enabled ? `<label>Jersey size (optional)<select name="jersey_size" data-program-answer="Jersey size (optional)"><option value="">Choose a size (optional)</option><option>Youth XS</option><option>Youth S</option><option>Youth M</option><option>Youth L</option><option>Youth XL</option><option>Adult XS</option><option>Adult S</option><option>Adult M</option><option>Adult L</option><option>Adult XL</option><option>Adult 2XL</option></select></label>` : '';
  const jerseyNumber = program.jersey_number_enabled ? `<label>Player jersey number (optional)<input name="jersey_number" inputmode="numeric" maxlength="4" placeholder="e.g. 17"></label>` : '';
  fields.innerHTML = `${jerseyNumber}${jerseySize}${additional}`;
}

function renderWaiverFields(waivers) {
  const fields = document.querySelector('[data-waiver-fields]');
  fields.innerHTML = waivers.length ? `<fieldset class="waiver-consents"><legend>REQUIRED WAIVERS</legend><p>Please review each waiver and check the box to confirm your agreement. You must approve every active waiver to continue.</p>${waivers.map(waiver => `<article class="registration-waiver"><h3>${escapeHtml(waiver.title)}</h3><div class="registration-waiver-body">${escapeHtml(waiver.body).replace(/\r?\n/g, '<br>')}</div><label class="waiver-consent"><input type="checkbox" name="waiver_${escapeHtml(waiver.id)}" value="1" data-waiver-consent="${escapeHtml(waiver.id)}" required><span>I have read and agree to the ${escapeHtml(waiver.title)}. <b>*</b></span></label></article>`).join('')}</fieldset>` : '<p class="no-registration-waivers">There are no additional liability waivers for this program.</p>';
}

function renderDynamicForm(programs, waivers, selectedProgramId, savedChildren = [], savedParent = null, signedIn = false) {
  const root = document.querySelector('[data-dynamic-form-root]');
  if (!root) return;
  const selectedProgram = programs.find(program => program.id === selectedProgramId) || programs[0];
  const today = new Date();
  const dateInputValue = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const minDob = new Date(today.getFullYear() - 25, today.getMonth(), today.getDate());
  root.innerHTML = `<div class="alert" data-form-message hidden role="status"></div><form data-registration-form data-multistep-registration class="registration-form"><div class="trap" aria-hidden="true"><label>Leave this field empty<input name="website" tabindex="-1" autocomplete="off"></label></div><div class="registration-step-label" data-registration-step-label>STEP 1 OF 4 · PLAYER DETAILS</div><input type="hidden" name="program_type" data-program-type><section data-registration-step data-step-name="PLAYER DETAILS"><div class="form-title"><span>PLAYER DETAILS</span><span>* REQUIRED</span></div><label>I'm interested in <b>*</b><select name="program_id" data-program-select required>${programs.map(program => `<option value="${escapeHtml(program.id)}" ${program.id === selectedProgram.id ? 'selected' : ''}>${escapeHtml(program.title)}${program.season ? ` — ${escapeHtml(program.season)}` : ''}</option>`).join('')}</select></label><div class="saved-child-picker" data-saved-child-picker></div><div class="form-row"><label>Player first name <b>*</b><input name="player_first" maxlength="80" autocomplete="given-name" required></label><label>Player last name <b>*</b><input name="player_last" maxlength="80" autocomplete="family-name" required></label></div><label>Date of birth <b>*</b><input name="date_of_birth" type="date" min="${dateInputValue(minDob)}" max="${dateInputValue(today)}" required></label><div class="address-fields"><label>Street &amp; number <b>*</b><input name="player_address" maxlength="300" autocomplete="street-address" required></label><div class="form-row"><label>Post code <b>*</b><input name="player_postal_code" maxlength="16" autocomplete="postal-code" required></label><label>Province <b>*</b><input name="player_province" maxlength="80" autocomplete="address-level1" required></label></div></div><label>Medical information / allergies<textarea name="allergies" rows="3" maxlength="3000" placeholder="List allergies or other medical information the academy should know."></textarea></label><div class="program-specific-fields" data-program-specific-fields></div><div class="form-row"><label>Playing experience<select name="experience"><option value="">Choose one (optional)</option><option>New to hockey</option><option>Learn to skate / play</option><option>Recreational</option><option>Competitive</option></select></label><label>Anything else you’d like us to know?<textarea name="notes" rows="2" maxlength="3000"></textarea></label></div><div class="registration-step-actions"><span>Player and program information</span><button class="button button-gold" data-step-next type="button">CONTINUE TO PARENT DETAILS <b>↗</b></button></div></section><section data-registration-step data-step-name="PARENT & EMERGENCY CONTACTS" hidden><div class="form-title"><span>PARENT / GUARDIAN DETAILS</span><span>* REQUIRED</span></div><div class="form-row"><label>Parent / guardian first name <b>*</b><input name="guardian_first" maxlength="59" autocomplete="given-name" required></label><label>Parent / guardian last name <b>*</b><input name="guardian_last" maxlength="59" autocomplete="family-name" required></label></div><div class="form-row"><label>Email address <b>*</b><input name="email" type="email" maxlength="254" autocomplete="email" required></label><label>Phone number <b>*</b><input name="phone" type="tel" maxlength="40" autocomplete="tel" required></label></div><div class="address-fields"><label>Street &amp; number <b>*</b><input name="guardian_address" maxlength="300" autocomplete="street-address" required></label><div class="form-row"><label>Post code <b>*</b><input name="guardian_postal_code" maxlength="16" autocomplete="postal-code" required></label><label>Province <b>*</b><input name="guardian_province" maxlength="80" autocomplete="address-level1" required></label></div></div><div class="second-guardian-fields" data-second-guardian-fields><p class="eyebrow dark">SECOND PARENT / GUARDIAN <span>(OPTIONAL)</span></p><p class="registration-step-intro">Leave these fields blank if there is no second parent or guardian to include.</p><div class="form-row"><label>First name<input name="second_guardian_first" maxlength="80" data-second-guardian-field></label><label>Last name<input name="second_guardian_last" maxlength="80" data-second-guardian-field></label></div><div class="form-row"><label>Email address<input name="second_guardian_email" type="email" maxlength="254" data-second-guardian-field></label><label>Phone number<input name="second_guardian_phone" type="tel" maxlength="40" data-second-guardian-field></label></div><div class="address-fields"><label>Street &amp; number<input name="second_guardian_address" maxlength="300" autocomplete="street-address" data-second-guardian-field></label><div class="form-row"><label>Post code<input name="second_guardian_postal_code" maxlength="16" autocomplete="postal-code" data-second-guardian-field></label><label>Province<input name="second_guardian_province" maxlength="80" autocomplete="address-level1" data-second-guardian-field></label></div></div></div><div class="emergency-contact-fields"><p class="eyebrow dark">EMERGENCY CONTACT</p><div class="form-row"><label>Contact full name <b>*</b><input name="emergency_name" maxlength="120" required></label><label>Relationship to player <b>*</b><input name="emergency_relationship" maxlength="80" placeholder="e.g. Grandparent" required></label></div><label>Emergency contact phone <b>*</b><input name="emergency_phone" type="tel" maxlength="40" required></label></div><div class="registration-step-actions"><button class="button button-light" data-step-back type="button">BACK</button><button class="button button-gold" data-step-next type="button">CONTINUE TO WAIVERS <b>↗</b></button></div></section><section data-registration-step data-step-name="LIABILITY WAIVERS" hidden><div class="form-title"><span>LIABILITY WAIVERS</span><span>* REQUIRED</span></div><p class="registration-step-intro">Read each waiver in full. Check the box under each one to confirm you agree.</p><div data-waiver-fields></div><div class="registration-step-actions"><button class="button button-light" data-step-back type="button">BACK</button><button class="button button-gold" data-step-next type="button">CONTINUE TO FINAL REVIEW <b>↗</b></button></div></section><section data-registration-step data-step-name="FINAL REVIEW & PAYMENT" hidden><div class="form-title"><span>FINAL REVIEW</span><span>CHECK BEFORE SENDING</span></div><div data-registration-review></div><p class="privacy-notice">Read our <a href="privacy.html" target="_blank" rel="noopener">privacy policy</a> before submitting.</p><label class="consent"><input type="checkbox" name="consent" value="1" required><span>I am the parent/guardian or adult participant. I agree Kings Hockey Academy may use these details to manage this registration and send necessary program information, including changes to dates, times, location, or safety. This does not sign me up for academy news or new-program announcements. <b>*</b></span></label><label class="consent"><input type="checkbox" name="payment_terms_accepted" value="1" required><span>I understand the CAD $100 deposit and remaining payment terms shown above. <b>*</b></span></label><div class="registration-step-actions"><button class="button button-light" data-step-back type="button">BACK</button><button class="button button-gold" data-step-submit type="submit">SEND REGISTRATION REQUEST <b>↗</b></button></div><small class="form-security">Your information is sent securely to Kings Hockey Academy for registration follow-up.</small></section></form>`;
  const form = root.querySelector('[data-registration-form]');
  form._selectedProgram = selectedProgram;
  if (savedParent) {
    const parentFields = {
      guardian_first: savedParent.first_name,
      guardian_last: savedParent.last_name,
      email: savedParent.email,
      phone: savedParent.phone,
      guardian_address: savedParent.street_number,
      guardian_postal_code: savedParent.postal_code,
      guardian_province: savedParent.province,
      second_guardian_first: savedParent.second_guardian_first,
      second_guardian_last: savedParent.second_guardian_last,
      second_guardian_email: savedParent.second_guardian_email,
      second_guardian_phone: savedParent.second_guardian_phone,
      second_guardian_address: savedParent.second_guardian_street_number,
      second_guardian_postal_code: savedParent.second_guardian_postal_code,
      second_guardian_province: savedParent.second_guardian_province,
      emergency_name: savedParent.emergency_name,
      emergency_relationship: savedParent.emergency_relationship,
      emergency_phone: savedParent.emergency_phone
    };
    Object.entries(parentFields).forEach(([name, value]) => {
      const input = form.elements[name];
      if (input && !input.value) input.value = value || '';
    });
  }
  const paymentConsent = form.querySelector('[name="payment_terms_accepted"]')?.closest('label')?.querySelector('span');
  if (paymentConsent) paymentConsent.textContent = 'I understand the minimum payment and remaining payment terms shown above. *';
  if (savedParent?.first_name) {
    const parentStep = form.querySelector('[data-step-name="PARENT & EMERGENCY CONTACTS"]');
    const parentTitle = parentStep?.querySelector('.form-title');
    const accountNotice = document.createElement('p');
    accountNotice.className = 'registration-step-intro';
    accountNotice.textContent = 'Your parent and emergency contact details have been filled from your family account. Please check that they are current.';
    parentTitle?.after(accountNotice);
  }
  const select = form.querySelector('[data-program-select]');
  const priceArea = document.createElement('section');
  priceArea.className = 'review-payment';
  priceArea.innerHTML = '<label>Discount code (optional)<input name="discount_code" maxlength="40" autocomplete="off" placeholder="Enter code"></label><p data-price-status role="status"></p>';
  form.querySelector('[data-registration-review]')?.after(priceArea);
  form.addEventListener('pricing-review', () => void refreshPriceQuote(form));
  priceArea.querySelector('input').addEventListener('change', () => void refreshPriceQuote(form));
  const sessionPicker = document.createElement('section');
  sessionPicker.className = 'session-registration-picker';
  sessionPicker.dataset.sessionRegistration = '';
  sessionPicker.hidden = true;
  select.closest('label')?.after(sessionPicker);
  const syncSessionPicker = event => {
    const mode = form.querySelector('[name="registration_mode"]:checked')?.value || 'full_program';
    const list = sessionPicker.querySelector('[data-session-choice-list]');
    if (list) list.hidden = mode !== 'individual_sessions';
    const options = [...sessionPicker.querySelectorAll('[data-session-option]')];
    const hasSelection = options.some(input => input.checked);
    options.forEach(input => {
      input.required = false;
      input.setCustomValidity('');
    });
    if (mode === 'individual_sessions' && options.length && !hasSelection) {
      options[0].setCustomValidity('Choose at least one session date to continue.');
    }
    const target = event?.target;
    if (target?.matches?.('[data-session-option]') && form.querySelector('[data-registration-review]')) renderRegistrationReview(form);
    if (target?.name === 'registration_mode' && form.querySelector('[data-registration-review]')) renderRegistrationReview(form);
  };
  sessionPicker.addEventListener('change', syncSessionPicker);
  form.addEventListener('reset', () => setTimeout(() => syncSessionPicker({ target: { name: 'registration_mode', matches: () => false } }), 0));
  const savedChildPicker = form.querySelector('[data-saved-child-picker]');
  if (signedIn && savedChildren.length) {
    savedChildPicker.innerHTML = `<label>Use a saved child profile (optional)<select data-saved-child-select><option value="">Select your player</option>${savedChildren.map(child => `<option value="${escapeHtml(child.id)}">${escapeHtml(child.first_name)} ${escapeHtml(child.last_name)}</option>`).join('')}</select></label>`;
    savedChildPicker.querySelector('[data-saved-child-select]').addEventListener('change', event => {
      const child = savedChildren.find(item => item.id === event.currentTarget.value);
      const fields = {
        player_first: child?.first_name,
        player_last: child?.last_name,
        date_of_birth: child?.date_of_birth,
        player_address: child?.street_number,
        player_postal_code: child?.postal_code,
        player_province: child?.province,
        allergies: child?.medical_information
      };
      Object.entries(fields).forEach(([name, value]) => {
        const input = form.elements[name];
        if (input) {
          input.value = value || '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
    });
  } else if (signedIn) {
    savedChildPicker.innerHTML = '<p class="saved-child-notice">You are signed in. <a href="parent-account.html">Add a child profile to your account</a> to prefill this form next time.</p>';
  } else {
    savedChildPicker.innerHTML = '<p class="saved-child-notice"><a href="parent-account.html">Sign in to your family account</a> to use saved child profiles.</p>';
  }
  const update = () => {
    const program = programs.find(item => item.id === select.value);
    if (!program) return;
    form._selectedProgram = program;
    form._priceQuote = null;
    void loadSessionChoices(form, sessionPicker, program);
    form.querySelector('[data-program-type]').value = program.title;
    renderProgramDetails(program);
    renderWaiverFields(waivers);
    document.querySelector('[data-program-title]').textContent = program.title.toUpperCase();
    document.querySelector('[data-program-season]').textContent = program.season || 'PROGRAM REGISTRATION';
    document.querySelector('[data-program-description]').textContent = program.description || 'Submit the form below and the academy will follow up with details and next steps.';
    document.querySelector('[data-program-facts]').textContent = publicProgramFacts(program, true).join(' · ');
    const note = document.querySelector('.reg-note');
    if (note) {
      const minimumPayment = minimumProgramPayment(program);
      const minimumText = minimumPayment === null ? 'confirmed minimum payment' : minimumPayment === 100 ? 'CAD $100' : formatCAD(minimumPayment);
      note.innerHTML = `<strong>Please note</strong><br>Sending this form does not confirm your place. To secure a spot, send the minimum payment of ${escapeHtml(minimumText)} by e-transfer to kingshockeyacademyns@gmail.com. A single-session registration must be paid in full to reserve the selected session. For multiple selected sessions, any remaining balance may be paid by e-transfer or cash no later than the second selected session. For full-program registrations, any remaining balance may be paid by e-transfer or cash no later than the second program session.`;
    }
    if (form.querySelector('[data-registration-review]')) renderRegistrationReview(form);
  };
  select.addEventListener('change', update);
  update();
  wireRegistrationForm(form);
}

async function loadDynamicRegistration() {
  if (!document.querySelector('[data-dynamic-registration]')) return;
  const root = document.querySelector('[data-dynamic-form-root]');
  if (!client) { root.textContent = 'The registration form is not available right now. Please email kingshockeyacademyns@gmail.com for help.'; return; }
  const [{ data, error }, { data: waiverRows, error: waiverError }] = await Promise.all([
    client.from('programs').select('id,title,season,description,dates,program_start_date,session_schedule,session_count,single_session_available,registration_closes_on,location,age_groups,fee,session_price_cents,full_program_discount_pct,full_program_price_cents,sibling_discount_enabled,sibling_discount_tiers,questions,jersey_size_enabled,jersey_number_enabled').eq('is_open', true).or(`registration_closes_on.is.null,registration_closes_on.gte.${localDateString()}`).order('created_at', { ascending: false }),
    client.from('waivers').select('id,title,body').eq('is_active', true).order('created_at', { ascending: true })
  ]);
  if (error || waiverError) { root.textContent = 'The registration form is being updated. Please contact the academy for help.'; return; }
  if (!data?.length) { root.textContent = 'No registrations are available right now. Please return to Camps & Programs later or contact the academy.'; return; }
  const { data: { session } } = await client.auth.getSession();
  let savedChildren = [];
  let savedParent = null;
  if (session) {
    const [{ data: childRows }, { data: parentRow }] = await Promise.all([
      client.from('parent_children').select('id,first_name,last_name,date_of_birth,street_number,postal_code,province,medical_information').order('created_at', { ascending: true }),
      client.from('parent_profiles').select('first_name,last_name,phone,street_number,postal_code,province,second_guardian_first,second_guardian_last,second_guardian_email,second_guardian_phone,second_guardian_street_number,second_guardian_postal_code,second_guardian_province,emergency_name,emergency_relationship,emergency_phone').maybeSingle()
    ]);
    savedChildren = childRows || [];
    savedParent = parentRow ? { ...parentRow, email: session.user.email || '' } : { email: session.user.email || '' };
  }
  const getSeasonGroup = program => {
    const season = String(program?.season || '').toLowerCase();
    if (/fall|winter/.test(season)) return 'fall-winter';
    if (/spring|summer/.test(season)) return 'spring-summer';
    return 'other';
  };
  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get('id');
  const requestedProgram = data.find(program => program.id === requestedId);
  if (requestedId && !requestedProgram) {
    root.innerHTML = '<p>This program is unavailable or registration has closed. <a href="registration.html">View available programs</a>.</p>';
    return;
  }
  const requestedSeason = params.get('season');
  const seasonGroup = requestedProgram ? getSeasonGroup(requestedProgram)
    : ['fall-winter', 'spring-summer'].includes(requestedSeason)
      ? requestedSeason
      : getSeasonGroup(data[0]);
  const seasonPrograms = data.filter(program => getSeasonGroup(program) === seasonGroup);
  if (!seasonPrograms.length) {
    root.textContent = `There are no ${seasonGroup === 'fall-winter' ? 'fall or winter' : 'spring or summer'} registrations available right now. Please return to Camps & Programs later or contact the academy.`;
    return;
  }
  const selectedProgramId = seasonPrograms.some(program => program.id === requestedId) ? requestedId : seasonPrograms[0].id;
  renderDynamicForm(seasonPrograms, waiverRows || [], selectedProgramId, savedChildren, savedParent, Boolean(session));
}

loadPublicPrograms();
loadDynamicRegistration();

document.querySelectorAll('[data-question-form]').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.elements.website.value) { message(form, 'Thank you. Your question has been sent to Kings Hockey Academy.', 'success'); form.reset(); return; }
    if (!client) { message(form, 'The form is being set up. Please email kingshockeyacademyns@gmail.com directly.', 'error'); return; }
    const data = Object.fromEntries(new FormData(form).entries());
    const submit = form.querySelector('[type="submit"]');
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    let error;
    try {
      ({ error } = await client.functions.invoke('send-question', { body: {
        full_name: data.full_name.trim(), email: data.email.trim(), question: data.question.trim(), website: data.website || ''
      }}));
    } catch { error = true; }
    finally { if (submit) submit.disabled = false; }
    if (error?.context?.status === 429) { message(form, 'Too many questions were sent recently. Please try again in 15 minutes.', 'error'); return; }
    if (error) { message(form, 'Your question could not be sent right now. Please email kingshockeyacademyns@gmail.com directly.', 'error'); return; }
    form.reset();
    message(form, 'Thank you. Your question has been sent to Kings Hockey Academy.', 'success');
  });
});
